# PakCut — Desi AI Video Studio (Phase-2 DevOps)

Cloud-native AI video captioning platform supporting **Urdu** and **Roman Urdu** captions, inline editing, custom fonts, and live video overlays.

## Team & Roles
- **Asad Ullah (App & Observability Lead)**: FastAPI + React app, JWT auth, video upload/streaming, Whisper Urdu/Roman captions, Prometheus `/metrics`, JSON logs, alert rules, loadgen & uptime scripts.
- **Shahzaib Adil (Container, K8s & Monitoring Lead)**: Hardened Dockerfiles, Docker Compose, Kubernetes manifests, Prometheus + Loki + Grafana stack, Cloudflare Tunnel.
- **Ahmed Aziz (CI/CD & GitOps Lead)**: GitHub Actions CI/CD pipelines, Trivy security scans, GHCR multi-arch images, automated K8s rolling deployments.

## Architecture Breakdown
```text
Developer Push / PR (feature branch -> main)
  -> GitHub Actions CI/CD (.github/workflows/cicd.yml)
       - Lint (Ruff / oxlint) & Unit Tests (pytest / Vitest)
       - Docker Multi-Stage Build (non-root) & Trivy Security Scan
       - Push tagged images to GitHub Container Registry (ghcr.io)
       - Auto-deploy to Minikube (self-hosted runner)
  -> Kubernetes Cluster (namespace: pakcut)
       - Ingress NGINX (/api -> backend:8000, / -> frontend:8080)
       - Frontend (2 replicas, React + Vite + Nginx :8080)
       - Backend (1 replica, FastAPI + FFmpeg + Whisper :8000)
       - PostgreSQL 16 (PVC 2Gi) + Uploads PVC (2Gi)
  -> Observability Stack (namespace: monitoring)
       - Prometheus scrapes /metrics (15s via ServiceMonitor)
       - PakCutHighErrorRate alert (>5% 5xx for 2m)
       - Promtail -> Loki centralized JSON logs ({namespace="pakcut"})
       - Grafana dashboard (monitoring/dashboards/pakcut-dashboard.json)
```

## Setup Instructions

### 1. Local Development
- **Backend**: `cd src/backend && uvicorn main:app --reload --port 8000`
- **Frontend**: `cd src/frontend && npm run dev`

### 2. Local Docker Compose
```powershell
docker compose up --build
```

### 3. Kubernetes Deployment (Minikube)
```powershell
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/configmap.yaml
kubectl apply -f k8s/postgres.yaml
kubectl apply -f k8s/backend.yaml
kubectl apply -f k8s/frontend.yaml
kubectl apply -f k8s/ingress.yaml
kubectl apply -f k8s/monitoring/pakcut-alerts.yaml
kubectl get pods -n pakcut
```

### 4. Local Port-Forwards
```powershell
kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80
kubectl port-forward -n monitoring svc/kube-prometheus-stack-prometheus 9090:9090
kubectl port-forward -n pakcut svc/backend 8000:8000
kubectl port-forward -n ingress-nginx svc/ingress-nginx-controller 8088:80
```

## Observability & Documentation
- **Grafana Dashboard JSON**: `monitoring/dashboards/pakcut-dashboard.json` (Request Rate, P95/P99 Latency, 5xx Error Rate %, CPU/Memory, App Version, Loki Logs)
- **Alert Rule**: `k8s/monitoring/pakcut-alerts.yaml` (`PakCutHighErrorRate`: 5xx > 5% over 2 minutes)
- **Operations Runbook**: `docs/RUNBOOK.md`
- **Metrics Spec**: `docs/METRICS.md`
- **API Contract**: `docs/CONTRACT.md`

## Key API Endpoints
- `GET /api/health` — Service health & app version
- `GET /metrics` — Prometheus metrics
- `GET /api/debug/fail` — Alert testing endpoint (returns `404` unless `ENABLE_DEBUG_ENDPOINTS=true`)
- `POST /api/auth/register` & `POST /api/auth/login` — JWT authentication
- `POST /api/videos` & `GET /api/videos/{id}/file` — Video upload & streaming
- `POST /api/videos/{id}/captions/generate` — Urdu/Roman Urdu caption generation
- `PUT /api/captions/{segment_id}` & `PUT /api/videos/{id}/caption-style` — Caption editor & styling
- `POST /api/fonts` — Custom font upload