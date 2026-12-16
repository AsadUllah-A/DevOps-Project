# PakCut Operations & Evaluation Runbook

## 1. Kubernetes Deployment
```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/configmap.yaml
kubectl apply -f k8s/postgres.yaml
kubectl apply -f k8s/backend.yaml
kubectl apply -f k8s/frontend.yaml
kubectl apply -f k8s/ingress.yaml
kubectl apply -f k8s/monitoring/pakcut-alerts.yaml
kubectl get pods -n pakcut
```

## 2. Self-Healing Verification
```bash
kubectl delete pod -n pakcut -l app=pakcut-backend --force --grace-period=0
kubectl get pods -n pakcut -w
```

## 3. Zero-Downtime Rollout & Rollback
```bash
bash scripts/uptime-check.sh https://<public-domain>/api/health 1
kubectl rollout undo deployment/pakcut-backend -n pakcut
```

## 4. Load & Alert Verification
```bash
python scripts/loadgen.py --base-url https://<public-domain> --mode normal --duration 30
python scripts/loadgen.py --base-url https://<public-domain> --mode error --duration 150
```

## 5. Grafana & Loki Queries
- Request Rate: `sum by (status_code) (rate(http_requests_total[1m]))`
- P95 Latency: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`
- 5xx Error Rate: `100 * sum(rate(http_requests_total{status_code=~"5.."}[2m])) / sum(rate(http_requests_total[2m]))`
- Deployed Version: `pakcut_build_info`
- Loki Logs: `{namespace="pakcut"}`
