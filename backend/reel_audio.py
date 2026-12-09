import json
import math
import subprocess
from pathlib import Path

from requests import RequestException

from .media import ffmpeg


class ReelAudioError(Exception):
    pass


def download_track(client, track, folder):
    fields = ("progressive_download_url", "uri", "fast_start_progressive_download_url")
    for attempt in range(2):
        urls = dict.fromkeys(track.get(field) for field in fields)
        for url in filter(None, urls):
            try:
                return client.track_download_by_url(url, "music", folder), track
            except RequestException:
                continue
        if attempt == 0:
            # Signed CDN links in saved tracks can expire while a post is queued.
            if track.get("music_canonical_id"):
                track = client.track_info_by_canonical_id(track["music_canonical_id"]).model_dump(mode="json")
            else:
                matches = client.search_music(f"{track['title']} {track.get('display_artist') or ''}".strip())
                match = next((item for item in matches if str(item.id) == str(track["id"])), None)
                if not match:
                    break
                track = match.model_dump(mode="json")
    raise ReelAudioError("The selected Instagram track is unavailable. Choose another track or retry later.")


def streams(path):
    probe = subprocess.run([
        "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe",
        "-show_entries", "stream=codec_type,duration:format=duration", "-of", "json", str(path),
    ], capture_output=True, check=True, timeout=30)
    return json.loads(probe.stdout)


def duration_ms(probe, kind):
    stream = next((s for s in probe["streams"] if s["codec_type"] == kind), {})
    if stream:
        value = stream.get("duration") or probe["format"].get("duration")
        if value and value != "N/A" and math.isfinite(float(value)):
            duration = round(float(value) * 1000)
            if duration > 0:
                return duration
    raise ReelAudioError(f"The Reel has no usable {kind} stream. Check the source media and selected track.")


def prepare_reel_music(client, post, video, folder):
    if post["format"] != "reel" or not post["track"]:
        return None
    track = json.loads(post["track"]["payload"])
    audio, track = download_track(client, track, Path(folder))
    output = Path(folder) / "reel-with-music.mp4"
    try:
        source = streams(video)
        video_ms = duration_ms(source, "video")
        song_ms = duration_ms(streams(audio), "audio")
        overlap = min(video_ms, song_ms)
        highlights = track.get("highlight_start_times_in_ms") or [0]
        start = max(0, min(int(highlights[0]), song_ms - overlap))
        original = any(s["codec_type"] == "audio" for s in source["streams"])
        mix = (f"[1:a:0]atrim=start={start / 1000}:duration={overlap / 1000},"
               "asetpts=PTS-STARTPTS")
        if original:
            mix += ("[song];[0:a:0][song]amix=inputs=2:duration=longest:normalize=0,"
                    "alimiter=limit=0.98:latency=1")
        ffmpeg("-i", video, "-i", audio, "-filter_complex", mix + "[sound]",
               "-map", "0:v:0", "-map", "[sound]", "-c:v", "copy", "-c:a", "aac",
               "-ar", "48000", "-ac", "2", "-b:a", "320k", "-t", str(video_ms / 1000),
               "-disposition:a:0", "default", "-movflags", "+faststart", output)
    except subprocess.SubprocessError as exc:
        raise ReelAudioError("Could not render the Reel soundtrack. Check the source media and selected track.") from exc
    metadata = client.clip_music_extra_data(track, audio_asset_start_time=start,
                                            overlap_duration=overlap, original_volume=float(original))
    return output, metadata
