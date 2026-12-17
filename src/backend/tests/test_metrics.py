from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_metrics_endpoint_tracks_requests():
    client.get("/api/health")
    res = client.get("/metrics")
    assert res.status_code == 200
    body = res.text
    assert "http_requests_total" in body
    assert "http_request_duration_seconds_bucket" in body
    assert "pakcut_build_info" in body