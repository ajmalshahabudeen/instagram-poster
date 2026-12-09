import json
import shutil
import subprocess
import tempfile
from fractions import Fraction
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image, ImageOps

from .common import MEDIA, store

MAX_BYTES = 512 * 1024 * 1024
VIDEO_QUALITY = ("-preset", "medium", "-crf", "15", "-maxrate", "25M", "-bufsize", "25M")


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file,pipe", *map(str, args)],
                   check=True, timeout=900, stderr=subprocess.PIPE)


def prepare_video(source, target):
    probe = subprocess.run([
        "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-f", "mov",
        "-show_streams", "-of", "json", str(source),
    ], check=True, timeout=30, capture_output=True)
    streams = json.loads(probe.stdout)["streams"]
    video = next(s for s in streams if s["codec_type"] == "video" and not s["disposition"]["attached_pic"])
    audio = next((s for s in streams if s["codec_type"] == "audio"), None)
    rate = video["avg_frame_rate"]
    fps = Fraction(rate) if rate not in {"N/A", "0/0"} else 0
    rotated = any(s.get("rotation", 0) for s in video.get("side_data_list", []))
    compatible = (
        video["codec_name"] in {"h264", "hevc"} and video.get("pix_fmt") in {"yuv420p", "yuv420p10le"}
        and video["width"] <= 1920 and video["height"] <= 3414 and not rotated
        and video.get("sample_aspect_ratio", "1:1") in {"1:1", "N/A"}
        and 23 <= fps <= 60 and 0 < int(video.get("bit_rate", 0)) <= 25_000_000
    )
    video_args = ["-c:v", "copy"]
    if not compatible:
        filters = [
            "scale=w='max(2,trunc(min(1920,min(ih,3414)*dar)/2)*2)':h='max(2,trunc(ow/dar/2)*2)':flags=lanczos",
            "setsar=1",
        ]
        if not 23 <= fps <= 60:
            filters.append("fps=60" if fps > 60 else "fps=30")
        high_depth = video.get("pix_fmt", "").endswith(("10le", "12le")) or video.get("color_transfer") in {"smpte2084", "arib-std-b67"}
        codec, pixels = ("libx265", "yuv420p10le") if high_depth else ("libx264", "yuv420p")
        video_args = ["-vf", ",".join(filters), "-c:v", codec, "-pix_fmt", pixels, *VIDEO_QUALITY]
    audio_args = ["-c:a", "copy"]
    if audio and (audio["codec_name"] != "aac" or int(audio["sample_rate"]) > 48000 or audio["channels"] > 2):
        audio_args = ["-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", str(min(2, audio["channels"]))]
    ffmpeg("-f", "mov", "-i", source, "-map", f"0:{video['index']}", "-map", "0:a:0?",
           *video_args, *audio_args, "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart", target)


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
                prepare_video(source, folder / "media.mp4")
                ffmpeg("-i", folder / "media.mp4", "-frames:v", "1", "-vf", "scale=480:-2", folder / "thumb.jpg")
            else:
                kind = "image"
                with Image.open(source, formats=["JPEG", "PNG", "WEBP"]) as original:
                    if original.width * original.height > 64_000_000:
                        raise ValueError("Image too large")
                    image = ImageOps.exif_transpose(original)
                    if image.has_transparency_data:
                        rgba = image.convert("RGBA")
                        image = Image.new("RGB", rgba.size, "white")
                        image.paste(rgba, mask=rgba.getchannel("A"))
                    else:
                        image = image.convert("RGB")
                    if original.format == "JPEG" and original.mode == "RGB" and original.getexif().get(274, 1) == 1:
                        shutil.copyfile(source, folder / "media.jpg")
                    else:
                        image.save(folder / "media.png")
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
    for index, item in enumerate(post["items"]):
        asset = item["asset"]
        folder = MEDIA / asset["id"]
        if asset["kind"] == "image":
            path = folder / "media.png"
            if not path.is_file():
                path = folder / "media.jpg"
        else:
            path = folder / "media.mp4"
        if not path.is_file():
            raise FileNotFoundError(path.name)
        output = Path(tmp) / f"{index}.mp4"
        if post["format"] == "reel" and asset["kind"] == "image":
            ffmpeg("-loop", "1", "-i", path, "-t", "6", "-r", "30", "-vf",
                   "scale=1080:1920:force_original_aspect_ratio=decrease:flags=lanczos,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1",
                   "-c:v", "libx264", *VIDEO_QUALITY, "-tune", "stillimage", "-pix_fmt", "yuv420p", output)
            path = output
        elif asset["kind"] == "video":
            output.symlink_to(path.resolve())
            path = output
        if path.suffix == ".mp4":
            ffmpeg("-i", path, "-map", "0:v:0", "-frames:v", "1", "-vf",
                   "scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:flags=lanczos",
                   path.with_suffix(".cover.png"))
        paths.append(path)
    return paths


def publish(client, post, paths, *, reel_music=None):
    caption = post["caption"]
    track = json.loads(post["track"]["payload"]) if post["track"] else None
    if post["format"] == "carousel":
        return client.album_upload_with_music(paths, caption, track) if track else client.album_upload(paths, caption)
    path = paths[0]
    thumb = path.with_suffix(".cover.png")
    if post["format"] == "reel":
        if track:
            if reel_music is None:
                raise ValueError("Prepare the Reel soundtrack before uploading.")
            video, metadata = reel_music
            return client.clip_upload(video, caption, thumbnail=thumb, extra_data=metadata)
        return client.clip_upload(path, caption, thumbnail=thumb)
    if path.suffix == ".mp4":
        return client.video_upload(path, caption, thumbnail=thumb)
    return client.photo_upload_with_music(path, caption, track) if track else client.photo_upload(path, caption)
