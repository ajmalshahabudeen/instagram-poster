import tempfile
import threading
import logging
from uuid import uuid4

from celery import Celery
from celery.beat import PersistentScheduler

from .common import REDIS_URL, notify, store
from .instagram import AUTH_ERRORS, client_for
from .media import publish, publish_files
from .reel_audio import ReelAudioError, prepare_reel_music

app = Celery("poster", broker=REDIS_URL)
app.conf.update(
    task_ignore_result=True, worker_prefetch_multiplier=1, timezone="UTC",
    beat_scheduler="poster.tasks:QueueScheduler",
    beat_schedule={"due": {"task": "poster.sweep", "schedule": 5.0}},
)


class QueueScheduler(PersistentScheduler):
    """Read the durable schedule on Beat even when all publishing slots are busy."""

    def __init__(self, *args, **kwargs):
        self.epoch = uuid4().hex
        super().__init__(*args, **kwargs)

    def apply_entry(self, entry, producer=None):
        if entry.task != "poster.sweep":
            return super().apply_entry(entry, producer)
        try:
            due = store("sweep", epoch=self.epoch)
            if due["changed"]:
                notify()
            for post_id in due["ids"]:
                send.apply_async(args=[post_id], expires=30, producer=producer)
        except Exception:
            logging.getLogger(__name__).exception("Could not dispatch scheduled posts")


def heartbeat(attempt, stop):
    while not stop.wait(25):
        try:
            store("report", attemptId=attempt, stage="heartbeat")
        except Exception:
            # A stage change must still obtain the database lease before publishing.
            continue


@app.task(name="poster.send", acks_late=True)
def send(post_id):
    claim = store("claim", id=post_id)
    if not claim:
        return
    post, attempt = claim["post"], claim["attemptId"]
    notify()
    stop = threading.Event()
    threading.Thread(target=heartbeat, args=(attempt, stop), daemon=True).start()
    publishing = False
    try:
        with tempfile.TemporaryDirectory() as tmp:
            paths = publish_files(post, tmp)
            client = client_for(post["account"]["session"])
            reel_music = prepare_reel_music(client, post, paths[0], tmp)
            store("report", attemptId=attempt, stage="publishing")
            publishing = True
            notify()
            result = publish(client, post, paths, reel_music=reel_music)
            code = result.code
            if not code:
                raise ValueError("Missing confirmation")
            prefix = "reel" if post["format"] == "reel" else "p"
            link = f"https://www.instagram.com/{prefix}/{code}/"
    except AUTH_ERRORS:
        store("report", attemptId=attempt, stage="held", reconnect=True, reason="Instagram requires account verification. Reconnect, then review this post.")
    except ReelAudioError as exc:
        store("report", attemptId=attempt, stage="failed", reason=str(exc))
    except Exception as exc:
        stage = "uncertain" if publishing else "failed"
        message = "Check your Instagram profile before retrying." if publishing else "Check the source media and try again."
        store("report", attemptId=attempt, stage=stage, reason=f"{type(exc).__name__}. {message}")
    else:
        store("report", attemptId=attempt, stage="published", permalink=link)
    finally:
        stop.set()
        notify()
