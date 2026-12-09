import io
import json
import random
import time
from pathlib import Path
from uuid import uuid4

from instagrapi import Client, config
from instagrapi.exceptions import PhotoNotUpload
from instagrapi.image_util import calc_crop, calc_resize
from PIL import Image


def upload_jpeg(path, cover):
    bounds = (1080, 1920 if cover else 1440)
    with Image.open(path) as image:
        crop = calc_crop((9 / 16 if cover else 3 / 4, 1.91), image.size)
        if crop:
            image = image.crop(crop)
        size = calc_resize(bounds, image.size, min_size=(320, 167))
        if size:
            image = image.resize(size, Image.Resampling.LANCZOS)
        # A JPEG that already fits can retain its original compressed pixels.
        # Only forward plain JFIF files; camera metadata can contain GPS or a thumbnail.
        if (image.format == "JPEG" and image.mode == "RGB"
                and all(marker == "APP0" and data.startswith(b"JFIF\0") and len(data) == 14
                        for marker, data in image.applist)):
            return path.read_bytes(), image.size, False
        output = io.BytesIO()
        image.convert("RGB").save(output, "JPEG", quality=100, subsampling=0,
                                  icc_profile=image.info.get("icc_profile"))
        return output.getvalue(), image.size, True


class UploadClient(Client):
    """Use the existing instagrapi publishing flows with our prepared JPEG payload."""

    def photo_rupload(self, path, upload_id="", to_album=False, for_story=False, resize_mode="fill"):
        if resize_mode != "fill":
            return super().photo_rupload(path, upload_id, to_album, for_story, resize_mode)
        path = Path(path)
        data, (width, height), encoded = upload_jpeg(path, for_story or path.name.endswith(".cover.png"))
        upload_id = upload_id or str(time.time_ns() // 1_000_000)
        name = f"{upload_id}_0_{random.randint(1000000000, 9999999999)}"
        params = {
            "retry_context": '{"num_step_auto_retry":0,"num_reupload":0,"num_step_manual_retry":0}',
            "media_type": "1", "xsharing_user_ids": "[]", "upload_id": upload_id,
        }
        if encoded:
            params["image_compression"] = json.dumps({"lib_name": "libjpeg", "quality": "100"})
        if to_album:
            params["is_sidecar"] = "1"
        length = str(len(data))
        headers = self.private_headers({
            "X-Instagram-Rupload-Params": json.dumps(params),
            "X_FB_PHOTO_WATERFALL_ID": str(uuid4()), "X-Entity-Type": "image/jpeg",
            "Offset": "0", "X-Entity-Name": name, "X-Entity-Length": length,
            "Content-Type": "application/octet-stream", "Content-Length": length,
        })
        response = self.private.post(f"https://{config.API_DOMAIN}/rupload_igphoto/{name}",
                                     data=data, headers=headers)
        self.request_log(response)
        if response.status_code != 200:
            raise PhotoNotUpload(response.text, response=response, **(self.last_json or {}))
        return upload_id, width, height

    def video_rupload(self, path, thumbnail=None, to_album=False, to_story=False, to_direct=False):
        if to_album and thumbnail is None:
            thumbnail = path.with_suffix(".cover.png")
        return super().video_rupload(path, thumbnail, to_album, to_story, to_direct)
