import json
import logging
import queue
import threading
import time
from uuid import uuid4

from fastapi import HTTPException
from instagrapi.exceptions import ChallengeRequired, LoginRequired, TwoFactorRequired

from .common import cipher, notify, store
from .upload_client import UploadClient as Client

AUTH_ERRORS = (LoginRequired, ChallengeRequired, TwoFactorRequired)
# The library's HTTP diagnostics may include challenge or session information.
logging.getLogger("private_request").disabled = True
logging.getLogger("public_request").disabled = True


def client_for(session):
    client = Client()
    client.set_settings(json.loads(cipher().decrypt(session.encode())))
    return client


class Login:
    def __init__(self):
        self.state = "connecting"
        self.message = "Connecting to Instagram…"
        self.account_id = None
        self.expires = time.monotonic() + 300
        self.codes = queue.Queue(maxsize=1)

    def ask(self, *args):
        self.message = "Enter the verification code from Instagram or your authenticator."
        self.state = "verification"
        code = self.codes.get(timeout=max(1, self.expires - time.monotonic()))
        self.state = "connecting"
        return code

    def run(self, username, password, expected_id=None):
        try:
            account = store("account", id=expected_id) if expected_id else store("account", username=username.lower())
            previous = account["session"] if account else None
            client = client_for(previous) if expected_id and previous else Client()
            client.challenge_code_handler = self.ask
            try:
                ok = client.login(username, password)
            except TwoFactorRequired:
                ok = client.login(username, password, verification_code=self.ask())
            if not ok or not client.user_id:
                raise ValueError("Login incomplete")
            uid = str(client.user_id)
            if expected_id and expected_id != uid:
                self.message = "Sign in with the same Instagram account to reconnect."
                self.state = "error"
                return
            settings = client.get_settings()
            settings.pop("password", None)
            session = cipher().encrypt(json.dumps(settings).encode()).decode()
            store("connect", id=uid, username=username.lower(), session=session, previousSession=previous)
            self.account_id = uid
            self.state = "connected"
            self.message = "Account connected."
            notify()
        except queue.Empty:
            self.message = "Verification expired. Connect the account again."
            self.state = "error"
        except Exception as exc:
            self.message = f"Instagram sign-in did not complete ({type(exc).__name__}). Check your credentials and any prompts in Instagram."
            self.state = "error"

    def public(self):
        return {"state": self.state, "message": self.message, "accountId": self.account_id}


logins = {}
login_lock = threading.Lock()


def begin(username, password, expected_id):
    with login_lock:
        for key in list(logins):
            if logins[key].expires < time.monotonic():
                del logins[key]
        if sum(job.state in {"connecting", "verification"} for job in logins.values()) >= 6:
            raise HTTPException(429, "Finish the pending sign-in first.")
        token = uuid4().hex
        job = logins[token] = Login()
    threading.Thread(target=job.run, args=(username, password, expected_id), daemon=True).start()
    return {"ticket": token, **job.public()}


def login_job(token):
    job = logins.get(token)
    if not job or job.expires < time.monotonic():
        raise HTTPException(410, "Sign-in expired. Connect the account again.")
    return job


def search(account_id, query):
    account = store("account", id=account_id)
    if not account or account["status"] != "connected":
        raise HTTPException(409, "Reconnect this Instagram account.")
    try:
        matches = client_for(account["session"]).search_music(query)
    except AUTH_ERRORS:
        store("reconnect", id=account_id, session=account["session"])
        notify()
        raise HTTPException(409, "Instagram requires you to reconnect this account.")
    except Exception as exc:
        raise HTTPException(502, f"Instagram music search failed ({type(exc).__name__}).")
    result = []
    for track in matches[:30]:
        payload = track.model_dump(mode="json")
        result.append(store("track", accountId=account_id, remoteId=str(track.id), title=track.title or "Untitled", artist=track.display_artist or "", payload=json.dumps(payload), saved=False))
    return result
