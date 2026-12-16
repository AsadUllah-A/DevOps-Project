# PakCut — Desi AI Video Studio (Phase-2 DevOps)

Cloud-native AI video captioning platform supporting **Urdu** and **Roman Urdu** captions, inline editing, custom fonts, and live video overlays.

## Team & Roles
- **Asad Ullah (App & Observability Lead)**: FastAPI + React app, JWT auth, video upload/streaming, Whisper Urdu/Roman captions, Prometheus /metrics, JSON logs, alert rules, loadgen & uptime scripts.
- **Shahzaib Adil (Container, K8s & Monitoring Lead)**: Hardened Dockerfiles, Docker Compose, Kubernetes manifests, Prometheus + Loki + Grafana stack, Cloudflare Tunnel.
- **Ahmed Aziz (CI/CD & GitOps Lead)**: GitHub Actions CI/CD pipelines, Trivy security scans, GHCR multi-arch images, automated K8s rolling deployments.

## Quick Start
- **Backend**: `uvicorn main:app --reload --port 8000` (inside `src/backend`)
- **Frontend**: `npm run dev` (inside `src/frontend`)

## Key Endpoints
- `GET /api/health` — Service health & version
- `GET /metrics` — Prometheus metrics
- `POST /api/auth/register` & `POST /api/auth/login` — JWT auth
- `POST /api/videos` & `GET /api/videos/{id}/file` — Video upload & streaming
- `POST /api/videos/{id}/captions/generate` — Urdu/Roman Urdu caption generation
- `PUT /api/captions/{segment_id}` & `PUT /api/videos/{id}/caption-style` — Caption editor & styling
- `POST /api/fonts` — Custom font upload
