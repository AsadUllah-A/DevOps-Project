import os

os.environ["SKIP_DB_INIT"] = "true"
os.environ["DATABASE_URL"] = "sqlite://"

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import captions
from database import Base, get_db
from main import app

engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base.metadata.create_all(bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db
captions.SessionLocal = TestingSessionLocal
client = TestClient(app)


def _auth_headers(email: str, display_name: str = "Captioner") -> dict[str, str]:
    client.post(
        "/api/auth/register",
        json={"email": email, "display_name": display_name, "password": "secret123"},
    )
    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": "secret123"},
    )
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_whisper_small_enforced_and_tiny_base_rejected():
    assert captions.resolve_whisper_small_model("openai/whisper-small") == ("small", "openai/whisper-small")
    assert captions.resolve_whisper_small_model("small") == ("small", "openai/whisper-small")
    for disallowed in ("tiny", "base", "openai/whisper-tiny", "openai/whisper-base"):
        with pytest.raises(captions.CaptionProcessingError):
            captions.resolve_whisper_small_model(disallowed)


def test_refine_caption_segments_splits_long_utterance_and_merges_single_word():
    words = (
        captions.CaptionWord("آج", 0.0, 0.3),
        captions.CaptionWord("ہم", 0.3, 0.6),
        captions.CaptionWord("پاک", 0.6, 0.9),
        captions.CaptionWord("کٹ", 0.9, 1.2),
        captions.CaptionWord("میں", 1.2, 1.5),
        captions.CaptionWord("ویڈیو", 1.5, 1.8),
        captions.CaptionWord("بنائیں", 1.8, 2.2),
        captions.CaptionWord("گے۔", 2.2, 2.5),
        captions.CaptionWord("شکریہ۔", 3.5, 4.0),
    )
    raw = [captions.RawSegment(start=0.0, end=4.0, text=" ".join(w.word for w in words), words=words)]
    refined = captions.refine_caption_segments(raw)

    assert len(refined) == 2
    assert refined[0].text.endswith("گے۔")
    assert refined[1].text == "شکریہ۔"
    assert refined[0].end <= refined[1].start


def test_urdu_to_roman_and_subtitle_formats():
    roman = captions.urdu_to_roman("پاک کٹ میں AI captions")
    assert "AI captions" in roman
    assert "mein" in roman

    segs = [
        {
            "start_sec": 0.25,
            "end_sec": 3.5,
            "text_urdu": "السلام علیکم، خوش آمدید",
            "text_roman": "Assalam alaikum, welcome to PakCut Studio captions test",
        }
    ]
    srt = captions.format_srt(segs, mode="roman")
    assert "00:00:00,250 --> 00:00:03,500" in srt
    assert "\n" in srt.strip().splitlines()[-2] or "PakCut Studio" in srt

    vtt = captions.format_vtt(segs, mode="urdu")
    assert vtt.startswith("WEBVTT")
    assert "00:00:00.250 --> 00:00:03.500" in vtt
    assert "السلام علیکم" in vtt


