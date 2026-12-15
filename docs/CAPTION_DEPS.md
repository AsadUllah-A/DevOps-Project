# PakCut Caption Engine Dependencies & Resources (Handover H2)

- **System Package (APT)**: `ffmpeg` (for audio extraction from uploaded mp4/mov/webm)
- **Python Package**: `faster-whisper>=1.1.0` (CPU `int8` inference)
- **Whisper Model**: `tiny` (~75 MB disk, ~400 MB RAM during transcription)
- **Recommended Backend Pod Resources**:
  - Requests: `250m` CPU, `512Mi` Memory
  - Limits: `1000m` CPU, `1.5Gi` Memory