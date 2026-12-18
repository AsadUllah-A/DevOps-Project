import importlib
import inspect
import json
import logging
import math
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import wave
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import numpy as np
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from auth import get_current_user
from database import SessionLocal, get_db
from models import CaptionSegment, CaptionStyle, CustomFont, User, Video
from videos import get_upload_dir

logger = logging.getLogger(__name__)
router = APIRouter(tags=["captions"])

ALLOWED_FONT_EXTS = {".ttf", ".otf", ".woff2"}
MAX_FONT_BYTES = 5 * 1024 * 1024

WHISPER_SMALL_MODEL_ID = "openai/whisper-small"
_DISALLOWED_WHISPER_ALIASES = frozenset(
    {
        "tiny",
        "tiny.en",
        "base",
        "base.en",
        "openai/whisper-tiny",
        "openai/whisper-base",
        "systran/faster-whisper-tiny",
        "systran/faster-whisper-base",
    }
)
_SMALL_MODEL_ALIASES = frozenset(
    {
        "",
        "small",
        "small.en",
        "openai/whisper-small",
        "systran/faster-whisper-small",
    }
)

_MAX_SUBTITLE_WORDS = 10
_MAX_SUBTITLE_CHARS = 80
_MAX_SUBTITLE_DURATION = 5.2
_PAUSE_SPLIT_SECONDS = 0.75
_SENTENCE_ENDINGS = (".", "?", "!", "\u06d4", "\u061f")
_CLAUSE_ENDINGS = (",", "\u060c", ";", ":")

MAX_GROQ_WORDS_PER_REQUEST = 80
MIN_GROQ_SPLIT_WORDS = 20
GROQ_CONTEXT_WORDS = 12
GROQ_MAX_COMPLETION_TOKENS = 4096
GROQ_MAX_ATTEMPTS = 2
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
GROQ_TEMPERATURE = 0.0
GROQ_TIMEOUT_SECONDS = 30.0

ROMAN_URDU_SYSTEM_PROMPT = """\
You repair and convert noisy Pakistani Urdu ASR output into clean Roman Urdu \
captions.

The speaker mixes Urdu with English. The ASR is weak on English spoken with a \
Pakistani accent: it writes what it HEARD, so an English word, name, acronym \
or number often comes back as other words that merely sound similar. Your main \
job is to recover what the speaker actually meant, using the meaning of the \
whole sentence, and to output the correct form.

INPUT: a JSON object with
- "words": the ASR words, each as {"index": n, "word": "..."} (authoritative \
output scope). A word may be in Urdu script or already in Latin script.
- "segment": the same words joined as text
- "context": surrounding words, only to help interpret "words"

OUTPUT: "groups", an ordered list. Each group is one caption token:
- "text": the final caption text, in Latin script
- "source_start": index of the first input word this group was made from
- "source_end": index of the last input word this group was made from \
(inclusive; equal to source_start for a single word)

WHEN TO CORRECT:
- Correct when written words break meaning/grammar AND a similar-sounding \
replacement fits clearly.
- Never translate Urdu to English or English to Urdu. Never invent words.
- Urdu words: natural Pakistani Roman Urdu in lowercase (main, mein, nahi, hai, \
hain, hoon, kya, kyun, lekin, phir, yaar, acha, matlab, paas).
- Use only plain ASCII letters, digits, "." and straight apostrophe (').

GROUPING RULES:
- Groups must be in order and cover every input word exactly once (0 to N-1).
- Default: one input word -> one group (source_start = source_end).
- Merge consecutive input words into ONE group when ASR split a single English \
term, number, acronym, or name across tokens ("for point o ji pi e" -> "4.0 GPA").
- Never output empty text or non-Latin Urdu script.
"""

# Common whole-word Urdu -> natural Roman Urdu dictionary for offline/fallback transliteration.
_URDU_COMMON_WORDS: dict[str, str] = {
    "سلام": "salam",
    "السلام": "assalam",
    "علیکم": "alaikum",
    "آج": "aaj",
    "کل": "kal",
    "اب": "ab",
    "ابھی": "abhi",
    "اور": "aur",
    "یا": "ya",
    "لیکن": "lekin",
    "مگر": "magar",
    "پھر": "phir",
    "بھی": "bhi",
    "تو": "toh",
    "کی": "ki",
    "کا": "ka",
    "کے": "ke",
    "کو": "ko",
    "سے": "se",
    "میں": "mein",
    "پر": "par",
    "پہ": "pe",
    "نے": "ne",
    "ہے": "hai",
    "ہیں": "hain",
    "ہوں": "hoon",
    "تھا": "tha",
    "تھی": "thi",
    "تھے": "the",
    "ہو": "ho",
    "ہوتا": "hota",
    "ہوتی": "hoti",
    "ہوگا": "hoga",
    "کیا": "kya",
    "کیوں": "kyun",
    "کیونکہ": "kyunke",
    "کس": "kis",
    "کون": "kaun",
    "کب": "kab",
    "کہاں": "kahan",
    "کیسے": "kaise",
    "کچھ": "kuch",
    "کوئی": "koi",
    "سب": "sab",
    "یہ": "yeh",
    "وہ": "woh",
    "اس": "is",
    "ان": "in",
    "ہم": "hum",
    "ہمارا": "hamara",
    "ہماری": "hamari",
    "آپ": "aap",
    "تم": "tum",
    "میرا": "mera",
    "میری": "meri",
    "میرے": "mere",
    "نہیں": "nahi",
    "نا": "na",
    "جی": "ji",
    "ہاں": "haan",
    "بہت": "bohat",
    "اچھا": "acha",
    "اچھی": "achi",
    "صحیح": "sahi",
    "غلط": "ghalat",
    "بات": "baat",
    "وقت": "waqt",
    "دن": "din",
    "کام": "kaam",
    "کر": "kar",
    "کرو": "karo",
    "کرنا": "karna",
    "کرتا": "karta",
    "کرتی": "karti",
    "کرتے": "karte",
    "رہا": "raha",
    "رہی": "rahi",
    "رہے": "rahe",
    "گیا": "gaya",
    "گئی": "gayi",
    "گئے": "gaye",
    "دیکھ": "dekh",
    "دیکھیں": "dekhein",
    "ویڈیو": "video",
    "کیپشنز": "captions",
    "کیپشن": "caption",
    "پاک": "pak",
    "کٹ": "cut",
    "دوستو": "dosto",
    "یار": "yaar",
    "بھائی": "bhai",
    "ضروری": "zaroori",
    "مطلب": "matlab",
    "آسان": "aasan",
    "تیز": "tez",
    "صاف": "saaf",
    "ایک": "ek",
    "دو": "do",
    "تین": "teen",
    "چار": "chaar",
    "پانچ": "paanch",
    "کے لیے": "ke liye",
    "لیے": "liye",
    "ساتھ": "saath",
    "طرح": "tarah",
    "طور": "tor",
    "خودکار": "khudkar",
    "انداز": "andaaz",
    "پہنچ": "pahunch",
    "سکے": "sake",
    "بنا": "bana",
    "بناتا": "banata",
    "آواز": "awaz",
    "بہتر": "behtar",
}

_URDU_CHAR_MAP = {
    "ا": "a", "آ": "aa", "أ": "a", "إ": "i", "ب": "b", "پ": "p", "ت": "t",
    "ٹ": "t", "ث": "s", "ج": "j", "چ": "ch", "ح": "h", "خ": "kh", "د": "d",
    "ڈ": "d", "ذ": "z", "ر": "r", "ڑ": "r", "ز": "z", "ژ": "zh", "س": "s",
    "ش": "sh", "ص": "s", "ض": "z", "ط": "t", "ظ": "z", "ع": "a", "غ": "gh",
    "ف": "f", "ق": "q", "ک": "k", "گ": "g", "ل": "l", "م": "m", "ن": "n",
    "ں": "n", "و": "o", "ہ": "h", "ھ": "h", "ۃ": "t", "ء": "", "ی": "i",
    "ئ": "i", "ے": "e", "؟": "?", "۔": ".", "،": ",",
}

_CONSONANTS = set("bcdfghjklmnpqrstvwxz")


class CaptionProcessingError(RuntimeError):
    """Safe, user-facing caption processing error."""


class RomanUrduAlignmentError(CaptionProcessingError):
    """Groq returned malformed or unaligned groups."""


@dataclass(frozen=True)
class CaptionWord:
    word: str
    start: float
    end: float


@dataclass(frozen=True)
class RawSegment:
    start: float
    end: float
    text: str
    words: tuple[CaptionWord, ...] = ()


