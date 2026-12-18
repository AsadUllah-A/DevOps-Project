import os
import uuid
from pathlib import Path

import jwt
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from auth import ALGORITHM, get_current_user, get_jwt_secret
from database import get_db
from models import CaptionSegment, CaptionStyle, User, Video

router = APIRouter(prefix="/api/videos", tags=["videos"])

ALLOWED_EXTENSIONS = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}
ALLOWED_MIME_TYPES = {
    "video/mp4",
    "video/x-m4v",
    "video/quicktime",
    "video/webm",
    "video/x-matroska",
    "video/matroska",
    "application/mp4",
    "application/octet-stream",
    "binary/octet-stream",
}


def get_upload_dir() -> Path:
    path = Path(os.getenv("UPLOAD_DIR", "./uploads"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_max_upload_bytes() -> int:
    try:
        mb = max(1, int(os.getenv("MAX_UPLOAD_MB", "150")))
    except ValueError:
        mb = 150
    return mb * 1024 * 1024


def _normalized_mime(content_type: str | None) -> str:
    if not content_type:
        return ""
    return content_type.split(";", 1)[0].strip().lower()


class VideoResponse(BaseModel):
    id: int
    title: str
    original_filename: str
    size_bytes: int
    caption_status: str = "idle"
    created_at: str


def to_video_response(v: Video) -> VideoResponse:
    return VideoResponse(
        id=v.id,
        title=v.title,
        original_filename=v.original_filename,
        size_bytes=v.size_bytes,
        caption_status=v.caption_status or "idle",
        created_at=v.created_at.isoformat(),
    )


@router.post("", response_model=VideoResponse, status_code=status.HTTP_201_CREATED)
async def upload_video(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orig_name = file.filename or "video.mp4"
    ext = Path(orig_name).suffix.lower()
    mime = _normalized_mime(file.content_type)
    is_valid_mime = (not mime) or mime.startswith("video/") or mime in ALLOWED_MIME_TYPES
    if ext not in ALLOWED_EXTENSIONS or not is_valid_mime:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type. Allowed: mp4, mov, webm, mkv, m4v",
        )

    max_bytes = get_max_upload_bytes()
    max_mb = max_bytes // (1024 * 1024)
    upload_dir = get_upload_dir()
    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest_path = upload_dir / stored_name

    total_bytes = 0
    try:
        with dest_path.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    out.close()
                    dest_path.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"File exceeds {max_mb} MB limit",
                    )
                out.write(chunk)
    finally:
        await file.close()

    if total_bytes == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded video file is empty.",
        )

    stored_mime = mime if mime.startswith("video/") else f"video/{ext.lstrip('.')}"
    if stored_mime == "video/mov":
        stored_mime = "video/quicktime"
    elif stored_mime == "video/mkv":
        stored_mime = "video/x-matroska"

    video = Video(
        owner_id=current_user.id,
        title=(title or Path(orig_name).stem).strip() or "Untitled Video",
        original_filename=orig_name,
        stored_filename=stored_name,
        content_type=stored_mime,
        size_bytes=total_bytes,
    )
    db.add(video)
    db.commit()
    db.refresh(video)
    return to_video_response(video)


@router.get("", response_model=list[VideoResponse])
def list_videos(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    videos = (
        db.query(Video)
        .filter(Video.owner_id == current_user.id)
        .order_by(Video.created_at.desc())
        .all()
    )
    return [to_video_response(v) for v in videos]


@router.get("/{video_id}", response_model=VideoResponse)
def get_video(
    video_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")
    return to_video_response(video)


@router.delete("/{video_id}", status_code=status.HTTP_200_OK)
def delete_video(
    video_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == current_user.id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")
    file_path = get_upload_dir() / video.stored_filename
    file_path.unlink(missing_ok=True)
    (get_upload_dir() / f".caption_job_{video_id}.json").unlink(missing_ok=True)
    db.query(CaptionSegment).filter(CaptionSegment.video_id == video_id).delete()
    db.query(CaptionStyle).filter(CaptionStyle.video_id == video_id).delete()
    db.delete(video)
    db.commit()
    return {"deleted": True, "video_id": video_id}


@router.get("/{video_id}/file")
def stream_video(
    video_id: int,
    token: str | None = Query(None),
    db: Session = Depends(get_db),
):
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token required")
    try:
        payload = jwt.decode(token, get_jwt_secret(), algorithms=[ALGORITHM])
        user_id = int(payload.get("sub", 0))
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

    video = db.query(Video).filter(Video.id == video_id, Video.owner_id == user_id).first()
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")
    file_path = get_upload_dir() / video.stored_filename
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video file missing")
    return FileResponse(path=file_path, media_type=video.content_type, filename=video.original_filename)
