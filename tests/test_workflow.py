"""Run inside the isolated integration Compose project using scripts/check.ps1."""
import io
import os
import subprocess
import time
import unittest
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi.testclient import TestClient
from PIL import Image

from poster import instagram, tasks
from poster.api import app
from poster.common import cipher, store, notify
from poster.media import publish, publish_files
from poster.reel_audio import prepare_reel_music
from poster.upload_client import UploadClient
from poster.common import MEDIA


class PosterWorkflow(unittest.TestCase):
    def setUp(self):
        self.assertEqual(os.getenv("POSTER_ISOLATED_TEST"), "1", "Use the isolated check script.")
        self.api = TestClient(app, base_url="https://testserver", headers={"x-poster-request": "1"})
        self.assertEqual(self.api.get("/api/state").status_code, 401)
        self.assertEqual(self.api.post("/api/login", json={"password": os.environ["POSTER_TEST_PASSWORD"]}).status_code, 200)
        seed = str(uuid4().int)[:16]
        self.owner = seed
        self.other = str(int(seed) + 1)
        for uid in [self.owner, self.other]:
            store("connect", id=uid, username="test_" + uid, session=cipher().encrypt(b"{}").decode())
        self.epoch = uuid4().hex
        store("sweep", epoch=self.epoch)

    def upload(self, label, upload_id=None):
        image = io.BytesIO()
        Image.new("RGB", (128, 96), "white").save(image, "PNG")
        response = self.api.post("/api/media", params={"accountId": self.owner}, headers={"x-upload-id": upload_id or str(uuid4())},
                                 files={"file": (label, image.getvalue(), "image/png")})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["id"]

    def test_disconnect_and_reconnect(self):
        asset = self.upload("keep.png")
        row = dict(format="feed", caption="Keep", trackId=None, assets=[asset],
                   due=datetime.now(timezone.utc).isoformat())
        store("schedule", accountId=self.owner, batchId=str(uuid4()), rows=[row, row])
        active, pending = store("snapshot", accountId=self.owner)["posts"]
        claim = store("claim", id=active["id"])
        url = f"/api/accounts/{self.owner}/disconnect"
        session = store("account", id=self.owner)["session"]
        for stage in ("preparing", "publishing"):
            if stage == "publishing":
                store("report", attemptId=claim["attemptId"], stage=stage)
            self.assertEqual(self.api.post(url).status_code, 409)
            self.assertEqual(store("account", id=self.owner)["session"], session)
        store("report", attemptId=claim["attemptId"], stage="published", permalink="https://example.test/post")
        for _ in range(2):
            self.assertEqual(self.api.post(url).status_code, 200)
        record = store("account", id=self.owner)
        self.assertEqual((record["session"], record["status"]), ("", "disconnected"))
        self.assertEqual(store("account", id=self.other)["status"], "connected")
        posts = store("snapshot", accountId=self.owner)["posts"]
        self.assertEqual([p["status"] for p in posts], ["published", "held"])
        self.assertEqual(posts[1]["items"][0]["assetId"], asset)
        change = dict(accountId=self.owner, ids=[pending["id"]], action="schedule", due=row["due"])
        self.assertEqual(self.api.post("/api/queue", json=change).status_code, 409)
        self.assertIsNone(store("claim", id=pending["id"]))
        fake = Mock(user_id=self.owner)
        fake.get_settings.return_value = {"authorization_data": {"test": "new session"}}
        with patch.object(instagram, "Client", return_value=fake):
            job = instagram.Login()
            job.run(record["username"], "fixture", self.owner)
        self.assertEqual(job.state, "connected")
        self.assertEqual(store("snapshot", accountId=self.owner)["posts"][1]["status"], "held")

    def test_publication(self):
        first, second = self.upload("one.png"), self.upload("two.png")
        track = store("track", accountId=self.owner, remoteId="12", title="Example", artist="Test", payload='{"id":"12"}', saved=True)
        row = dict(format="carousel", caption="Test post", trackId=track["id"], assets=[second, first], due=datetime.now(timezone.utc).isoformat())
        batch = dict(accountId=self.owner, batchId=str(uuid4()), rows=[row])
        for _ in range(2):
            response = self.api.post("/api/batches", json=batch)
            self.assertEqual(response.status_code, 200, response.text)
        posts = store("snapshot", accountId=self.owner)["posts"]
        self.assertEqual(len(posts), 1)
        post = posts[0]
        self.assertEqual([r["assetId"] for r in post["items"]], [second, first])
        bad = dict(batch, batchId=str(uuid4()), accountId=self.other)
        self.assertEqual(self.api.post("/api/batches", json=bad).status_code, 409)
        self.assertEqual(store("snapshot", accountId=self.other)["posts"], [])
        self.assertIn(post["id"], store("sweep", epoch=self.epoch)["ids"])
        fake = Mock()
        fake.album_upload_with_music.return_value = SimpleNamespace(code="simulation")
        with patch.object(tasks, "client_for", return_value=fake):
            tasks.send.run(post["id"])
            tasks.send.run(post["id"])
        self.assertEqual(fake.album_upload_with_music.call_count, 1)
        self.assertEqual(fake.album_upload_with_music.call_args.args[2]["id"], "12")
        finished = store("snapshot", accountId=self.owner)["posts"][0]
        self.assertEqual(finished["status"], "published")
        self.assertTrue(finished["permalink"].endswith("/simulation/"))

    def test_recovery(self):
        asset = self.upload("hold.png")
        due = datetime.now(timezone.utc)
        row = {"format": "feed", "caption": "", "trackId": None, "assets": [asset], "due": due.isoformat()}
        store("schedule", accountId=self.owner, batchId=str(uuid4()), rows=[row])
        store("sweep", epoch=uuid4().hex)
        post = store("snapshot", accountId=self.owner)["posts"][0]
        self.assertEqual(post["status"], "held")
        change = {"accountId": self.owner, "ids": [post["id"]], "action": "schedule", "due": due.isoformat()}
        self.assertEqual(self.api.post("/api/queue", json=change).status_code, 200)
        with patch.object(tasks, "client_for") as mock:
            mock.return_value.photo_upload.side_effect = TimeoutError()
            tasks.send.run(post["id"])
        self.assertEqual(store("snapshot", accountId=self.owner)["posts"][0]["status"], "uncertain")
        self.assertEqual(self.api.post("/api/queue", json=change).status_code, 409)
        self.assertIsNone(store("claim", id=post["id"]))
        change.update(reviewed=True, due=(due+timedelta(hours=1)).isoformat(), caption="Updated")
        self.assertEqual(self.api.post("/api/queue", json=change).status_code, 200)
        self.assertEqual(store("snapshot", accountId=self.owner)["posts"][0]["caption"], "Updated")

    def test_account_audio_library(self):
        track = SimpleNamespace(id="12345", title="Test song", display_artist="Artist",
                                model_dump=lambda mode: {"id": "12345", "title": "Test song"})
        with patch.object(instagram, "client_for") as client:
            client.return_value.search_music.return_value = [track]
            response = self.api.get("/api/audio/search", params={"accountId": self.owner, "q": "Test song"})
            self.assertEqual(response.status_code, 200, response.text)
            result = response.json()[0]
            self.assertFalse(result["saved"])
            client.return_value.search_music.assert_called_once_with("Test song")
        bookmark = {"id": result["id"], "accountId": self.owner, "saved": True}
        self.assertEqual(self.api.post("/api/audio/bookmark", json=bookmark).status_code, 200)
        self.assertEqual(store("snapshot", accountId=self.owner)["tracks"][0]["title"], "Test song")
        self.assertEqual(store("snapshot", accountId=self.other)["tracks"], [])
        self.assertEqual(self.api.post("/api/audio/bookmark", json=dict(bookmark, accountId=self.other)).status_code, 404)

    def test_challenge_and_websocket(self):
        uid = str(uuid4().int)[:16]
        fake = Mock()
        fake.user_id = uid
        fake.get_settings.return_value = {"authorization_data": {"test": "private"}}
        def login(username, password):
            return fake.challenge_code_handler(username, None) == "123456"
        fake.login.side_effect = login
        with patch.object(instagram, "Client", return_value=fake):
            response = self.api.post("/api/accounts/connect", json={"username": "verify_" + uid, "password": "test"})
            self.assertEqual(response.status_code, 200, response.text)
            route = "/api/accounts/login/" + response.json()["ticket"]
            for _ in range(50):
                if self.api.get(route).json()["state"] == "verification":
                    break
                time.sleep(.05)
            self.assertEqual(self.api.post(route, json={"code": "123456"}).status_code, 200)
            for _ in range(100):
                if self.api.get(route).json()["state"] == "connected":
                    break
                time.sleep(.05)
            self.assertEqual(self.api.get(route).json()["accountId"], uid)
        record = store("account", id=uid)
        self.assertNotIn("authorization_data", record["session"])
        self.assertIn(b"authorization_data", cipher().decrypt(record["session"]))
        for _ in range(2):
            with self.api.websocket_connect("/api/events", headers={"origin": "https://testserver", "cookie": "poster_session=" + self.api.cookies.get("poster_session")}) as ws:
                self.assertEqual(ws.receive_json()["event"], "refresh")
                notify()
                while ws.receive_json()["event"] == "heartbeat":
                    pass
                upload_id = str(uuid4())
                self.upload("progress.png", upload_id)
                for _ in range(12):
                    event = ws.receive_json()
                    if event.get("uploadId") == upload_id and event.get("percent") == 100:
                        break
                else:
                    self.fail("The WebSocket did not report the completed transfer.")
        self.assertEqual(self.api.post("/api/logout").status_code, 200)
        self.assertEqual(self.api.get("/api/state").status_code, 401)

    def test_photo_reel_and_feed_video(self):
        import tempfile
        asset = self.upload("reel.png")
        post = {"format": "reel", "caption": "", "track": {"payload": '{"id":"12","audio_cluster_id":"34","uri":"https://example.test/song.m4a","highlight_start_times_in_ms":[1000]}'}, "items": [{"asset": {"id": asset, "kind": "image"}}]}
        with tempfile.TemporaryDirectory() as tmp:
            paths = publish_files(post, tmp)
            self.assertGreater(paths[0].stat().st_size, 0)
            song = Path(tmp) / "song.m4a"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=duration=8",
                            "-c:a", "aac", str(song)], check=True)
            client = UploadClient()
            with patch.object(client, "track_download_by_url", return_value=song), patch.object(client, "clip_upload") as upload:
                music = prepare_reel_music(client, post, paths[0], tmp)
                publish(client, post, paths, reel_music=music)
                video = upload.call_args.args[0]
                data = upload.call_args.kwargs["extra_data"]["music_params"]
                self.assertEqual((data["audio_asset_id"], data["audio_asset_start_time_in_ms"], data["overlap_duration_in_ms"]),
                                 ("12", 1000, 6000))
                audio = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(video),
                                                 "-map", "0:a:0", "-f", "s16le", "-"])
                self.assertTrue(any(audio), "The uploaded image Reel must decode to audible PCM samples")
            post.update(format="feed", track=None)
            with patch.object(client, "video_upload") as upload:
                publish(client, post, paths)
                upload.assert_called_once()


