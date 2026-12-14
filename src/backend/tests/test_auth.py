import os

os.environ["SKIP_DB_INIT"] = "true"
os.environ["DATABASE_URL"] = "sqlite://"

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from database import Base, get_db
from main import app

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


def test_register_login_and_me():
    reg = client.post(
        "/api/auth/register",
        json={"email": "asad@pakcut.pk", "display_name": "Asad", "password": "secret123"},
    )
    assert reg.status_code == 201
    assert reg.json()["email"] == "asad@pakcut.pk"

    dup = client.post(
        "/api/auth/register",
        json={"email": "asad@pakcut.pk", "display_name": "Asad", "password": "secret123"},
    )
    assert dup.status_code == 409

    bad = client.post(
        "/api/auth/login",
        json={"email": "asad@pakcut.pk", "password": "wrongpassword"},
    )
    assert bad.status_code == 401

    login = client.post(
        "/api/auth/login",
        json={"email": "asad@pakcut.pk", "password": "secret123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["display_name"] == "Asad"

    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401
