#!/usr/bin/env python3
"""Stage approved WebPs and optionally upload approved, prepared MP4s to Cloudinary."""
import argparse
import hashlib
import json
import os
import re
import tempfile
import time
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

from PIL import Image

repo = Path(__file__).resolve().parents[1]
photos = run_path(str(repo / "scripts/stage-gallery-photos.py"))
event = run_path(str(repo / "scripts/prepare-gallery-event.py"))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request_json(url, headers=None, body=None):
    with build_opener(NoRedirect()).open(Request(url, data=body, headers=headers or {}), timeout=120) as response:
        return json.load(response)


def quota_admin():
    url = os.environ.get("GALLERY_QUOTA_ADMIN_URL", "")
    token = os.environ.get("GALLERY_ADMIN_TOKEN", "")
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or
            parsed.path != "/admin" or parsed.query or parsed.fragment or len(token) < 32):
        raise ValueError("Configure the private quota admin endpoint before uploading.")
    quota = request_json(url, {"Authorization": "Bearer " + token})
    if quota.get("uploadsAllowed") is not True:
        raise ValueError("New video uploads are paused.")


def upload(id, path, byte_hash):
    cloud = os.environ.get("CLOUDINARY_CLOUD_NAME", "")
    key = os.environ.get("CLOUDINARY_API_KEY", "")
    secret = os.environ.get("CLOUDINARY_API_SECRET", "")
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", cloud) or not key or not secret:
        raise ValueError("Configure Cloudinary credentials in the private environment.")
    fields = {
        "backup": "false", "context": "sha256=" + byte_hash, "overwrite": "false",
        "public_id": "dj-arwenn/media/" + id, "timestamp": str(int(time.time())), "type": "authenticated"
    }
    signed = "&".join(f"{key}={value}" for key, value in sorted(fields.items()))
    fields.update(api_key=key, signature=hashlib.sha256((signed + secret).encode()).hexdigest())
    boundary = uuid4().hex
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
             for key, value in fields.items()]
    parts.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="video.mp4"\r\n'
                  'Content-Type: video/mp4\r\n\r\n'.encode(), path.read_bytes(), f"\r\n--{boundary}--\r\n".encode()])
    result = request_json(f"https://api.cloudinary.com/v1_1/{cloud}/video/upload",
                          {"Content-Type": "multipart/form-data; boundary=" + boundary}, b"".join(parts))
    if (result.get("public_id") != fields["public_id"] or result.get("type") != "authenticated" or
            result.get("format") != "mp4" or type(result.get("version")) is not int):
        raise ValueError("Cloudinary did not confirm the expected restricted original MP4.")
    if result.get("existing") and result.get("context", {}).get("custom", {}).get("sha256") != byte_hash:
        raise ValueError("An existing Cloudinary asset requires private hash verification before reuse.")
    return {"cloud": cloud, "version": result["version"], "delivery": "authenticated"}


def stage(args):
    output = args.output.resolve()
    if output.exists() or output == repo or repo in output.parents:
        raise ValueError("Choose a new private output folder outside the repository.")
    _, items = photos["load_catalog"](repo, args.registry)
    decisions = json.loads(args.decisions.read_text())
    ids = photos["approved_ids"](decisions)
    if not ids <= items.keys():
        raise ValueError("An approval refers to an unknown archive ID.")
    unique_ids = {id for id in ids if not items[id].get("duplicateOf")}
    decisions["decisions"] = {id: decisions["decisions"][id] for id in sorted(unique_ids)}
    videos = [id for id in sorted(unique_ids) if items[id]["type"] == "video"
              and not (items[id].get("approved") is True and items[id].get("cloudinary"))]
    for id in videos:
        path = args.media / (id + ".mp4")
        if not path.is_file() or path.stat().st_size > 100_000_000:
            raise ValueError(f"{id}: MP4 missing or exceeds the Free upload limit.")
        expected = items[id].get("webSha256")
        if expected and event["file_sha"](path) != expected:
            raise ValueError(f"{id}: video does not match the reviewed derivative.")
        with Image.open(args.posters / (id + ".webp")) as poster:
            if poster.format != "WEBP":
                raise ValueError(f"{id}: expected a local WebP poster.")
            poster.verify()
        expected_poster = items[id].get("posterSha256")
        if expected_poster and event["file_sha"](args.posters / (id + ".webp")) != expected_poster:
            raise ValueError(f"{id}: poster does not match the reviewed derivative.")
        streams = event["ffprobe"](path)["streams"]
        video = next((s for s in streams if s["codec_type"] == "video"), None)
        if not video or video["codec_name"] != "h264" or any(
                s["codec_type"] == "audio" and s["codec_name"] != "aac" for s in streams):
            raise ValueError(f"{id}: expected a prepared H.264/AAC MP4.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage_dir = Path(temp) / "prepared"
        photos["stage"](repo, decisions, args.media, args.posters, stage_dir, args.registry)
        if args.upload_videos:
            import shutil
            catalog = stage_dir / "gallery/data/manifest.json"
            merged = json.loads(catalog.read_text())
            by_id = {item["id"]: item for item in merged["items"]}
            for id in videos:
                path = args.media / (id + ".mp4")
                byte_hash = event["file_sha"](path)
                quota_admin()
                source = upload(id, path, byte_hash)
                thumb = f"gallery/posters/{id}.webp"
                (stage_dir / thumb).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(args.posters / (id + ".webp"), stage_dir / thumb)
                by_id[id] = {**items[id], "approved": True, "cloudinary": source, "posterPath": thumb}
                with (stage_dir / ".assetsignore").open("a") as rules:
                    rules.write("!" + thumb + "\n")
            catalog.write_text(json.dumps(photos["public_manifest"](merged, by_id.values()), ensure_ascii=False, indent=2) + "\n")
        stage_dir.rename(output)
    print(f"Video candidates ready: {len(videos)}. Uploaded: {len(videos) if args.upload_videos else 0}.")
    print(f"Exact duplicates retained in the private catalog: {len(ids - unique_ids)}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("decisions", "media", "posters", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--registry", type=Path, help="Private full catalog with stable candidate IDs")
    parser.add_argument("--upload-videos", action="store_true")
    args = parser.parse_args()
    try:
        stage(args)
    except (OSError, ValueError, KeyError) as error:
        # Remote exceptions can contain signed headers or account details.
        parser.exit(1, "Staging failed (" + type(error).__name__ + "); check private input and quota settings.\n")


if __name__ == "__main__":
    main()
