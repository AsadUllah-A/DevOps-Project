# PakCut Observability & Metrics Reference (D2-A1)

## 1. Exposed Metrics (`GET /metrics`)
- `http_requests_total` (Counter): labels `method`, `path`, `status_code`
- `http_request_duration_seconds` (Histogram): labels `method`, `path`
- `http_requests_in_progress` (Gauge): labels `method`
- `pakcut_build_info` (Gauge = 1): label `version`
- Default Python process metrics (`process_cpu_seconds_total`, `process_resident_memory_bytes`)

## 2. Grafana Dashboard PromQL Queries
- **(a) Request Rate**: `sum by (status_code) (rate(http_requests_total[1m]))`
- **(a) Latency P95**: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`
- **(a) Latency P99**: `histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`
- **(b) 5xx Error Rate (%)**: `100 * sum(rate(http_requests_total{status_code=~"5.."}[2m])) / sum(rate(http_requests_total[2m]))`
- **(c) Node CPU (%)**: `100 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100`
- **(c) Pod CPU**: `sum by (pod) (rate(container_cpu_usage_seconds_total{namespace="pakcut", container!=""}[5m]))`
- **(c) Node Memory (%)**: `(1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes) * 100`
- **(c) Pod Memory**: `sum by (pod) (container_memory_working_set_bytes{namespace="pakcut", container!=""})`
- **(d) Loki Log Stream**: `{namespace="pakcut"}`
- **(e) Deployed Version**: `pakcut_build_info` (display `version` label)