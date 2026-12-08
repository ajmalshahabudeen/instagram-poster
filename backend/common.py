import json
import os
from functools import lru_cache
from pathlib import Path

import httpx
import redis
from cryptography.fernet import Fernet
from fastapi import HTTPException

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
MEDIA = Path(os.getenv("MEDIA_DIR", "/media"))
bus = redis.Redis.from_url(REDIS_URL, decode_responses=True)


@lru_cache
def secret(name):
    return (Path(os.getenv("POSTER_SECRETS", "/run/poster")) / name).read_text().strip()


@lru_cache
def cipher():
    return Fernet(secret("key").encode())


def store(op, **data):
    response = httpx.post(
        os.getenv("STORE_URL", "http://web:3000/api/internal"),
        headers={"x-poster-token": secret("internal")},
        json={"op": op, "data": data}, timeout=25,
    )
    if response.is_error:
        raise HTTPException(response.status_code, response.json().get("detail", "Database unavailable."))
    return response.json()


def notify(event="refresh", **data):
    # SQLite is authoritative. A brief event-bus outage must not undo a commit.
    try:
        bus.publish("poster:events", json.dumps({"event": event, **data}))
    except redis.RedisError:
        pass
