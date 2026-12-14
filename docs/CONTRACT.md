# PakCut Phase-2 Interface Contract (D1-A1)

## 1. Service Ports & Routing
- Backend API: Port 8000 (K8s Service: backend, port name: http)
- Frontend UI: Port 8080 (K8s Service: frontend; proxies /api/ to backend:8000)
- Database: PostgreSQL 16 on port 5432 (Service: postgres)

## 2. CI Lint & Test Commands
- Lint: make lint (ruff check src/backend & npm --prefix src/frontend run lint)
- Test: make test (pytest src/backend & npm --prefix src/frontend test)
