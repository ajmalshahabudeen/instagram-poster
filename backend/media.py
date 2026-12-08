import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image, ImageOps

from .common import MEDIA, store

MAX_BYTES = 512 * 1024 * 1024


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file,pipe", *map(str, args)],
                   check=True, timeout=900, stderr=subprocess.PIPE)


def import_file(upload, account_id):
    if not store("account", id=account_id):
        raise HTTPException(404, "Account not found.")
    name = Path(upload.filename or "upload").name
    suffix = Path(name).suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp", ".mp4", ".mov", ".m4v"}:
        raise HTTPException(422, "Choose a JPEG, PNG, WebP, MP4, or MOV file.")
    MEDIA.mkdir(parents=True, exist_ok=True)
    asset_id = str(uuid4())
    folder = MEDIA / asset_id
    folder.mkdir()
    try:
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            source = Path(tmp) / ("source" + suffix)
            with source.open("wb") as target:
                size = 0
                while chunk := upload.file.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise HTTPException(413, "The file exceeds 512 MB.")
                    target.write(chunk)
            if suffix in {".mp4", ".mov", ".m4v"}:
                kind = "video"
                ffmpeg("-f", "mov", "-i", source, "-map", "0:v:0", "-map", "0:a:0?", "-vf",
                       "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                       "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", folder / "media.mp4")
                ffmpeg("-i", folder / "media.mp4", "-frames:v", "1", "-vf", "scale=480:-2", folder / "thumb.jpg")
            else:
                kind = "image"
                with Image.open(source, formats=["JPEG", "PNG", "WEBP"]) as original:
                    if original.width * original.height > 64_000_000:
                        raise ValueError("Image too large")
                    image = ImageOps.exif_transpose(original).convert("RGB")
                    image.thumbnail((2160, 2160))
                    image.save(folder / "media.jpg", quality=92)
                    image.thumbnail((480, 480))
                    image.save(folder / "thumb.jpg", quality=85)
    except Exception as exc:
        shutil.rmtree(folder)
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(422, "This media file could not be decoded. Try another image or video.")
    return store("asset", id=asset_id, name=name, kind=kind, accountId=account_id)


def publish_files(post, tmp):
    paths = []
    for item in post["items"]:
        asset = item["asset"]
        folder = MEDIA / asset["id"]
        path = folder / ("media.jpg" if asset["kind"] == "image" else "media.mp4")
        if not path.is_file():
            raise FileNotFoundError(path.name)
        if post["format"] == "reel" and asset["kind"] == "image":
            output = Path(tmp) / "reel.mp4"
            ffmpeg("-loop", "1", "-i", path, "-t", "6", "-r", "30", "-vf",
                   "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
                   "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", output)
            path = output
        paths.append(path)
    return paths


def publish(client, post, paths):
    caption = post["caption"]
    track = json.loads(post["track"]["payload"]) if post["track"] else None
    if post["format"] == "carousel":
        return client.album_upload_with_music(paths, caption, track) if track else client.album_upload(paths, caption)
    path = paths[0]
    thumb = MEDIA / post["items"][0]["asset"]["id"] / "thumb.jpg"
    if post["format"] == "reel":
        return client.clip_upload_with_music(path, caption, track, thumbnail=thumb) if track else client.clip_upload(path, caption, thumbnail=thumb)
    if path.suffix == ".mp4":
        return client.video_upload(path, caption, thumbnail=thumb)
    return client.photo_upload_with_music(path, caption, track) if track else client.photo_upload(path, caption)