@dataclass(frozen=True)
class AlignedGroup:
    text: str
    start: int
    end: int


_model_lock = threading.Lock()
_cached_model: Any = None
_cached_model_key: tuple[str, str, str] | None = None

_job_state_lock = threading.Lock()
_job_state: dict[int, dict[str, Any]] = {}


def _job_state_file(video_id: int) -> Path:
    return get_upload_dir() / f".caption_job_{video_id}.json"


def _set_job_state(
    video_id: int,
    *,
    progress: int | None = None,
    error: str | None = None,
    speaking_language: str | None = None,
    model: str | None = None,
) -> None:
    with _job_state_lock:
        entry = _job_state.setdefault(
            video_id,
            {
                "progress": 0,
                "error": None,
                "speaking_language": "urdu_english_mix",
                "model": WHISPER_SMALL_MODEL_ID,
            },
        )
        if progress is not None:
            entry["progress"] = max(0, min(100, int(progress)))
        entry["error"] = error
        if speaking_language is not None:
            entry["speaking_language"] = speaking_language
        if model is not None:
            entry["model"] = model
        snapshot = dict(entry)
    try:
        _job_state_file(video_id).write_text(json.dumps(snapshot), encoding="utf-8")
    except OSError:
        logger.debug("Could not persist job state file for video_id=%s", video_id, exc_info=True)


def _get_job_state(video_id: int) -> dict[str, Any]:
    default_state: dict[str, Any] = {
        "progress": 0,
        "error": None,
        "speaking_language": "urdu_english_mix",
        "model": WHISPER_SMALL_MODEL_ID,
    }
    try:
        state_path = _job_state_file(video_id)
        if state_path.is_file():
            loaded = json.loads(state_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                return {**default_state, **loaded}
    except Exception:
        pass
    with _job_state_lock:
        return dict(_job_state.get(video_id, default_state))


def resolve_whisper_small_model(configured_model: str | None = None) -> tuple[str, str]:
    """Resolve configuration to OpenAI Whisper Small (disallowing tiny/base)."""
    raw = (
        configured_model if configured_model is not None else os.getenv("WHISPER_MODEL", WHISPER_SMALL_MODEL_ID)
    ).strip()
    lowered = raw.lower()
    if lowered in _DISALLOWED_WHISPER_ALIASES:
        raise CaptionProcessingError(
            "Whisper Tiny and Base are disallowed. Use WHISPER_MODEL=openai/whisper-small."
        )
    if lowered in _SMALL_MODEL_ALIASES:
        return ("small", WHISPER_SMALL_MODEL_ID)

    candidate = Path(raw)
    if candidate.exists():
        if any(tok in candidate.name.lower() for tok in ("tiny", "base")):
            raise CaptionProcessingError("Whisper Tiny and Base local models are disallowed.")
        return (str(candidate), WHISPER_SMALL_MODEL_ID)

    logger.warning("Overriding configured WHISPER_MODEL=%s to %s", raw, WHISPER_SMALL_MODEL_ID)
    return ("small", WHISPER_SMALL_MODEL_ID)


def _find_cached_whisper_small_dir() -> Path | None:
    """Locate a verified (>1 MB model.bin) Whisper Small snapshot in any standard cache dir."""
    candidate_roots: list[Path] = []
    for env_key in ("HF_HOME", "HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE"):
        raw = os.getenv(env_key, "").strip()
        if raw:
            p = Path(raw)
            candidate_roots.append(p / "hub" if (p / "hub").is_dir() else p)
    for static_root in (
        Path("/home/pakcut/.cache/huggingface/hub"),
        Path("/opt/hf_cache/hub"),
        Path.home() / ".cache" / "huggingface" / "hub",
    ):
        candidate_roots.append(static_root)

    seen: set[Path] = set()
    for hub_dir in candidate_roots:
        if hub_dir in seen:
            continue
        seen.add(hub_dir)
        snaps_dir = hub_dir / "models--Systran--faster-whisper-small" / "snapshots"
        if not snaps_dir.is_dir():
            continue
        try:
            for snap in snaps_dir.iterdir():
                model_bin = snap / "model.bin"
                if model_bin.is_file() and model_bin.stat().st_size > 1_000_000:
                    return snap
        except OSError:
            continue
    return None


def _get_whisper_small_model() -> tuple[Any, str]:
    # Avoid HuggingFace Xet CAS token SSL failures and hung downloads in container/proxy environments.
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    os.environ.setdefault("HF_HUB_ENABLE_HF_TRANSFER", "0")
    os.environ.setdefault("HF_HUB_ETAG_TIMEOUT", "15")
    os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "60")

    model_arg, canonical_id = resolve_whisper_small_model()
    device = os.getenv("WHISPER_DEVICE", "cpu").strip().lower() or "cpu"
    if device not in {"cpu", "cuda", "auto"}:
        device = "cpu"
    compute_type = os.getenv("WHISPER_COMPUTE_TYPE", "int8").strip().lower() or "int8"
    cpu_threads = max(2, min(os.cpu_count() or 4, 8))
    key = (model_arg, device, compute_type)

    with _model_lock:
        global _cached_model, _cached_model_key
        if _cached_model is None or _cached_model_key != key:
            try:
                from faster_whisper import WhisperModel
            except ImportError as exc:
                raise CaptionProcessingError("faster-whisper is not installed in the backend environment.") from exc
            try:
                from faster_whisper.utils import download_model as _hf_download_model
            except ImportError:
                _hf_download_model = None

            resolved_arg = model_arg
            if model_arg == "small":
                local_snap = _find_cached_whisper_small_dir()
                if local_snap is not None:
                    resolved_arg = str(local_snap)
                elif _hf_download_model is not None:
                    try:
                        cached_dir = Path(_hf_download_model("small", local_files_only=True))
                        model_bin = cached_dir / "model.bin"
                        if model_bin.is_file() and model_bin.stat().st_size > 1_000_000:
                            resolved_arg = str(cached_dir)
                        else:
                            logger.warning(
                                "Cached Whisper Small model.bin missing or incomplete (%s); re-downloading.",
                                model_bin,
                            )
                            repaired = Path(_hf_download_model("small", force_download=True))
                            repaired_bin = repaired / "model.bin"
                            if not repaired_bin.is_file() or repaired_bin.stat().st_size <= 1_000_000:
                                raise CaptionProcessingError(
                                    "Cached Whisper Small weights are incomplete (model.bin missing or 0 bytes)."
                                )
                            resolved_arg = str(repaired)
                    except CaptionProcessingError:
                        raise
                    except Exception:
                        # Not in local cache yet; let WhisperModel attempt standard download below.
                        resolved_arg = model_arg

            last_exc: Exception | None = None
            for attempt in range(1, 3):
                try:
                    logger.info(
                        "Loading Whisper Small canonical=%s arg=%s device=%s compute=%s threads=%d attempt=%d",
                        canonical_id,
                        resolved_arg,
                        device,
                        compute_type,
                        cpu_threads,
                        attempt,
                    )
                    _cached_model = WhisperModel(
                        resolved_arg,
                        device=device,
                        compute_type=compute_type,
                        cpu_threads=cpu_threads,
                        num_workers=1,
                    )
                    _cached_model_key = key
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc
                    logger.warning("Whisper Small load attempt %d failed: %s", attempt, exc)
                    time.sleep(1.5)
            if last_exc is not None:
                logger.exception("Failed to load Whisper Small", exc_info=last_exc)
                raise CaptionProcessingError(
                    "Unable to load OpenAI Whisper Small speech model. Please verify container model cache or network."
                ) from last_exc
        return _cached_model, canonical_id


def warmup_whisper_small_async() -> None:
    """Pre-load Whisper Small in background only when weights are already cached on disk."""
    if os.getenv("SKIP_WHISPER_WARMUP", "false").lower() == "true":
        return
    if _find_cached_whisper_small_dir() is None:
        logger.info("Whisper Small weights not in local cache yet; skipping startup warmup.")
        return

    def _runner() -> None:
        try:
            _get_whisper_small_model()
            logger.info("Whisper Small warmup complete")
        except Exception as exc:
            logger.warning("Whisper Small warmup skipped (%s)", exc)

    threading.Thread(target=_runner, name="whisper-warmup", daemon=True).start()


def _contains_non_latin_letters(value: str) -> bool:
    return any(ch.isalpha() and not ("a" <= ch.lower() <= "z") for ch in value)


