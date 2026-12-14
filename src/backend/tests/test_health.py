from fastapi.testclient import TestClient

from main import app
from version import APP_VERSION

client = TestClient(app)


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "version": APP_VERSION}


def test_api_health():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["version"] == APP_VERSION
