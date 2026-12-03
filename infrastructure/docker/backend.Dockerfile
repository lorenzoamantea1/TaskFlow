# TaskFlow backend image. Build context is the REPO ROOT (see docker-compose.yml).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    MEDIA_DIR=/data/uploads

RUN useradd -m -u 10001 appuser

WORKDIR /app

COPY backend/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY backend/ /app/

RUN chmod +x /app/entrypoint.sh \
    && mkdir -p /data/uploads \
    && chown -R appuser:appuser /app /data/uploads

USER appuser

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