def test_captions_generation_editing_export_style_fonts_and_delete(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(
        captions,
        "transcribe_video_file",
        lambda path, speaking_language="urdu_english_mix", on_progress=None: [
            {
                "start_sec": 0.0,
                "end_sec": 2.5,
                "text_urdu": "السلام علیکم دوستو",
                "text_roman": "Assalam alaikum dosto",
            },
            {
                "start_sec": 2.6,
                "end_sec": 5.0,
                "text_urdu": "آج ہم نئی ویڈیو بنائیں گے",
                "text_roman": "aaj hum nayi video banayenge",
            },
        ],
    )

    headers = _auth_headers("caption@pakcut.pk")

    up = client.post(
        "/api/videos",
        headers=headers,
        data={"title": "Urdu Clip"},
        files={"file": ("clip.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4")},
    )
    assert up.status_code == 201
    video_id = up.json()["id"]

    # Trigger caption generation
    gen = client.post(
        f"/api/videos/{video_id}/captions/generate",
        headers=headers,
        json={"speaking_language": "urdu_english_mix", "caption_language": "roman"},
    )
    assert gen.status_code == 200
    assert gen.json()["model"] == "openai/whisper-small"

    caps = client.get(f"/api/videos/{video_id}/captions", headers=headers)
    assert caps.status_code == 200
    assert caps.json()["status"] == "done"
    segments = caps.json()["segments"]
    assert len(segments) == 2

    # Edit caption segment (text + timestamps) & reject invalid timing
    seg_id = segments[0]["id"]
    bad_edit = client.put(
        f"/api/captions/{seg_id}",
        headers=headers,
        json={"start_sec": 4.0, "end_sec": 2.0},
    )
    assert bad_edit.status_code == 422

    edit = client.put(
        f"/api/captions/{seg_id}",
        headers=headers,
        json={"start_sec": 0.1, "end_sec": 2.4, "text_roman": "Edited Roman Urdu Caption"},
    )
    assert edit.status_code == 200
    assert edit.json()["text_roman"] == "Edited Roman Urdu Caption"
    assert edit.json()["start_sec"] == 0.1

    # Add & delete a custom cue
    created_seg = client.post(
        f"/api/videos/{video_id}/captions/segments",
        headers=headers,
        json={"start_sec": 5.2, "end_sec": 7.0, "text_urdu": "شکریہ", "text_roman": "Shukriya"},
    )
    assert created_seg.status_code == 201
    extra_id = created_seg.json()["id"]

    # Export SRT & VTT
    srt_res = client.get(f"/api/videos/{video_id}/captions/export?format=srt&mode=roman", headers=headers)
    assert srt_res.status_code == 200
    assert "Edited Roman Urdu Caption" in srt_res.text
    assert "00:00:00,100 --> 00:00:02,400" in srt_res.text

    vtt_res = client.get(f"/api/videos/{video_id}/captions/export?format=vtt&mode=urdu", headers=headers)
    assert vtt_res.status_code == 200
    assert vtt_res.text.startswith("WEBVTT")
    assert "شکریہ" in vtt_res.text

    del_seg = client.delete(f"/api/captions/{extra_id}", headers=headers)
    assert del_seg.status_code == 200

    # Update caption style
    style = client.put(
        f"/api/videos/{video_id}/caption-style",
        headers=headers,
        json={
            "language_mode": "urdu",
            "font_family": "Jameel Noori",
            "font_size": 28,
            "color": "#FFD700",
            "position": "bottom",
        },
    )
    assert style.status_code == 200
    assert style.json()["language_mode"] == "urdu"

    # Font upload validation & success
    bad_font = client.post(
        "/api/fonts",
        headers=headers,
        files={"file": ("virus.exe", b"MZ", "application/octet-stream")},
    )
    assert bad_font.status_code == 415

    good_font = client.post(
        "/api/fonts",
        headers=headers,
        data={"name": "JameelNoori"},
        files={"file": ("jameel.ttf", b"\x00\x01\x00\x00fontdata", "font/ttf")},
    )
    assert good_font.status_code == 201
    assert good_font.json()["name"] == "JameelNoori"

    # Delete video & verify stored video and job state file cleanup
    stored_files = [p for p in Path(tmp_path).iterdir() if p.is_file() and p.suffix == ".mp4"]
    assert len(stored_files) == 1
    del_vid = client.delete(f"/api/videos/{video_id}", headers=headers)
    assert del_vid.status_code == 200
    assert not stored_files[0].exists()
    assert not (Path(tmp_path) / f".caption_job_{video_id}.json").exists()


def test_corrupt_video_sets_failed_status_without_fake_captions(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    headers = _auth_headers("corrupt@pakcut.pk", "CorruptTester")

    up = client.post(
        "/api/videos",
        headers=headers,
        data={"title": "Corrupt Clip"},
        files={"file": ("bad.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4")},
    )
    assert up.status_code == 201
    video_id = up.json()["id"]

    gen = client.post(f"/api/videos/{video_id}/captions/generate", headers=headers)
    assert gen.status_code == 200

    caps = client.get(f"/api/videos/{video_id}/captions", headers=headers)
    assert caps.status_code == 200
    body = caps.json()
    assert body["status"] == "failed"
    assert body["segments"] == []
    assert body["error"]


def test_build_ass_subtitles_and_video_export_endpoint(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))

    ass_urdu = captions.build_ass_subtitles(
        [{"start_sec": 0.0, "end_sec": 2.5, "text_urdu": "السلام علیکم دوستو", "text_roman": "Assalam alaikum"}],
        mode="urdu",
        font_family="Noto Nastaliq Urdu, sans-serif",
        font_size=26,
        color="#22C55E",
        position="bottom",
        video_width=1280,
        video_height=720,
    )
    assert "Style: Default,Noto Sans Arabic" in ass_urdu
    assert "&H005EC522" in ass_urdu
    assert ",-1\n" in ass_urdu
    assert "\u200fالسلام علیکم دوستو" in ass_urdu

    headers = _auth_headers("export@pakcut.pk", "Exporter")
    up = client.post(
        "/api/videos",
        headers=headers,
        data={"title": "Export Clip"},
        files={"file": ("clip.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4")},
    )
    video_id = up.json()["id"]

    # Exporting before captions exist returns 404
    no_caps = client.post(f"/api/videos/{video_id}/export-video", headers=headers)
    assert no_caps.status_code == 404

    seg = client.post(
        f"/api/videos/{video_id}/captions/segments",
        headers=headers,
        json={"start_sec": 0.0, "end_sec": 2.0, "text_urdu": "خوش آمدید", "text_roman": "Welcome to PakCut"},
    )
    assert seg.status_code == 201

    monkeypatch.setattr(captions, "probe_video_dimensions", lambda path: (1280, 720))

    def fake_render(input_path, ass_content, output_path, **kwargs):
        assert "Welcome to PakCut" in ass_content
        output_path.write_bytes(b"ftypmp4-rendered")

    monkeypatch.setattr(captions, "render_captioned_video", fake_render)

    exp = client.post(
        f"/api/videos/{video_id}/export-video",
        headers=headers,
        json={"mode": "roman", "color": "#22C55E", "position": "bottom"},
    )
    assert exp.status_code == 200
    assert exp.headers["content-type"].startswith("video/mp4")
    assert exp.content == b"ftypmp4-rendered"


def test_split_audio_chunks_covers_long_multi_minute_waveforms():
    import numpy as np

    sr = 16000
    # 75s simulated waveform (1.25 min) with a natural quiet pause around 24s and 50s
    wave = np.full((75 * sr,), 0.05, dtype=np.float32)
    wave[24 * sr : 25 * sr] = 0.0
    wave[49 * sr : 50 * sr] = 0.0

    chunks = captions._split_audio_chunks(wave)
    assert len(chunks) == 3
    assert chunks[0][0] == 0.0
    assert 23.0 <= chunks[1][0] <= 26.0
    assert 48.0 <= chunks[2][0] <= 51.0
    assert sum(len(c[1]) for c in chunks) == len(wave)


def test_upload_accepts_octet_stream_mime_for_valid_extensions(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    headers = _auth_headers("uploader@pakcut.pk", "Uploader")

    mkv_up = client.post(
        "/api/videos",
        headers=headers,
        data={"title": "Octet MKV"},
        files={"file": ("mobile_clip.mkv", b"\x1a\x45\xdf\xa3mkvdata", "application/octet-stream")},
    )
    assert mkv_up.status_code == 201
    assert mkv_up.json()["title"] == "Octet MKV"

    bad_ext = client.post(
        "/api/videos",
        headers=headers,
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_ext.status_code == 415


def test_job_state_persists_across_disk_reads(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    captions._set_job_state(999, progress=65, error=None, speaking_language="urdu")
    with captions._job_state_lock:
        captions._job_state.clear()
    restored = captions._get_job_state(999)
    assert restored["progress"] == 65
    assert restored["speaking_language"] == "urdu"


def test_urdu_mix_forces_urdu_over_hindi_and_english_mode_translates(tmp_path, monkeypatch):
    import types

    import numpy as np

    video_file = tmp_path / "sample.mp4"
    video_file.write_bytes(b"\x00\x00\x00\x18ftypmp42")
    monkeypatch.setattr(captions, "probe_duration", lambda p: 4.0)
    monkeypatch.setattr(captions, "extract_audio", lambda vp, ap: ap.write_bytes(b"wav"))
    monkeypatch.setattr(captions, "_load_wav_float32", lambda wp: np.full((16000 * 4,), 0.2, dtype=np.float32))

    calls: list[dict[str, object]] = []

    class FakeModel:
        def detect_language(self, arr):
            return ("hi", 0.92, [])

        def transcribe(self, arr, **kwargs):
            calls.append(kwargs)
            txt = "Hello everyone today" if kwargs.get("task") == "translate" else "السلام علیکم دوستو"
            seg = types.SimpleNamespace(start=0.2, end=3.2, text=txt, no_speech_prob=0.1, avg_logprob=-0.2)
            return ([seg], types.SimpleNamespace(language=kwargs.get("language"), language_probability=0.95))

    monkeypatch.setattr(captions, "_get_whisper_small_model", lambda: (FakeModel(), "openai/whisper-small"))

    urdu_segs = captions.transcribe_video_file(
        video_file,
        speaking_language="urdu_english_mix",
        caption_language="roman",
    )
    assert calls[0]["language"] == "ur"
    assert calls[0]["task"] == "transcribe"
    assert urdu_segs[0]["text_urdu"] == "السلام علیکم دوستو"
    assert "assalam" in urdu_segs[0]["text_roman"].lower()

    calls.clear()
    en_segs = captions.transcribe_video_file(
        video_file,
        speaking_language="urdu",
        caption_language="english",
    )
    assert calls[0]["language"] == "ur"
    assert calls[0]["task"] == "translate"
    assert en_segs[0]["text_roman"] == "Hello everyone today"
