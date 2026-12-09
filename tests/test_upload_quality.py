"""Run inside the backend image. All Instagram requests are intercepted."""
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from PIL import Image, JpegImagePlugin

from poster import media
from poster.upload_client import UploadClient


class UploadQuality(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.client = UploadClient()

    def photo_request(self, path, **options):
        with patch.object(self.client.private, "post") as send, patch.object(self.client, "request_log"):
            send.return_value.status_code = 200
            _, width, height = self.client.photo_rupload(path, upload_id="42", **options)
        request = send.call_args.kwargs
        params = json.loads(request["headers"]["X-Instagram-Rupload-Params"])
        self.assertEqual(request["headers"]["X-Entity-Type"], "image/jpeg")
        self.assertEqual(int(request["headers"]["Content-Length"]), len(request["data"]))
        self.assertEqual(Image.open(io.BytesIO(request["data"])).size, (width, height))
        return request["data"], params

    def test_compatible_jpeg_is_unchanged_on_wire(self):
        path = self.root / "original.jpg"
        Image.effect_noise((720, 960), 64).convert("RGB").save(path, quality=94)
        data, _ = self.photo_request(path)
        self.assertEqual(data, path.read_bytes())

    def test_portrait_album_keeps_framing_and_maximum_jpeg_quality(self):
        path = self.root / "input.png"
        Image.new("RGBA", (1800, 2400), (255, 0, 0, 0)).save(path)
        with patch.object(media, "MEDIA", self.root), patch.object(media, "store", side_effect=lambda op, **kw: kw):
            with path.open("rb") as file:
                asset = media.import_file(SimpleNamespace(filename="input.png", file=file), "1")
            post = {"format": "carousel", "items": [{"asset": asset}]}
            [master] = media.publish_files(post, self.root)
            data, params = self.photo_request(master, to_album=True)
        with Image.open(io.BytesIO(data)) as image:
            self.assertEqual(image.size, (1080, 1440))
            self.assertEqual(image.getpixel((0, 0)), (255, 255, 255))
            self.assertEqual(JpegImagePlugin.get_sampling(image), 0)
            self.assertTrue(all(max(table) == 1 for table in image.quantization.values()))
        self.assertEqual(params["is_sidecar"], "1")

    def test_video_streams_and_published_cover(self):
        source = self.root / "input.mov"
        folder = self.root / "asset"
        folder.mkdir()
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30",
                        "-f", "lavfi", "-i", "sine=sample_rate=48000", "-t", "0.5", "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-c:a", "aac", str(source)], check=True)
        target = folder / "media.mp4"
        media.prepare_video(source, target)
        def stream_hashes(path):
            return subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:v",
                                            "-map", "0:a", "-c", "copy", "-f", "streamhash", "-"])
        self.assertEqual(stream_hashes(source), stream_hashes(target))
        post = {"format": "reel", "items": [{"asset": {"id": "asset", "kind": "video"}}]}
        with patch.object(media, "MEDIA", self.root):
            [video] = media.publish_files(post, self.root)
        cover = video.with_suffix(".cover.png")
        data, _ = self.photo_request(cover, for_story=True)
        self.assertEqual(Image.open(io.BytesIO(data)).size, (720, 1280))
        with patch("instagrapi.Client.video_rupload") as upload:
            self.client.video_rupload(video, to_album=True)
            self.assertEqual(upload.call_args.args[1], cover)

    def test_incompatible_streams_convert(self):
        source = self.root / "in.mov"
        target = self.root / "out.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=size=800x600:rate=50",
                        "-f", "lavfi", "-i", "sine=sample_rate=48000", "-t", "0.2",
                        "-c:v", "mpeg4", "-c:a", "pcm_s16le", str(source)], check=True)
        media.prepare_video(source, target)
        streams = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams",
                                                      "-of", "json", str(target)]))["streams"]
        self.assertEqual([s["codec_name"] for s in streams], ["h264", "aac"])
        self.assertEqual((streams[0]["width"], streams[0]["height"], streams[0]["avg_frame_rate"]),
                         (800, 600, "50/1"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
