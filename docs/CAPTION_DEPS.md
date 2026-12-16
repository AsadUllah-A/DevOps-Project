# PakCut Caption Engine Dependencies & Resources

- **System Package (APT)**: `ffmpeg` & `ffprobe` (for 16 kHz mono WAV audio extraction and media probing from uploaded mp4/mov/webm/mkv)
- **Python Packages**: `faster-whisper>=1.1.0` (CPU `int8` inference), `groq>=0.13.0,<1.0.0` (optional contextual Roman Urdu transliteration when `GROQ_API_KEY` is configured), `python-dotenv>=1.0.0`
- **Whisper Model**: `openai/whisper-small` (`small`, ~250 MB int8 weights on disk, ~1.2 GiB RAM during transcription; `tiny` and `base` are disallowed)
- **Recommended Backend Pod Resources**:
  - Requests: `500m` CPU, `1Gi` Memory
  - Limits: `2000m` CPU, `2Gi` Memory