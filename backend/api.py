import hashlib
import hmac
import queue
import secrets
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

import redis.asyncio as aioredis
from anyio import CancelScope
from fastapi import FastAPI, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from pydantic import AwareDatetime, BaseModel, Field, SecretStr
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers

from . import instagram
from .common import MEDIA, REDIS_URL, bus, notify, secret, store
from .media import import_file

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
COOKIE = "poster_session"
TTL = 60 * 60 * 24 * 7
AccountId = Annotated[str, Field(pattern=r"^[0-9]{1,32}$")]
TextId = Annotated[str, Field(min_length=1, max_length=80)]


def session_key(token):
    return "poster:session:" + hashlib.sha256(token.encode()).hexdigest()


class UploadProgress:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] != "/api/media" or scope["method"] != "POST":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        try:
            upload_id = str(UUID(headers.get("x-upload-id", "")))
            total = int(headers.get("content-length", "0"))
        except ValueError:
            return await self.app(scope, receive, send)
        received, previous = 0, -5

        async def counted_receive():
            nonlocal received, previous
            message = await receive()
            if message["type"] == "http.request" and total > 0:
                received += len(message.get("body", b""))
                percent = min(100, received * 100 // total)
                if percent >= previous + 5 or (percent == 100 and previous < 100):
                    previous = percent
                    await run_in_threadpool(notify, "upload", uploadId=upload_id, percent=percent)
            return message

        return await self.app(scope, counted_receive, send)


# The authentication middleware below wraps this receiver.
app.add_middleware(UploadProgress)


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    # Validation errors may contain credentials; return only field names.
    fields = ", ".join(str(err["loc"][-1]) for err in exc.errors()[:3])
    return JSONResponse({"detail": f"Check the value for {fields}."}, 422)


@app.middleware("http")
async def require_session(req: Request, call_next):
    if req.method not in {"GET", "HEAD"}:
        origin = req.headers.get("origin")
        if req.headers.get("x-poster-request") != "1" or (origin and urlsplit(origin).netloc != req.headers.get("host")):
            return JSONResponse({"detail": "Invalid request origin."}, 403)
    if req.url.path not in {"/api/login", "/api/health"}:
        token = req.cookies.get(COOKIE)
        if not token or not await run_in_threadpool(bus.exists, session_key(token)):
            return JSONResponse({"detail": "Sign in to your dashboard."}, 401)
    response = await call_next(req)
    response.headers["cache-control"] = "no-store"
    return response


class Password(BaseModel):
    password: SecretStr


class Credentials(Password):
    username: Annotated[str, Field(pattern=r"^[a-zA-Z0-9._]{1,30}$")]
    accountId: AccountId | None = None


class Code(BaseModel):
    code: Annotated[str, Field(pattern=r"^[0-9]{6,8}$")]


class Draft(BaseModel):
    format: Literal["feed", "reel", "carousel"]
    caption: Annotated[str, Field(max_length=2200)] = ""
    due: AwareDatetime
    trackId: TextId | None = None
    assets: Annotated[list[UUID], Field(min_length=1, max_length=10)]


class Batch(BaseModel):
    accountId: AccountId
    batchId: UUID
    rows: Annotated[list[Draft], Field(min_length=1, max_length=100)]


class Change(BaseModel):
    accountId: AccountId
    ids: Annotated[list[TextId], Field(min_length=1, max_length=100)]
    action: Literal["cancel", "schedule"]
    due: AwareDatetime | None = None
    interval: Annotated[int, Field(ge=0, le=525600)] = 0
    caption: Annotated[str, Field(max_length=2200)] | None = None
    reviewed: bool = False


class Bookmark(BaseModel):
    accountId: AccountId
    id: TextId
    saved: bool


@app.get("/api/health")
def health():
    return {"ok": bool(bus.ping())}


@app.post("/api/login")
def login(data: Password, response: Response, request: Request):
    key = "poster:login-limit:" + (request.client.host if request.client else "local")
    if bus.incr(key) == 1:
        bus.expire(key, 60)
    if int(bus.get(key) or 0) > 12:
        raise HTTPException(429, "Too many sign-in attempts. Try again in a minute.")
    salt, expected = secret("password").split(":")
    actual = hashlib.scrypt(data.password.get_secret_value().encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=32)
    if not hmac.compare_digest(actual.hex(), expected):
        raise HTTPException(401, "Incorrect dashboard password.")
    token = secrets.token_urlsafe(32)
    bus.setex(session_key(token), TTL, "1")
    response.set_cookie(COOKIE, token, httponly=True, secure=True, samesite="strict", path="/", max_age=TTL)
    return {"ok": True}


@app.post("/api/logout")
def logout(req: Request, response: Response):
    bus.delete(session_key(req.cookies[COOKIE]))
    response.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="strict")
    return {"ok": True}


