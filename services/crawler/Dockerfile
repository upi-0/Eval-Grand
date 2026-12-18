# syntax=docker/dockerfile:1

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Install ffmpeg/ffprobe for video frame extraction and minimal OpenCV runtime libs for RapidOCR
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    ffmpeg \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY services/crawler/requirements.txt /app/services/crawler/requirements.txt
RUN pip install --no-cache-dir -r /app/services/crawler/requirements.txt

# Pre-warm RapidOCR ONNX models so replicas start immediately without concurrent downloads
RUN python -c "from rapidocr_onnxruntime import RapidOCR; RapidOCR()"

COPY services/__init__.py /app/services/__init__.py
COPY services/bob.py /app/services/bob.py
COPY services/crawler/__init__.py /app/services/crawler/__init__.py
COPY services/crawler/__main__.py /app/services/crawler/__main__.py
COPY services/crawler/config.py /app/services/crawler/config.py
COPY services/crawler/frames.py /app/services/crawler/frames.py
COPY services/crawler/ocr.py /app/services/crawler/ocr.py
COPY services/crawler/output.py /app/services/crawler/output.py
COPY services/crawler/pipeline.py /app/services/crawler/pipeline.py
COPY services/crawler/ytdlp.py /app/services/crawler/ytdlp.py
COPY services/crawler/scraper /app/services/crawler/scraper
COPY services/crawler/scripts /app/services/crawler/scripts
COPY .sessionid /app/.sessionid

ENTRYPOINT ["python", "-u", "-m", "services.crawler"]