def _transliterate_urdu_word_fallback(token: str) -> str:
    """Deterministic fallback Romanizer that preserves English tokens and punctuation."""
    if not _contains_non_latin_letters(token):
        return token

    prefix = ""
    suffix = ""
    core = token
    while core and core[0] in "\"'(«":
        prefix += core[0]
        core = core[1:]
    while core and core[-1] in ".,!?;:۔،؟\"')»":
        mapped = _URDU_CHAR_MAP.get(core[-1], core[-1])
        suffix = mapped + suffix
        core = core[:-1]

    if not core:
        return token

    if core in _URDU_COMMON_WORDS:
        return f"{prefix}{_URDU_COMMON_WORDS[core]}{suffix}"

    if not _contains_non_latin_letters(core):
        return f"{prefix}{core}{suffix}"

    letters: list[str] = []
    for idx, ch in enumerate(core):
        mapped = _URDU_CHAR_MAP.get(ch, ch)
        if not mapped:
            continue
        if (
            idx > 0
            and idx < len(core) - 1
            and letters
            and letters[-1][-1] in _CONSONANTS
            and mapped[0] in _CONSONANTS
        ):
            letters.append("a")
        letters.append(mapped)

    return f"{prefix}{''.join(letters)}{suffix}"


def urdu_to_roman(text: str) -> str:
    if not text:
        return ""
    tokens = text.split()
    return " ".join(_transliterate_urdu_word_fallback(tok) for tok in tokens)


def _validate_grouped_roman_response(payload: object, word_count: int) -> list[AlignedGroup]:
    if not isinstance(payload, dict):
        raise RomanUrduAlignmentError("Groq returned a non-object response")
    items = payload.get("groups")
    if not isinstance(items, list) or not items:
        raise RomanUrduAlignmentError("Groq response has no groups")

    groups: list[AlignedGroup] = []
    expected_start = 0
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise RomanUrduAlignmentError(f"Invalid group at position {index}")
        text = item.get("text")
        start = item.get("source_start")
        end = item.get("source_end")
        if not isinstance(text, str) or not text.strip():
            raise RomanUrduAlignmentError(f"Empty text at group {index}")
        if not isinstance(start, int) or isinstance(start, bool) or not isinstance(end, int) or isinstance(end, bool):
            raise RomanUrduAlignmentError(f"Non-integer indices at group {index}")
        if start != expected_start or end < start or end >= word_count:
            raise RomanUrduAlignmentError(f"Invalid range {start}-{end} at group {index}")
        clean_text = " ".join(text.split())
        if _contains_non_latin_letters(clean_text):
            raise RomanUrduAlignmentError(f"Non-Latin script at group {index}")
        groups.append(AlignedGroup(text=clean_text, start=start, end=end))
        expected_start = end + 1

    if expected_start != word_count:
        raise RomanUrduAlignmentError(f"Groups cover {expected_start} of {word_count} words")
    return groups


def _build_roman_response_schema(word_count: int) -> dict[str, Any]:
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "groups": {
                "type": "array",
                "minItems": 1,
                "maxItems": word_count,
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "text": {"type": "string"},
                        "source_start": {"type": "integer"},
                        "source_end": {"type": "integer"},
                    },
                    "required": ["text", "source_start", "source_end"],
                },
            }
        },
        "required": ["groups"],
    }


def _convert_roman_chunk_groq(
    client: Any,
    segment_text: str,
    words: list[str],
    context_text: str | None,
) -> list[AlignedGroup]:
    word_count = len(words)
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "grouped_roman_urdu",
            "strict": True,
            "schema": _build_roman_response_schema(word_count),
        },
    }
    messages: list[dict[str, str]] = [
        {"role": "system", "content": ROMAN_URDU_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": json.dumps(
                {
                    "segment": segment_text,
                    "context": context_text or segment_text,
                    "words": [{"index": idx, "word": w} for idx, w in enumerate(words)],
                },
                ensure_ascii=False,
            ),
        },
    ]

    last_error: Exception | None = None
    for attempt in range(1, GROQ_MAX_ATTEMPTS + 1):
        try:
            response = client.chat.completions.create(
                model=GROQ_MODEL,
                temperature=GROQ_TEMPERATURE,
                max_completion_tokens=GROQ_MAX_COMPLETION_TOKENS,
                response_format=response_format,
                messages=messages,
            )
            content = response.choices[0].message.content
            if not isinstance(content, str) or not content.strip():
                raise RomanUrduAlignmentError("Groq returned empty content")
            parsed = json.loads(content)
            return _validate_grouped_roman_response(parsed, word_count)
        except RomanUrduAlignmentError as exc:
            last_error = exc
            if attempt < GROQ_MAX_ATTEMPTS:
                messages = [
                    *messages[:2],
                    {
                        "role": "user",
                        "content": (
                            f"Rejected: {exc}. Cover all {word_count} words "
                            f"(indices 0 to {word_count - 1}) in order."
                        ),
                    },
                ]
        except Exception as exc:
            last_error = exc
        if attempt < GROQ_MAX_ATTEMPTS:
            time.sleep(0.5)

    raise RomanUrduAlignmentError(f"Groq Roman Urdu conversion failed: {last_error}")


def _transliterate_refined_segments_with_groq(segments: list[RawSegment]) -> list[str] | None:
    """Batch refined segments through Groq for context-aware Roman Urdu when GROQ_API_KEY is set."""
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key or api_key.startswith("your-"):
        return None
    try:
        groq_mod = importlib.import_module("groq")
        client = groq_mod.Groq(api_key=api_key, timeout=GROQ_TIMEOUT_SECONDS)
    except Exception:
        logger.debug("Groq SDK unavailable; falling back to local Romanizer")
        return None

    batches: list[list[RawSegment]] = []
    cur_batch: list[RawSegment] = []
    cur_words = 0
    for seg in segments:
        count = max(1, len(seg.words) or len(seg.text.split()))
        if cur_batch and cur_words + count > MAX_GROQ_WORDS_PER_REQUEST:
            batches.append(cur_batch)
            cur_batch = [seg]
            cur_words = count
        else:
            cur_batch.append(seg)
            cur_words += count
    if cur_batch:
        batches.append(cur_batch)

    roman_texts: list[str] = []
    try:
        for batch_idx, batch in enumerate(batches):
            flat_words: list[str] = []
            word_seg_index: list[int] = []
            for local_idx, seg in enumerate(batch):
                seg_words = [w.word for w in seg.words] if seg.words else seg.text.split()
                for w in seg_words:
                    flat_words.append(w)
                    word_seg_index.append(local_idx)

            if not flat_words:
                roman_texts.extend("" for _ in batch)
                continue

            batch_text = " ".join(flat_words)
            prev_ctx = " ".join(s.text for s in (batches[batch_idx - 1][-2:] if batch_idx > 0 else []))
            next_ctx = " ".join(s.text for s in (batches[batch_idx + 1][:2] if batch_idx + 1 < len(batches) else []))
            context = " ".join(part for part in (prev_ctx, batch_text, next_ctx) if part)

            groups = _convert_roman_chunk_groq(client, batch_text, flat_words, context)
            per_seg: list[list[str]] = [[] for _ in batch]
            for g in groups:
                per_seg[word_seg_index[g.start]].append(g.text)
            roman_texts.extend(
                " ".join(words) if words else urdu_to_roman(batch[i].text) for i, words in enumerate(per_seg)
            )
        return roman_texts
    except Exception as exc:
        logger.warning("Groq Roman Urdu conversion failed (%s); falling back to local Romanizer", exc)
        return None


