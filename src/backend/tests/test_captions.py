import os

os.environ["SKIP_DB_INIT"] = "true"
os.environ["DATABASE_URL"] = "sqlite://"

import captions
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
captions.SessionLocal = TestingSessionLocal
client = TestClient(app)


def test_captions_generation_editing_style_and_fonts(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))

    client.post(
        "/api/auth/register",
        json={"email": "caption@pakcut.pk", "display_name": "Captioner", "password": "secret123"},
    )
    login = client.post(
        "/api/auth/login",
        json={"email": "caption@pakcut.pk", "password": "secret123"},
    )
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    up = client.post(
        "/api/videos",
        headers=headers,
        data={"title": "Urdu Clip"},
        files={"file": ("clip.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4")},
    )
    video_id = up.json()["id"]

    # Trigger caption generation
    gen = client.post(f"/api/videos/{video_id}/captions/generate", headers=headers)
    assert gen.status_code == 200

    caps = client.get(f"/api/videos/{video_id}/captions", headers=headers)
    assert caps.status_code == 200
    segments = caps.json()["segments"]
    assert len(segments) >= 1

    # Edit caption segment
    seg_id = segments[0]["id"]
    edit = client.put(
        f"/api/captions/{seg_id}",
        headers=headers,
        json={"text_roman": "Edited Roman Urdu Caption"},
    )
    assert edit.status_code == 200
    assert edit.json()["text_roman"] == "Edited Roman Urdu Caption"

    # Update caption style
    style = client.put(
        f"/api/videos/{video_id}/caption-style",
        headers=headers,
        json={
            "language_mode": "urdu",
            "font_family": "Jameel Noori",
            "font_size": 28,
            "color": "#FFD700",
            "position": "bottom",
        },
    )
    assert style.status_code == 200
    assert style.json()["language_mode"] == "urdu"

    # Font upload validation & success
    bad_font = client.post(
        "/api/fonts",
        headers=headers,
        files={"file": ("virus.exe", b"MZ", "application/octet-stream")},
    )
    assert bad_font.status_code == 415

    good_font = client.post(
        "/api/fonts",
        headers=headers,
        data={"name": "JameelNoori"},
        files={"file": ("jameel.ttf", b"\x00\x01\x00\x00fontdata", "font/ttf")},
    )
    assert good_font.status_code == 201
    assert good_font.json()["name"] == "JameelNoori"