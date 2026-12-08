FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN pip install --no-cache-dir "instagrapi[video]==3.2.26" && pip install --no-cache-dir --no-deps moviepy==2.2.1
ENV IMAGEIO_FFMPEG_EXE=/usr/bin/ffmpeg
COPY backend/ /srv/poster/
