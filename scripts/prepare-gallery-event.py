#!/usr/bin/env python3
"""Turn a new private event folder into gallery candidates and WebP/MP4 assets."""
import argparse
import csv
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageOps

PHOTOS = {".jpg", ".jpeg", ".png", ".webp"}
VIDEOS = {".mp4", ".mov", ".m4v"}


def file_sha(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def webp(source, target, maximum, quality):
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image)
        mode = "RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB"
        image = image.convert(mode)
        image.thumbnail((maximum, maximum), Image.Resampling.LANCZOS)
        image.save(target, "WEBP", quality=quality, method=5)


def ffprobe(path):
    return json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries",
        "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", str(path)
    ]))


def video(source, target, poster):
    info = ffprobe(source)
    picture = next(item for item in info["streams"] if item["codec_type"] == "video")
    audio = next((item for item in info["streams"] if item["codec_type"] == "audio"), None)
    if picture["codec_name"] == "h264":
        encoding = ["-c:v", "copy"]
    else:
        encoding = ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p"]
    if audio and audio["codec_name"] != "aac":
        encoding += ["-c:a", "aac", "-b:a", "192k"]
    else:
        encoding += ["-c:a", "copy"]
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", str(source),
                    "-map", "0:v:0", "-map", "0:a:0?", *encoding,
                    "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart", str(target)], check=True)
    duration = float(info["format"]["duration"])
    actual = float(ffprobe(target)["format"]["duration"])
    if abs(duration - actual) > 0.15:
        raise ValueError(f"{source.name}: unexpected change in clip duration.")
    frame = target.with_suffix(".png")
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-ss", str(min(1, duration / 4)),
                    "-i", str(target), "-frames:v", "1", str(frame)], check=True)
    webp(frame, poster, 480, 80)
    frame.unlink()
    return round(duration)


def prepare(source, output, manifest, inventory, month):
    repo = Path(__file__).resolve().parents[1]
    if output.exists() or output in (source, repo) or source in output.parents or repo in output.parents:
        raise ValueError("Choose a new private output folder outside the source folder.")
    catalog = json.loads(manifest.read_text())
    items = catalog["items"]
    with inventory.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        existing = list(reader)
        fields = list(reader.fieldnames or [])
    if not {"id", "kind", "path", "sha256"} <= set(fields):
        raise ValueError("Private inventory is missing required fields.")
    inventory_ids = [row["id"] for row in existing]
    catalog_ids = [item["id"] for item in items]
    if (not all(re.fullmatch(r"[0-9]{4}", value) for value in inventory_ids + catalog_ids)
            or len(set(inventory_ids)) != len(inventory_ids)
            or len(set(catalog_ids)) != len(catalog_ids)):
        raise ValueError("Invalid or repeated archive ID.")
    by_hash = {row["sha256"]: row["id"] for row in reversed(existing)
               if row["kind"] in {"video", "image"} and row["sha256"]}
    inputs = sorted(path for path in source.rglob("*")
                    if path.is_file() and not path.is_symlink() and path.suffix.lower() in PHOTOS | VIDEOS)
    next_id = max((int(value) for value in inventory_ids + catalog_ids), default=0) + 1
    if not inputs or next_id + len(inputs) - 1 > 9999:
        raise ValueError("No compatible files, or not enough free four-digit archive IDs.")
    new_rows = []
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp) / "event"
        for folder in ("media", "posters"):
            (stage / folder).mkdir(parents=True, exist_ok=True)
        for offset, path in enumerate(inputs):
            id = f"{next_id + offset:04}"
            sha = file_sha(path)
            is_video = path.suffix.lower() in VIDEOS
            kind = "video" if is_video else "image"
            duration = None
            poster = stage / "posters" / f"{id}.webp"
            if is_video:
                duration = video(path, stage / "media" / f"{id}.mp4", poster)
            else:
                webp(path, stage / "media" / f"{id}.webp", 1600, 86)
                webp(path, poster, 480, 80)
            duplicate = by_hash.setdefault(sha, id)
            items.append(dict(id=id, type=kind, source="event", year=int(month[:4]), month=month,
                              duration=duration, approved=False, duplicateOf=None if duplicate == id else duplicate))
            new_rows.append(dict(id=id, kind=kind, path=str(path.relative_to(source)), sha256=sha))
        catalog["count"] = len(items)
        (stage / "manifest.json").write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")
        with (stage / "event-inventory-private.csv").open("w", newline="", encoding="utf-8-sig") as file:
            writer = csv.DictWriter(file, fieldnames=fields)
            writer.writeheader()
            writer.writerows(existing)
            writer.writerows(new_rows)
        (stage / "decisions.json").write_text(json.dumps({"version":1,"decisions":{}}, indent=2)+"\n")
        stage.rename(output)
    print(f"Prepared {len(new_rows)} candidates. Keep the output private until review.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "output", "manifest", "inventory"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--month", required=True, help="Event month YYYYMM")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9]{4}(0[1-9]|1[0-2])", args.month):
        parser.error("--month must be YYYYMM.")
    prepare(args.source.resolve(), args.output.resolve(), args.manifest, args.inventory, args.month)


if __name__ == "__main__":
    main()