def check_dispatch():
    accounts = store("snapshot", accountId="")["accounts"]
    jobs = [p for a in accounts for p in store("snapshot", accountId=a["id"])["posts"]]
    queued = next(p for p in jobs if p["status"] == "scheduled" and p["caption"] == "Updated")
    store("change", accountId=queued["accountId"], ids=[queued["id"]], action="schedule",
          due=(datetime.now(timezone.utc) + timedelta(seconds=15)).isoformat())
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        post = next(p for p in store("snapshot", accountId=queued["accountId"])["posts"] if p["id"] == queued["id"])
        if post["status"] == "published":
            assert post["permalink"].endswith("/scheduled-test/")
            print("Celery Beat dispatched the due post via Redis and the worker recorded the simulated publication.")
            return
        time.sleep(1)
    raise AssertionError(f"Timed out waiting for the scheduled post: {post['status']}")


if __name__ == "__main__":
    assert os.environ.get("POSTER_ISOLATED_TEST") == "1"
    if sys.argv[1:] == ["--verify-restart"]:
        accounts = store("snapshot", accountId="")["accounts"]
        posts = [p for account in accounts for p in store("snapshot", accountId=account["id"])["posts"]]
        assert any(p["status"] == "published" and p["track"] for p in posts)
        assert any(p["status"] == "scheduled" and p["caption"] == "Updated" for p in posts)
        assert all((MEDIA / item["assetId"] / "thumb.jpg").is_file() for p in posts for item in p["items"])
        print("Accounts, queued and published posts, selected audio, and media survived a restart.")
    elif sys.argv[1:] == ["--simulate-worker"]:
        fake = Mock()
        fake.photo_upload.return_value = SimpleNamespace(code="scheduled-test")
        with patch.object(tasks, "client_for", return_value=fake):
            tasks.app.worker_main(["worker", "--pool=solo", "--loglevel=WARNING"])
    elif sys.argv[1:] == ["--verify-dispatch"]:
        check_dispatch()
    else:
        unittest.main(verbosity=2)