@app.get("/api/state")
def state(accountId: str = ""):
    return store("snapshot", accountId=accountId)


@app.post("/api/accounts/connect")
def connect(data: Credentials):
    return instagram.begin(data.username, data.password.get_secret_value(), data.accountId)


@app.post("/api/accounts/{account_id}/disconnect")
def disconnect(account_id: AccountId):
    result = store("disconnect", accountId=account_id)
    notify()
    return result


@app.get("/api/accounts/login/{ticket}")
def login_state(ticket: str):
    return instagram.login_job(ticket).public()


@app.post("/api/accounts/login/{ticket}")
def verify(ticket: str, data: Code):
    job = instagram.login_job(ticket)
    if job.state != "verification":
        raise HTTPException(409, "No code is currently required.")
    try:
        job.codes.put_nowait(data.code)
    except queue.Full:
        raise HTTPException(409, "A verification code is already pending.")
    return {"ok": True}


@app.get("/api/audio/search")
def audio_search(accountId: AccountId, q: Annotated[str, Field(min_length=1, max_length=150)]):
    return instagram.search(accountId, q)


@app.post("/api/audio/bookmark")
def bookmark(data: Bookmark):
    result = store("saveTrack", **data.model_dump())
    if not result["count"]:
        raise HTTPException(404, "Track not found.")
    notify()
    return {"ok": True}


@app.post("/api/media")
def upload(accountId: AccountId, file: UploadFile):
    return import_file(file, accountId)


@app.get("/api/media/{id}/thumb")
def thumbnail(id: UUID):
    path = MEDIA / str(id) / "thumb.jpg"
    if not path.exists():
        raise HTTPException(404, "Preview not found.")
    return FileResponse(path)


@app.post("/api/batches")
def schedule(data: Batch):
    result = store("schedule", **data.model_dump(mode="json"))
    notify()
    return result


@app.post("/api/queue")
def change(data: Change):
    result = store("change", **data.model_dump(mode="json", exclude_none=True))
    notify()
    return result


@app.websocket("/api/events")
async def events(ws: WebSocket):
    token = ws.cookies.get(COOKIE, "")
    origin = ws.headers.get("origin", "")
    client = aioredis.Redis.from_url(REDIS_URL, decode_responses=True)
    try:
        if not origin or urlsplit(origin).netloc != ws.headers.get("host") or not token or not await client.exists(session_key(token)):
            await ws.close(code=1008)
            return
        await ws.accept()
        async with client.pubsub() as channel:
            await channel.subscribe("poster:events")
            await ws.send_json({"event": "refresh"})
            while True:
                msg = await channel.get_message(ignore_subscribe_messages=True, timeout=10)
                if not await client.exists(session_key(token)):
                    await ws.close(code=1008)
                    return
                if msg:
                    await ws.send_text(msg["data"])
                else:
                    await ws.send_json({"event": "heartbeat"})
    except (WebSocketDisconnect, OSError):
        pass
    finally:
        with CancelScope(shield=True):
            await client.aclose()
