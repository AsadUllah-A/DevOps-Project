import logging
import os
import time
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("pakcut.api")

from fastapi import Depends, FastAPI, HTTPException, status  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from auth import (  # noqa: E402
    LoginRequest,
    RegisterRequest,
    UserResponse,
    create_access_token,
    get_current_user,
    get_jwt_secret,
    hash_password,
    verify_password,
)
from captions import router as captions_router  # noqa: E402
from captions import warmup_whisper_small_async  # noqa: E402
from database import Base, engine, get_db  # noqa: E402
from models import User  # noqa: E402
from observability import ObservabilityMiddleware, metrics_response  # noqa: E402
from version import APP_VERSION  # noqa: E402
from videos import router as videos_router  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    get_jwt_secret()
    if os.getenv("SKIP_DB_INIT") != "true":
        last_exc: Exception | None = None
        for attempt in range(1, 6):
            try:
                Base.metadata.create_all(bind=engine)
                last_exc = None
                break
            except Exception as exc:
                last_exc = exc
                logger.warning("Database init attempt %d/5 failed (%s); retrying...", attempt, exc)
                time.sleep(2.0)
        if last_exc is not None:
            raise last_exc
        warmup_whisper_small_async()
    yield


app = FastAPI(title="PakCut API", version=APP_VERSION, lifespan=lifespan)

app.add_middleware(ObservabilityMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(videos_router)
app.include_router(captions_router)


@app.get("/health")
@app.get("/api/health")
def health_check():
    return {"status": "ok", "version": APP_VERSION}


@app.get("/metrics")
def metrics():
    return metrics_response()


@app.get("/api/debug/fail")
def debug_fail():
    if os.getenv("ENABLE_DEBUG_ENDPOINTS", "false").lower() != "true":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Simulated 500 error for alert testing",
    )


@app.post("/api/auth/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
    user = User(
        email=payload.email.lower(),
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return UserResponse(id=user.id, email=user.email, display_name=user.display_name)


@app.post("/api/auth/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    token = create_access_token(user.id, user.email)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "display_name": user.display_name},
    }


@app.get("/api/auth/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return UserResponse(
        id=current_user.id,
        email=current_user.email,
        display_name=current_user.display_name,
    )