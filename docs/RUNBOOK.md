# PakCut Operations & Evaluation Runbook

## 1. Kubernetes Deployment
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

## 2. Local Port-Forwards (When Public Tunnel Is Unavailable)
```powershell
kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80
kubectl port-forward -n monitoring svc/kube-prometheus-stack-prometheus 9090:9090
kubectl port-forward -n pakcut svc/backend 8000:8000
kubectl port-forward -n ingress-nginx svc/ingress-nginx-controller 8088:80
```

## 3. Self-Healing Verification
```powershell
kubectl delete pod -n pakcut -l app=backend --force --grace-period=0
kubectl get pods -n pakcut -w
```

## 4. Zero-Downtime Rollout & Rollback
```bash
bash scripts/uptime-check.sh https://<public-domain>/api/health 1
```
```powershell
kubectl rollout status deployment/backend -n pakcut --timeout=120s
kubectl rollout undo deployment/backend -n pakcut
```

## 5. Load & Alert Verification (`PakCutHighErrorRate`)
1. Enable the debug fault endpoint (returns `500` on `/api/debug/fail`):
```powershell
kubectl patch configmap pakcut-config -n pakcut --type merge -p '{\"data\":{\"ENABLE_DEBUG_ENDPOINTS\":\"true\"}}'
kubectl rollout restart deployment/backend -n pakcut
kubectl rollout status deployment/backend -n pakcut --timeout=120s
```
2. Verify `500` response (re-run backend port-forward if it disconnected during restart):
```powershell
curl.exe -i [http://127.0.0.1:8000/api/debug/fail](http://127.0.0.1:8000/api/debug/fail)
```
3. Generate error traffic for 3 minutes (triggers `PENDING` then `FIRING` after `for: 2m`):
```powershell
python scripts/loadgen.py --base-url [http://127.0.0.1:8000](http://127.0.0.1:8000) --mode error --duration 180 --workers 4
```
   - Watch alerts at `http://localhost:9090/alerts`
   - Watch `5xx Error Rate (%)` spike in Grafana at `http://127.0.0.1:3000`
4. Disable the debug fault endpoint after testing:
```powershell
kubectl patch configmap pakcut-config -n pakcut --type merge -p '{\"data\":{\"ENABLE_DEBUG_ENDPOINTS\":\"false\"}}'
kubectl rollout restart deployment/backend -n pakcut
kubectl rollout status deployment/backend -n pakcut --timeout=120s
```
   - Confirm `/api/debug/fail` returns `404 Not Found`.

## 6. Grafana & Loki Queries
- Request Rate: `sum by (status_code) (rate(http_requests_total[1m]))`
- P95 Latency: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`
- 5xx Error Rate: `100 * sum(rate(http_requests_total{status_code=~"5.."}[2m])) / sum(rate(http_requests_total[2m]))`
- Deployed Version: `pakcut_build_info`
- Loki Logs: `{namespace="pakcut"}`

## 7. Grafana Dashboard Resource Fix
If the Grafana pod gets OOMKilled or stuck restarting:
```powershell
kubectl set resources deployment/kube-prometheus-stack-grafana -n monitoring -c grafana --limits=cpu=1000m,memory=1Gi --requests=cpu=100m,memory=256Mi
kubectl rollout status deployment/kube-prometheus-stack-grafana -n monitoring --timeout=120s
```