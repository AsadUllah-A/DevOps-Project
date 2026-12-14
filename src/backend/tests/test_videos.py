import os

os.environ["SKIP_DB_INIT"] = "true"
os.environ["DATABASE_URL"] = "sqlite://"

from database import Base, get_db
from fastapi.testclient import TestClient
from main import app
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base.metadata.create_all(bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db
client = TestClient(app)


def _auth_header(email: str) -> dict[str, str]:
    client.post(
        "/api/auth/register",
        json={"email": email, "display_name": "Creator", "password": "secret123"},
    )
    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": "secret123"},
    )
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_video_upload_list_stream_and_isolation(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_MB", "1")

    user1_headers = _auth_header("creator1@pakcut.pk")
    user2_headers = _auth_header("creator2@pakcut.pk")
    token1 = user1_headers["Authorization"].split()[1]


    # Unsupported file type returns 415
    bad_type = client.post(
        "/api/videos",
        headers=user1_headers,
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_type.status_code == 415

    # Oversized file returns 413
    oversize = client.post(
        "/api/videos",
        headers=user1_headers,
        files={"file": ("big.mp4", b"0" * (1024 * 1024 + 10), "video/mp4")},
    )
    assert oversize.status_code == 413

    # Valid mp4 upload
    sample_bytes = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    up = client.post(
        "/api/videos",
        headers=user1_headers,
        data={"title": "Desi Vlog 1"},
        files={"file": ("vlog.mp4", sample_bytes, "video/mp4")},
    )
    assert up.status_code == 201
    video_id = up.json()["id"]

    assert up.json()["title"] == "Desi Vlog 1"

    # List videos for user1
    listing = client.get("/api/videos", headers=user1_headers)
    assert listing.status_code == 200
    assert len(listing.json()) == 1

    stream = client.get(f"/api/videos/{video_id}/file?token={token1}")
    assert stream.status_code == 200
    assert stream.content == sample_bytes

    # Stream video file
    stream = client.get(f"/api/videos/{video_id}/file", headers=user1_headers)
    assert stream.status_code == 200
    assert stream.content == sample_bytes

    # User2 cannot access User1 video
    forbidden = client.get(f"/api/videos/{video_id}", headers=user2_headers)
    assert forbidden.status_code == 404