def probe_duration(video_path: Path, ffprobe_binary: str = "ffprobe") -> float:
    if not video_path.is_file() or video_path.stat().st_size == 0:
        raise CaptionProcessingError("Video file is missing or empty")
    try:
        res = subprocess.run(
            [
                ffprobe_binary,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(video_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        duration = float(res.stdout.strip())
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
        raise CaptionProcessingError("Unsupported or corrupted video file") from exc
    if not math.isfinite(duration) or duration <= 0:
        raise CaptionProcessingError("Video duration is invalid")
    return duration


def extract_audio(video_path: Path, audio_path: Path, ffmpeg_binary: str = "ffmpeg") -> None:
    if not video_path.is_file():
        raise CaptionProcessingError("Video file is unavailable")
    cmd = [
        ffmpeg_binary,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(video_path),
        "-map",
        "0:a:0",
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "wav",
        str(audio_path),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=300)
    except FileNotFoundError as exc:
        raise CaptionProcessingError("FFmpeg is not installed on the backend.") from exc
    except subprocess.CalledProcessError as exc:
        stderr = (exc.stderr or "").lower()
        if any(tok in stderr for tok in ("invalid data", "moov atom", "error opening input", "could not find codec")):
            raise CaptionProcessingError("Unsupported or corrupted video file") from exc
        raise CaptionProcessingError("Video has no readable audio track") from exc
    except subprocess.TimeoutExpired as exc:
        raise CaptionProcessingError("Audio extraction timed out") from exc

    if not audio_path.is_file() or audio_path.stat().st_size <= 44:
        raise CaptionProcessingError("Video has no readable audio track")


def _whisper_prompt_for_language(speaking_language: str) -> tuple[str | None, str]:
    if speaking_language == "english":
        return (
            "en",
            "Clear English speech with proper punctuation.",
        )
    if speaking_language == "urdu_english_mix":
        return (
            "ur",
            "یہ اردو اور English گفتگو ہے۔",
        )
    return (
        "ur",
        "یہ صاف اردو گفتگو ہے۔",
    )


def _normalize_word_sequence(words: Iterable[CaptionWord]) -> list[CaptionWord]:
    normalized: list[CaptionWord] = []
    last_end = 0.0
    for item in words:
        text = " ".join(item.word.split())
        if not text:
            continue
        start = float(item.start)
        end = float(item.end)
        if not math.isfinite(start) or not math.isfinite(end):
            continue
        start = max(0.0, start)
        if start < last_end:
            start = last_end
        end = max(start + 0.02, end)
        last_end = end
        normalized.append(CaptionWord(word=text, start=round(start, 3), end=round(end, 3)))
    return normalized


def _split_chunk_at_boundary(words: list[CaptionWord]) -> int:
    if len(words) <= 2:
        return len(words)
    mid = len(words) // 2
    best_idx = mid
    best_score = -1.0
    for idx in range(2, len(words) - 1):
        prev_w = words[idx - 1]
        curr_w = words[idx]
        gap = max(0.0, curr_w.start - prev_w.end)
        score = gap * 4.0 - abs(idx - mid) * 0.15
        if prev_w.word.endswith(_SENTENCE_ENDINGS):
            score += 5.0
        elif prev_w.word.endswith(_CLAUSE_ENDINGS):
            score += 2.5
        if score > best_score:
            best_score = score
            best_idx = idx
    return best_idx


def _build_segment_from_words(words: list[CaptionWord]) -> RawSegment:
    clean = _normalize_word_sequence(words)
    start = clean[0].start
    end = max(clean[-1].end, round(start + 0.04, 3))
    if clean[-1].end < end:
        clean[-1] = CaptionWord(word=clean[-1].word, start=clean[-1].start, end=end)
    return RawSegment(
        start=start,
        end=end,
        text=" ".join(w.word for w in clean).strip(),
        words=tuple(clean),
    )


def refine_caption_segments(
    segments: Iterable[RawSegment],
    *,
    max_words: int = _MAX_SUBTITLE_WORDS,
    max_chars: int = _MAX_SUBTITLE_CHARS,
    max_duration: float = _MAX_SUBTITLE_DURATION,
    pause_split_seconds: float = _PAUSE_SPLIT_SECONDS,
) -> list[RawSegment]:
    """Segment Whisper output into readable, accurately timed subtitle blocks."""
    raw_list = sorted(segments, key=lambda item: item.start)
    if not raw_list:
        return []

    chunked: list[list[CaptionWord]] = []
    for seg in raw_list:
        if not math.isfinite(seg.start) or not math.isfinite(seg.end) or seg.end <= seg.start:
            continue
        if seg.words:
            seg_words = _normalize_word_sequence(seg.words)
        else:
            tokens = [tok for tok in seg.text.split() if tok]
            if not tokens:
                continue
            per = max(0.04, seg.end - seg.start) / len(tokens)
            seg_words = [
                CaptionWord(
                    word=tok,
                    start=round(seg.start + i * per, 3),
                    end=round(seg.start + (i + 1) * per, 3),
                )
                for i, tok in enumerate(tokens)
            ]
        if not seg_words:
            continue

        current: list[CaptionWord] = []
        for word in seg_words:
            if not current:
                current.append(word)
                continue
            prev = current[-1]
            gap = word.start - prev.end
            cand_chars = sum(len(w.word) for w in current) + len(current) + len(word.word)
            cand_dur = word.end - current[0].start
            ends_sentence = prev.word.endswith(_SENTENCE_ENDINGS) and len(current) >= 2
            long_pause = gap >= pause_split_seconds
            exceeds = len(current) >= 2 and (
                len(current) + 1 > max_words or cand_chars > max_chars or cand_dur > max_duration
            )
            if ends_sentence or long_pause or exceeds:
                if exceeds and not ends_sentence and not long_pause and len(current) >= 4:
                    split_at = _split_chunk_at_boundary(current)
                    if 2 <= split_at < len(current):
                        chunked.append(current[:split_at])
                        current = [*current[split_at:], word]
                        continue
                chunked.append(current)
                current = [word]
            else:
                current.append(word)
        if current:
            chunked.append(current)

    merged: list[list[CaptionWord]] = []
    idx = 0
    while idx < len(chunked):
        chunk = chunked[idx]
        if len(chunk) == 1:
            word = chunk[0]
            can_prev = False
            if merged:
                prev_chunk = merged[-1]
                prev_gap = word.start - prev_chunk[-1].end
                comb_chars = sum(len(w.word) for w in prev_chunk) + len(prev_chunk) + len(word.word)
                if (
                    prev_gap <= 0.65
                    and len(prev_chunk) + 1 <= max_words + 2
                    and comb_chars <= max_chars + 12
                    and word.end - prev_chunk[0].start <= max_duration + 0.8
                ):
                    can_prev = True
            can_next = False
            if idx + 1 < len(chunked):
                next_chunk = chunked[idx + 1]
                next_gap = next_chunk[0].start - word.end
                comb_chars = len(word.word) + 1 + sum(len(w.word) for w in next_chunk) + len(next_chunk) - 1
                if (
                    next_gap <= 0.65
                    and len(next_chunk) + 1 <= max_words + 2
                    and comb_chars <= max_chars + 12
                    and next_chunk[-1].end - word.start <= max_duration + 0.8
                ):
                    can_next = True
            if can_prev and (
                not can_next or (word.start - merged[-1][-1].end) <= (chunked[idx + 1][0].start - word.end)
            ):
                merged[-1].append(word)
                idx += 1
                continue
            if can_next:
                chunked[idx + 1] = [word, *chunked[idx + 1]]
                idx += 1
                continue
        merged.append(chunk)
        idx += 1

    refined = [_build_segment_from_words(chunk) for chunk in merged if chunk]
    for i in range(1, len(refined)):
        prev_seg = refined[i - 1]
        curr_seg = refined[i]
        if curr_seg.start < prev_seg.end:
            new_start = round(prev_seg.end, 3)
            if curr_seg.end > new_start + 0.04:
                adj_words = tuple(
                    CaptionWord(
                        word=w.word,
                        start=max(new_start, w.start),
                        end=max(max(new_start, w.start) + 0.02, w.end),
                    )
                    for w in curr_seg.words
                )
                refined[i] = RawSegment(
                    start=new_start,
                    end=max(curr_seg.end, adj_words[-1].end),
                    text=curr_seg.text,
                    words=adj_words,
                )
    return refined


def _load_wav_float32(wav_path: Path) -> Any:
    """Decode a 16 kHz mono 16-bit PCM WAV file into a float32 waveform array.

    Passing an ndarray directly to faster-whisper avoids PyAV >= 13 incompatibility
    with faster_whisper's internal ``av.open(..., metadata_errors="ignore")`` call.
    """
    with wave.open(str(wav_path), "rb") as wf:
        if wf.getnchannels() != 1 or wf.getsampwidth() != 2 or wf.getframerate() != 16000:
            raise CaptionProcessingError("Extracted audio format is invalid for Whisper Small.")
        raw_frames = wf.readframes(wf.getnframes())
    if not raw_frames:
        return np.zeros((0,), dtype=np.float32)
    return np.frombuffer(raw_frames, dtype=np.int16).astype(np.float32) / 32768.0


_AUDIO_SAMPLE_RATE = 16000


def _split_audio_chunks(
    audio_array: Any,
    *,
    target_sec: float = 25.0,
    max_sec: float = 29.0,
) -> list[tuple[float, Any]]:
    """Split long audio into <=29s pause-aligned windows so long videos transcribe end-to-end."""
    total = int(len(audio_array))
    if total == 0:
        return []

    target_n = int(target_sec * _AUDIO_SAMPLE_RATE)
    max_n = int(max_sec * _AUDIO_SAMPLE_RATE)
    min_scan_n = int(18.0 * _AUDIO_SAMPLE_RATE)
    win = int(0.4 * _AUDIO_SAMPLE_RATE)
    step = int(0.2 * _AUDIO_SAMPLE_RATE)

    chunks: list[tuple[float, Any]] = []
    pos = 0
    while pos < total:
        if total - pos <= max_n:
            chunks.append((pos / _AUDIO_SAMPLE_RATE, audio_array[pos:]))
            break
        search_end = min(total, pos + max_n)
        scan_from = min(search_end - win, pos + min_scan_n)
        best_idx = min(total, pos + target_n)
        best_energy = float("inf")
        for idx in range(max(pos + int(12.0 * _AUDIO_SAMPLE_RATE), scan_from), max(pos + 1, search_end - win), step):
            rms = float(np.mean(audio_array[idx : idx + win] ** 2))
            if rms < best_energy:
                best_energy = rms
                best_idx = idx + win // 2
        if best_idx <= pos:
            best_idx = min(total, pos + target_n)
        chunks.append((pos / _AUDIO_SAMPLE_RATE, audio_array[pos:best_idx]))
        pos = best_idx
    return chunks


def transcribe_video_file(
    video_path: Path,
    *,
    speaking_language: str = "urdu_english_mix",
    caption_language: str = "roman",
    on_progress: Callable[[int], None] | None = None,
) -> list[dict[str, Any]]:
    """Extract 16 kHz mono audio and transcribe full duration with OpenAI Whisper Small."""
    if not video_path.is_file() or video_path.stat().st_size == 0:
        raise CaptionProcessingError("Video file is missing or empty")

    duration = probe_duration(video_path)
    if on_progress:
        on_progress(10)

    with tempfile.TemporaryDirectory(prefix="pakcut-whisper-") as tmp_dir:
        wav_path = Path(tmp_dir) / "audio.wav"
        extract_audio(video_path, wav_path)
        audio_array = _load_wav_float32(wav_path)
        if on_progress:
            on_progress(20)

        if audio_array.size == 0:
            if on_progress:
                on_progress(100)
            return []

        if on_progress:
            on_progress(25)
        model, canonical_id = _get_whisper_small_model()
        if on_progress:
            on_progress(35)

        chunks = _split_audio_chunks(audio_array)
        logger.info(
            "Whisper Small transcription started model=%s speaking=%s mode=%s duration=%.2fs chunks=%d",
            canonical_id,
            speaking_language,
            caption_language,
            duration,
            len(chunks),
        )
        if on_progress:
            on_progress(40)

        collected: list[RawSegment] = []
        total_chunks = max(1, len(chunks))
        safe_duration = max(float(duration or 0.0), 0.1)
        detected_mix_language: str | None = None
        last_pct = 40
        for chunk_idx, (offset_sec, chunk_arr) in enumerate(chunks):
            if chunk_arr.size == 0:
                continue
            peak = float(np.max(np.abs(chunk_arr)))
            rms = float(np.sqrt(np.mean(chunk_arr**2)))
            if peak < 0.008 and rms < 0.002:
                pct = 40 + int(((chunk_idx + 1) / total_chunks) * 50)
                if on_progress and pct > last_pct:
                    last_pct = pct
                    on_progress(pct)
                continue

            # Trim pure leading/trailing dead silence inside the chunk for faster CPU decoding
            frame_win = int(0.2 * _AUDIO_SAMPLE_RATE)
            active_indices = np.where(np.abs(chunk_arr) >= 0.008)[0]
            if active_indices.size == 0:
                pct = 40 + int(((chunk_idx + 1) / total_chunks) * 50)
                if on_progress and pct > last_pct:
                    last_pct = pct
                    on_progress(pct)
                continue
            lead_idx = max(0, int(active_indices[0]) - frame_win)
            tail_idx = min(int(chunk_arr.size), int(active_indices[-1]) + frame_win)
            active_arr = chunk_arr[lead_idx:tail_idx]
            active_peak = float(np.max(np.abs(active_arr)))
            active_rms = float(np.sqrt(np.mean(active_arr**2)))
            if 0.01 < active_peak < 0.15 and active_rms > 0.004:
                active_arr = np.clip(active_arr * min(2.2, 0.30 / active_peak), -1.0, 1.0)
            effective_offset = offset_sec + (lead_idx / _AUDIO_SAMPLE_RATE)

            # Never pass language=None to model.transcribe for Urdu/Mix: Whisper defaults to Hindi Devanagari ("hi").
            if speaking_language == "urdu_english_mix":
                if detected_mix_language is None:
                    if hasattr(model, "detect_language"):
                        try:
                            det_lang, det_prob, _ = model.detect_language(active_arr)
                            detected_mix_language = (
                                "english" if (det_lang == "en" and float(det_prob or 0.0) >= 0.72) else "urdu"
                            )
                        except Exception as exc:
                            logger.warning("Language detection fallback to Urdu (%s)", exc)
                            detected_mix_language = "urdu"
                    else:
                        detected_mix_language = "urdu"
                chunk_effective_lang = detected_mix_language
            else:
                chunk_effective_lang = speaking_language

            whisper_lang, initial_prompt = _whisper_prompt_for_language(chunk_effective_lang)
            whisper_task = "translate" if (caption_language == "english" and whisper_lang != "en") else "transcribe"
            if whisper_task == "translate":
                initial_prompt = "Clear natural English translation."

            transcribe_kwargs: dict[str, Any] = {
                "language": whisper_lang,
                "task": whisper_task,
                "initial_prompt": initial_prompt,
                "beam_size": 1,
                "best_of": 1,
                "temperature": 0.0,
                "vad_filter": False,
                "word_timestamps": False,
                "condition_on_previous_text": False,
                "no_speech_threshold": 0.85,
                "log_prob_threshold": -1.2,
                "compression_ratio_threshold": 2.2,
                "repetition_penalty": 1.15,
                "no_repeat_ngram_size": 3,
            }
            segments_iter, _info = model.transcribe(active_arr, **transcribe_kwargs)

            for seg in segments_iter:
                no_speech_prob = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
                avg_logprob = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
                if no_speech_prob > 0.88 and avg_logprob < -1.15:
                    continue
                txt = " ".join(str(getattr(seg, "text", "")).split())
                if not txt:
                    continue
                if txt.startswith(("[", "(")) and txt.endswith(("]", ")")):
                    continue
                if any("\u0900" <= ch <= "\u097f" for ch in txt):
                    # Discard stray Devanagari hallucination if Whisper ever slips outside Urdu/English
                    continue
                s_start = max(0.0, effective_offset + float(seg.start))
                s_end = min(duration, max(s_start + 0.04, effective_offset + float(seg.end)))
                if s_end > s_start:
                    collected.append(
                        RawSegment(start=round(s_start, 3), end=round(s_end, 3), text=txt, words=())
                    )
                    seg_pct = min(90, 40 + int((s_end / safe_duration) * 50))
                    if on_progress and seg_pct > last_pct:
                        last_pct = seg_pct
                        on_progress(seg_pct)

            chunk_pct = 40 + int(((chunk_idx + 1) / total_chunks) * 50)
            if on_progress and chunk_pct > last_pct:
                last_pct = chunk_pct
                on_progress(chunk_pct)

    if not collected:
        if on_progress:
            on_progress(100)
        return []

    refined = refine_caption_segments(collected)
    if not any(_contains_non_latin_letters(seg.text) for seg in refined):
        roman_list = [seg.text for seg in refined]
    else:
        roman_list = _transliterate_refined_segments_with_groq(refined)
        if roman_list is None:
            roman_list = [urdu_to_roman(seg.text) for seg in refined]

    if on_progress:
        on_progress(95)

    return [
        {
            "start_sec": round(seg.start, 2),
            "end_sec": round(seg.end, 2),
            "text_urdu": seg.text,
            "text_roman": roman_list[idx] if idx < len(roman_list) else urdu_to_roman(seg.text),
        }
        for idx, seg in enumerate(refined)
    ]


def wrap_subtitle_lines(text: str, max_chars_per_line: int = 42, max_lines: int = 2) -> str:
    clean = " ".join(text.split())
    if not clean or len(clean) <= max_chars_per_line or max_lines <= 1:
        return clean
    words = clean.split(" ")
    if len(words) == 1:
        return clean

    if max_lines == 2 and len(clean) <= max_chars_per_line * 2:
        best_split = 1
        best_diff = len(clean)
        for i in range(1, len(words)):
            left = " ".join(words[:i])
            right = " ".join(words[i:])
            if len(left) <= max_chars_per_line and len(right) <= max_chars_per_line:
                diff = abs(len(left) - len(right))
                if diff < best_diff:
                    best_diff = diff
                    best_split = i
        left_line = " ".join(words[:best_split])
        right_line = " ".join(words[best_split:])
        if len(left_line) <= max_chars_per_line and len(right_line) <= max_chars_per_line:
            return f"{left_line}\n{right_line}"

    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip() if current else word
        if len(candidate) <= max_chars_per_line or not current or len(lines) >= max_lines - 1:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return "\n".join(lines[:max_lines])


def _format_subtitle_timestamp(seconds: float, separator: str) -> str:
    total_ms = max(0, int(round(seconds * 1000)))
    hours = total_ms // 3_600_000
    minutes = (total_ms % 3_600_000) // 60_000
    secs = (total_ms % 60_000) // 1000
    ms = total_ms % 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d}{separator}{ms:03d}"


def format_srt(segments: Iterable[CaptionSegment | dict[str, Any]], *, mode: str = "roman") -> str:
    blocks: list[str] = []
    idx = 1
    for seg in segments:
        if isinstance(seg, dict):
            start = float(seg.get("start_sec", 0.0))
            end = float(seg.get("end_sec", 0.0))
            raw_text = str(seg.get("text_urdu" if mode == "urdu" else "text_roman", "")).strip()
        else:
            start = float(seg.start_sec)
            end = float(seg.end_sec)
            raw_text = str(seg.text_urdu if mode == "urdu" else seg.text_roman).strip()
        if not raw_text or not math.isfinite(start) or not math.isfinite(end) or end <= start:
            continue
        blocks.append(
            f"{idx}\n"
            f"{_format_subtitle_timestamp(start, ',')} --> {_format_subtitle_timestamp(end, ',')}\n"
            f"{wrap_subtitle_lines(raw_text)}"
        )
        idx += 1
    return ("\n\n".join(blocks) + "\n") if blocks else ""


def format_vtt(segments: Iterable[CaptionSegment | dict[str, Any]], *, mode: str = "roman") -> str:
    blocks = ["WEBVTT"]
    for seg in segments:
        if isinstance(seg, dict):
            start = float(seg.get("start_sec", 0.0))
            end = float(seg.get("end_sec", 0.0))
            raw_text = str(seg.get("text_urdu" if mode == "urdu" else "text_roman", "")).strip()
        else:
            start = float(seg.start_sec)
            end = float(seg.end_sec)
            raw_text = str(seg.text_urdu if mode == "urdu" else seg.text_roman).strip()
        if not raw_text or not math.isfinite(start) or not math.isfinite(end) or end <= start:
            continue
        blocks.append(
            f"{_format_subtitle_timestamp(start, '.')} --> {_format_subtitle_timestamp(end, '.')}\n"
            f"{wrap_subtitle_lines(raw_text)}"
        )
    return "\n\n".join(blocks) + "\n"


_PACKAGED_FONTS_DIR = Path(__file__).resolve().parent / "fonts"
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_RTL_RLM = "\u200f"
_LTR_LRM = "\u200e"


def _is_rtl_text(value: str) -> bool:
    return any("\u0590" <= ch <= "\u08ff" for ch in value)


def _ass_time(seconds: float) -> str:
    clamped = max(0.0, float(seconds))
    hours = int(clamped // 3600)
    minutes = int((clamped % 3600) // 60)
    rem = clamped % 60
    return f"{hours}:{minutes:02d}:{rem:05.2f}"


def _ass_color(hex_color: str) -> str:
    clean = (hex_color or "").strip()
    if not _HEX_COLOR_RE.fullmatch(clean):
        clean = "#FFFFFF"
    red, green, blue = clean[1:3].upper(), clean[3:5].upper(), clean[5:7].upper()
    return f"&H00{blue}{green}{red}"


def _ass_escape(text: str) -> str:
    return text.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}").replace("\r", "")


def _resolve_export_font(font_family: str, *, is_rtl: bool) -> str:
    raw = (font_family or "").split(",")[0].strip().strip("\"'")
    lowered = raw.lower()
    if is_rtl and lowered in {"", "noto nastaliq urdu", "sans-serif", "arial", "inter", "serif"}:
        return "Noto Sans Arabic"
    if lowered in {"", "sans-serif", "inter"}:
        return "Inter"
    if lowered == "serif":
        return "DejaVu Serif"
    if lowered == "noto nastaliq urdu":
        return "Noto Sans Arabic"
    return raw


def _filter_path(path: Path) -> str:
    return str(path).replace("\\", "/").replace(":", r"\:")


def probe_video_dimensions(video_path: Path, ffprobe_binary: str = "ffprobe") -> tuple[int, int]:
    if not video_path.is_file() or video_path.stat().st_size == 0:
        raise CaptionProcessingError("Source video file is missing or empty")
    try:
        res = subprocess.run(
            [
                ffprobe_binary,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height:stream_tags=rotate:stream_side_data=rotation",
                "-of",
                "json",
                str(video_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        payload = json.loads(res.stdout)
        streams = payload.get("streams") if isinstance(payload, dict) else None
        if not streams:
            raise ValueError("No video stream found")
        stream = streams[0]
        width = int(stream["width"])
        height = int(stream["height"])
        rotation = 0
        tags = stream.get("tags") or {}
        if "rotate" in tags:
            try:
                rotation = abs(int(float(tags["rotate"]))) % 360
            except (TypeError, ValueError):
                rotation = 0
        if not rotation:
            for sd in stream.get("side_data_list") or []:
                if isinstance(sd, dict) and "rotation" in sd:
                    try:
                        rotation = abs(int(float(sd["rotation"]))) % 360
                        break
                    except (TypeError, ValueError):
                        pass
        if rotation in (90, 270):
            width, height = height, width
    except Exception as exc:
        raise CaptionProcessingError("Unable to read video dimensions for export.") from exc
    if width <= 0 or height <= 0:
        raise CaptionProcessingError("Invalid video dimensions for export.")
    return width, height


def build_ass_subtitles(
    segments: Iterable[CaptionSegment | dict[str, Any]],
    *,
    mode: str = "roman",
    font_family: str = "Inter",
    font_size: int = 24,
    color: str = "#FFFFFF",
    position: str = "bottom",
    video_width: int = 1280,
    video_height: int = 720,
) -> str:
    """Build ASS subtitle script preserving RTL Urdu ordering, positioning, and styling."""
    seg_list = list(segments)
    resolved_mode = "urdu" if mode == "urdu" else "roman"
    has_rtl = resolved_mode == "urdu" and any(
        _is_rtl_text(str(s.get("text_urdu", "") if isinstance(s, dict) else s.text_urdu)) for s in seg_list
    )
    ass_font = _resolve_export_font(font_family, is_rtl=has_rtl)
    # Scale browser preview px size cleanly relative to video height (720p baseline)
    scaled_size = max(18, int(round(max(12, min(72, font_size)) * (video_height / 480.0))))
    alignment = {"top": 8, "center": 5, "bottom": 2}.get(position, 2)
    margin_v = max(24, int(round(video_height * (0.04 if position == "center" else 0.075))))
    margin_h = max(28, int(round(video_width * 0.05)))
    primary_color = _ass_color(color)

    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {video_width}",
        f"PlayResY: {video_height}",
        "ScaledBorderAndShadow: yes",
        "WrapStyle: 2",
        "",
        "[V4+ Styles]",
        (
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, "
            "BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, "
            "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding"
        ),
        (
            f"Style: Default,{ass_font},{scaled_size},{primary_color},&H00FFFFFF,&H00000000,"
            f"&H80000000,1,0,0,0,100,100,0,0,1,2.6,1.2,{alignment},{margin_h},{margin_h},{margin_v},-1"
        ),
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    max_chars = 34 if video_width < video_height else 42
    for seg in seg_list:
        if isinstance(seg, dict):
            start = float(seg.get("start_sec", 0.0))
            end = float(seg.get("end_sec", 0.0))
            raw_text = str(seg.get("text_urdu" if resolved_mode == "urdu" else "text_roman", "")).strip()
        else:
            start = float(seg.start_sec)
            end = float(seg.end_sec)
            raw_text = str(seg.text_urdu if resolved_mode == "urdu" else seg.text_roman).strip()
        if not raw_text or not math.isfinite(start) or not math.isfinite(end) or end <= start:
            continue

        wrapped = wrap_subtitle_lines(raw_text, max_chars_per_line=max_chars, max_lines=2)
        seg_rtl = _is_rtl_text(wrapped)
        mark = _RTL_RLM if seg_rtl else _LTR_LRM
        ass_lines = [mark + _ass_escape(line) for line in wrapped.split("\n") if line.strip()]
        text_payload = r"\N".join(ass_lines)
        lines.append(f"Dialogue: 0,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{text_payload}")

    return "\n".join(lines) + "\n"


def _stage_export_fonts(target_dir: Path, custom_fonts_dir: Path | None = None) -> Path | None:
    target_dir.mkdir(parents=True, exist_ok=True)
    count = 0
    for src_dir in (_PACKAGED_FONTS_DIR, custom_fonts_dir):
        if not src_dir or not src_dir.is_dir():
            continue
        for item in src_dir.iterdir():
            if item.is_file() and item.suffix.lower() in ALLOWED_FONT_EXTS:
                shutil.copy2(item, target_dir / item.name)
                count += 1
    return target_dir if count > 0 else None


def render_captioned_video(
    input_path: Path,
    ass_content: str,
    output_path: Path,
    *,
    ffmpeg_binary: str = "ffmpeg",
    custom_fonts_dir: Path | None = None,
) -> None:
    """Burn styled ASS subtitles into an H.264/AAC MP4 video via FFmpeg."""
    work_dir = output_path.parent
    work_dir.mkdir(parents=True, exist_ok=True)
    ass_path = work_dir / "subtitles.ass"
    ass_path.write_text(ass_content, encoding="utf-8-sig")

    staged_fonts = _stage_export_fonts(work_dir / "fonts", custom_fonts_dir=custom_fonts_dir)
    subtitle_filter = f"ass=filename='{_filter_path(ass_path)}'"
    if staged_fonts is not None:
        subtitle_filter += f":fontsdir='{_filter_path(staged_fonts)}'"

    cmd = [
        ffmpeg_binary,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(input_path),
        "-vf",
        subtitle_filter,
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-c:v",
        "libx264",
        "-preset",
        "superfast",
        "-crf",
        "21",
        "-threads",
        "0",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-y",
        str(output_path),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=1800)
    except FileNotFoundError as exc:
        raise CaptionProcessingError("FFmpeg is not installed or configured for video export.") from exc
    except subprocess.TimeoutExpired as exc:
        raise CaptionProcessingError("Video export timed out.") from exc
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or "").strip()
        raise CaptionProcessingError(f"Video export failed{': ' + detail if detail else ''}") from exc
    if not output_path.is_file() or output_path.stat().st_size == 0:
        raise CaptionProcessingError("Video export produced no output file.")


def _run_caption_job(
    video_id: int,
    video_path_str: str,
    speaking_language: str = "urdu_english_mix",
    caption_language: str = "roman",
):
    db = SessionLocal()
    try:
        video = db.query(Video).filter(Video.id == video_id).first()
        if not video:
            return
        video.caption_status = "processing"
        db.commit()
        _set_job_state(video_id, progress=5, error=None, speaking_language=speaking_language)

        kwargs: dict[str, Any] = {
            "speaking_language": speaking_language,
            "on_progress": lambda pct: _set_job_state(video_id, progress=pct, error=None),
        }
        if "caption_language" in inspect.signature(transcribe_video_file).parameters:
            kwargs["caption_language"] = caption_language
        segments = transcribe_video_file(Path(video_path_str), **kwargs)
        db.query(CaptionSegment).filter(CaptionSegment.video_id == video_id).delete()
        for seg in segments:
            db.add(
                CaptionSegment(
                    video_id=video_id,
                    start_sec=seg["start_sec"],
                    end_sec=seg["end_sec"],
                    text_urdu=seg["text_urdu"],
                    text_roman=seg["text_roman"],
                )
            )
        video.caption_status = "done"
        db.commit()
        _set_job_state(video_id, progress=100, error=None)
    except CaptionProcessingError as exc:
        db.rollback()
        video = db.query(Video).filter(Video.id == video_id).first()
        if video:
            video.caption_status = "failed"
            db.commit()
        _set_job_state(video_id, progress=0, error=str(exc))
    except Exception:
        logger.exception("Unexpected caption job failure for video_id=%s", video_id)
        db.rollback()
        video = db.query(Video).filter(Video.id == video_id).first()
        if video:
            video.caption_status = "failed"
            db.commit()
        _set_job_state(video_id, progress=0, error="Caption generation failed. Please check the video and try again.")
    finally:
        db.close()


class CaptionGenerateRequest(BaseModel):
    speaking_language: Literal["urdu", "urdu_english_mix", "english"] = "urdu_english_mix"
    caption_language: Literal["urdu", "roman", "english"] = "roman"


class SegmentResponse(BaseModel):
    id: int
    start_sec: float
    end_sec: float
    text_urdu: str
    text_roman: str


class SegmentCreateRequest(BaseModel):
    start_sec: float = Field(ge=0.0)
    end_sec: float = Field(gt=0.0)
    text_urdu: str = Field(min_length=1, max_length=2000)
    text_roman: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def validate_bounds(self) -> "SegmentCreateRequest":
        if self.end_sec <= self.start_sec:
            raise ValueError("end_sec must be greater than start_sec")
        return self


class SegmentUpdateRequest(BaseModel):
    start_sec: float | None = Field(default=None, ge=0.0)
    end_sec: float | None = Field(default=None, gt=0.0)
    text_urdu: str | None = Field(default=None, max_length=2000)
    text_roman: str | None = Field(default=None, max_length=2000)


class StylePayload(BaseModel):
    language_mode: str = Field(default="roman", pattern="^(urdu|roman|english)$")
    font_family: str = Field(default="Noto Nastaliq Urdu, sans-serif", max_length=120)
    font_size: int = Field(default=24, ge=12, le=72)
    color: str = Field(default="#FFFFFF", max_length=32)
    position: str = Field(default="bottom", pattern="^(top|center|bottom)$")


class FontResponse(BaseModel):
    id: int
    name: str
    url: str


def get_fonts_dir() -> Path:
    path = get_upload_dir() / "fonts"
    path.mkdir(parents=True, exist_ok=True)
    return path


@router.post("/api/videos/{video_id}/captions/generate")
def generate_captions(
    video_id: int,
    background_tasks: BackgroundTasks,
    payload: CaptionGenerateRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    opts = payload or CaptionGenerateRequest()
    effective_mode = "english" if opts.speaking_language == "english" else opts.caption_language
    style = db.query(CaptionStyle).filter(CaptionStyle.video_id == video_id).first()
    if not style:
        style = CaptionStyle(video_id=video_id, language_mode=effective_mode)
        db.add(style)
    else:
        style.language_mode = effective_mode

    video.caption_status = "pending"
    db.commit()

    _, canonical_model = resolve_whisper_small_model()
    _set_job_state(
        video.id,
        progress=1,
        error=None,
        speaking_language=opts.speaking_language,
        model=canonical_model,
    )
    video_path = str(get_upload_dir() / video.stored_filename)
    background_tasks.add_task(_run_caption_job, video.id, video_path, opts.speaking_language, opts.caption_language)
    return {
        "video_id": video.id,
        "status": "pending",
        "model": canonical_model,
        "speaking_language": opts.speaking_language,
    }


@router.get("/api/videos/{video_id}/captions")
def get_captions(
    video_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    segs = (
        db.query(CaptionSegment)
        .filter(CaptionSegment.video_id == video_id)
        .order_by(CaptionSegment.start_sec.asc())
        .all()
    )
    state = _get_job_state(video.id)
    progress = 100 if video.caption_status == "done" else state["progress"]
    return {
        "video_id": video.id,
        "status": video.caption_status,
        "progress": progress,
        "error": state["error"],
        "model": state["model"],
        "speaking_language": state["speaking_language"],
        "segments": [
            SegmentResponse(
                id=s.id,
                start_sec=s.start_sec,
                end_sec=s.end_sec,
                text_urdu=s.text_urdu,
                text_roman=s.text_roman,
            )
            for s in segs
        ],
    }


@router.post(
    "/api/videos/{video_id}/captions/segments",
    response_model=SegmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_caption_segment(
    video_id: int,
    payload: SegmentCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    seg = CaptionSegment(
        video_id=video_id,
        start_sec=round(payload.start_sec, 2),
        end_sec=round(payload.end_sec, 2),
        text_urdu=payload.text_urdu.strip(),
        text_roman=payload.text_roman.strip(),
    )
    db.add(seg)
    if video.caption_status == "idle":
        video.caption_status = "done"
    db.commit()
    db.refresh(seg)
    return SegmentResponse(
        id=seg.id,
        start_sec=seg.start_sec,
        end_sec=seg.end_sec,
        text_urdu=seg.text_urdu,
        text_roman=seg.text_roman,
    )


@router.put("/api/captions/{segment_id}", response_model=SegmentResponse)
def update_caption_segment(
    segment_id: int,
    payload: SegmentUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seg = db.query(CaptionSegment).filter(CaptionSegment.id == segment_id).first()
    if not seg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Caption segment not found")
    video = db.query(Video).filter(Video.id == seg.video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    next_start = seg.start_sec if payload.start_sec is None else round(payload.start_sec, 2)
    next_end = seg.end_sec if payload.end_sec is None else round(payload.end_sec, 2)
    if next_end <= next_start:
        raise HTTPException(
            status_code=422,
            detail="end_sec must be greater than start_sec",
        )

    seg.start_sec = next_start
    seg.end_sec = next_end
    if payload.text_urdu is not None:
        seg.text_urdu = payload.text_urdu
    if payload.text_roman is not None:
        seg.text_roman = payload.text_roman
    db.commit()
    db.refresh(seg)
    return SegmentResponse(
        id=seg.id,
        start_sec=seg.start_sec,
        end_sec=seg.end_sec,
        text_urdu=seg.text_urdu,
        text_roman=seg.text_roman,
    )


@router.delete("/api/captions/{segment_id}", status_code=status.HTTP_200_OK)
def delete_caption_segment(
    segment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seg = db.query(CaptionSegment).filter(CaptionSegment.id == segment_id).first()
    if not seg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Caption segment not found")
    video = db.query(Video).filter(Video.id == seg.video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")
    db.delete(seg)
    db.commit()
    return {"deleted": True, "segment_id": segment_id}


@router.get("/api/videos/{video_id}/captions/export")
def export_captions(
    video_id: int,
    format: Literal["srt", "vtt"] = Query("srt"),
    mode: Literal["roman", "urdu", "english"] = Query("roman"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    segs = (
        db.query(CaptionSegment)
        .filter(CaptionSegment.video_id == video_id)
        .order_by(CaptionSegment.start_sec.asc())
        .all()
    )
    if not segs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No captions available to export")

    resolved_mode = "urdu" if mode == "urdu" else "roman"
    if format == "vtt":
        content = format_vtt(segs, mode=resolved_mode)
        media_type = "text/vtt; charset=utf-8"
    else:
        content = format_srt(segs, mode=resolved_mode)
        media_type = "application/x-subrip; charset=utf-8"

    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="pakcut-video-{video_id}.{format}"'},
    )


class VideoExportRequest(BaseModel):
    mode: Literal["roman", "urdu", "english"] | None = None
    font_family: str | None = Field(default=None, max_length=120)
    font_size: int | None = Field(default=None, ge=12, le=72)
    color: str | None = Field(default=None, max_length=32)
    position: Literal["top", "center", "bottom"] | None = None


def _handle_export_video(
    video_id: int,
    current_user: User,
    db: Session,
    *,
    mode: str | None = None,
    font_family: str | None = None,
    font_size: int | None = None,
    color: str | None = None,
    position: str | None = None,
) -> FileResponse:
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    input_path = get_upload_dir() / video.stored_filename
    if not input_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source video file missing")

    segs = (
        db.query(CaptionSegment)
        .filter(CaptionSegment.video_id == video_id)
        .order_by(CaptionSegment.start_sec.asc())
        .all()
    )
    if not segs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Generate captions before exporting video")

    saved_style = db.query(CaptionStyle).filter(CaptionStyle.video_id == video_id).first()
    resolved_mode = mode or (saved_style.language_mode if saved_style else "roman")
    resolved_font = font_family or (saved_style.font_family if saved_style else "Inter")
    resolved_size = font_size or (saved_style.font_size if saved_style else 24)
    resolved_color = color or (saved_style.color if saved_style else "#FFFFFF")
    resolved_pos = position or (saved_style.position if saved_style else "bottom")

    tmp_dir = Path(tempfile.mkdtemp(prefix=f"pakcut-export-{video_id}-"))
    try:
        width, height = probe_video_dimensions(input_path)
        ass_content = build_ass_subtitles(
            segs,
            mode=resolved_mode,
            font_family=resolved_font,
            font_size=resolved_size,
            color=resolved_color,
            position=resolved_pos,
            video_width=width,
            video_height=height,
        )
        output_path = tmp_dir / f"pakcut-captioned-{video_id}.mp4"
        render_captioned_video(
            input_path,
            ass_content,
            output_path,
            custom_fonts_dir=get_fonts_dir(),
        )
    except CaptionProcessingError as exc:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        logger.exception("Unexpected error during captioned video export video_id=%s", video_id)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Captioned video export failed")

    return FileResponse(
        path=output_path,
        media_type="video/mp4",
        filename=f"pakcut-captioned-{video_id}.mp4",
        background=BackgroundTask(shutil.rmtree, tmp_dir, True),
    )


@router.get("/api/videos/{video_id}/export-video")
def export_video_get(
    video_id: int,
    mode: Literal["roman", "urdu", "english"] | None = Query(None),
    font_family: str | None = Query(None, max_length=120),
    font_size: int | None = Query(None, ge=12, le=72),
    color: str | None = Query(None, max_length=32),
    position: Literal["top", "center", "bottom"] | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _handle_export_video(
        video_id,
        current_user,
        db,
        mode=mode,
        font_family=font_family,
        font_size=font_size,
        color=color,
        position=position,
    )


@router.post("/api/videos/{video_id}/export-video")
def export_video_post(
    video_id: int,
    payload: VideoExportRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    opts = payload or VideoExportRequest()
    return _handle_export_video(
        video_id,
        current_user,
        db,
        mode=opts.mode,
        font_family=opts.font_family,
        font_size=opts.font_size,
        color=opts.color,
        position=opts.position,
    )


@router.get("/api/videos/{video_id}/caption-style", response_model=StylePayload)
def get_caption_style(
    video_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    style = db.query(CaptionStyle).filter(CaptionStyle.video_id == video_id).first()
    if not style:
        return StylePayload()
    return StylePayload(
        language_mode=style.language_mode,
        font_family=style.font_family,
        font_size=style.font_size,
        color=style.color,
        position=style.position,
    )


@router.put("/api/videos/{video_id}/caption-style", response_model=StylePayload)
def update_caption_style(
    video_id: int,
    payload: StylePayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    style = db.query(CaptionStyle).filter(CaptionStyle.video_id == video_id).first()
    if not style:
        style = CaptionStyle(video_id=video_id)
        db.add(style)

    style.language_mode = payload.language_mode
    style.font_family = payload.font_family
    style.font_size = payload.font_size
    style.color = payload.color
    style.position = payload.position
    db.commit()
    return payload


@router.post("/api/fonts", response_model=FontResponse, status_code=status.HTTP_201_CREATED)
async def upload_font(
    file: UploadFile = File(...),
    name: str | None = Form(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orig = file.filename or "custom.ttf"
    ext = Path(orig).suffix.lower()
    if ext not in ALLOWED_FONT_EXTS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported font format. Allowed: ttf, otf, woff2",
        )

    data = await file.read()
    await file.close()
    if len(data) > MAX_FONT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Font file exceeds 5 MB limit",
        )

    stored = f"{uuid.uuid4().hex}{ext}"
    (get_fonts_dir() / stored).write_bytes(data)

    font = CustomFont(
        owner_id=current_user.id,
        name=(name or Path(orig).stem).strip() or "CustomFont",
        stored_filename=stored,
    )
    db.add(font)
    db.commit()
    db.refresh(font)
    return FontResponse(id=font.id, name=font.name, url=f"/api/fonts/{font.id}/file")


@router.get("/api/fonts", response_model=list[FontResponse])
def list_fonts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    fonts = db.query(CustomFont).filter(CustomFont.owner_id == current_user.id).all()
    return [FontResponse(id=f.id, name=f.name, url=f"/api/fonts/{f.id}/file") for f in fonts]


@router.get("/api/fonts/{font_id}/file")
def get_font_file(font_id: int, db: Session = Depends(get_db)):
    font = db.query(CustomFont).filter(CustomFont.id == font_id).first()
    if not font:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Font not found")
    path = get_fonts_dir() / font.stored_filename
    if not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Font file missing")
    return FileResponse(path=path, filename=font.stored_filename)
