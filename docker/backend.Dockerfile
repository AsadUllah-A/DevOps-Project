FROM python:3.12-slim AS builder

WORKDIR /app
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY src/backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

FROM python:3.12-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 pakcut \
    && useradd --uid 10001 --gid pakcut --create-home --shell /bin/sh pakcut

WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/opt/hf_cache \
    HF_HUB_DISABLE_XET=1 \
    HF_HUB_ENABLE_HF_TRANSFER=0

# Pre-bake OpenAI Whisper Small weights in CI (PREBAKE_WHISPER=true) or best-effort locally
ARG PREBAKE_WHISPER=false
RUN mkdir -p /opt/hf_cache /data/uploads \
    && (python -c "import pathlib; from faster_whisper.utils import download_model; p = pathlib.Path(download_model('small')); assert (p / 'model.bin').stat().st_size > 100_000_000, 'Incomplete Whisper Small model.bin'" \
        || [ "$PREBAKE_WHISPER" != "true" ]) \
    && chown -R 10001:10001 /opt/hf_cache /data/uploads

COPY --chown=10001:10001 src/backend/ /app/

USER 10001
EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
    CMD python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/health')"

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
