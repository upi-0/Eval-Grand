# syntax=docker/dockerfile:1

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/root/.local/bin:${PATH}"

# Install ffmpeg for video frame extraction (services/ai/media.py) and curl/ca-certificates for agy CLI
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Install Google Antigravity CLI (`agy`) for Pilar 2B OSINT extraction
RUN curl -fsSL https://antigravity.google/cli/install.sh | bash \
    && agy --version

WORKDIR /app

COPY services/ai/requirements.txt /app/services/ai/requirements.txt
RUN pip install --no-cache-dir -r /app/services/ai/requirements.txt

COPY services/__init__.py /app/services/__init__.py
COPY services/bob.py /app/services/bob.py
COPY services/ai/__init__.py /app/services/ai/__init__.py
COPY services/ai/__main__.py /app/services/ai/__main__.py
COPY services/ai/config.py /app/services/ai/config.py
COPY services/ai/criteria.py /app/services/ai/criteria.py
COPY services/ai/media.py /app/services/ai/media.py
COPY services/ai/schemas.py /app/services/ai/schemas.py
COPY services/ai/storage.py /app/services/ai/storage.py
COPY services/ai/decision /app/services/ai/decision
COPY services/ai/harness /app/services/ai/harness
COPY services/ai/scripts /app/services/ai/scripts
COPY .agents /app/.agents

RUN mkdir -p /app/services/ai/data/cache /root/.gemini/antigravity-cli

CMD ["python", "-u", "-m", "services.ai"]
