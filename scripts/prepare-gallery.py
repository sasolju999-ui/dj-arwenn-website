#!/usr/bin/env python3
"""Verify the Instagram export and prepare private WebP review assets."""
import argparse
import csv
import hashlib
import json
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path

from PIL import Image, ImageOps


def write_webp(source, destination, bounds, quality):
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image)
        mode = "RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB"
        image = image.convert(mode)
        image.thumbnail(bounds, Image.Resampling.LANCZOS)
        image.save(destination, "WEBP", quality=quality, method=5)


def audit_originals(rows, originals, expected):
    by_archive = {}
    for row in rows:
        by_archive.setdefault(row["archive"], {})[row["path"]] = row
    if set(by_archive) != set(expected):
        raise ValueError("The inventory and summary list different ZIPs.")
    for name, entries in by_archive.items():
        path = originals / Path(name).name
        with path.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != expected[name]:
                raise ValueError(f"{name}: archive SHA-256 mismatch.")
        with zipfile.ZipFile(path) as archive:
            members = [member for member in archive.infolist() if not member.is_dir()]
            if len(members) != len(entries) or {member.filename for member in members} != set(entries):
                raise ValueError(f"{name}: ZIP entries do not match the inventory.")
            for member in members:
                row = entries[member.filename]
                if member.file_size != int(row["bytes"]) or f"{member.CRC:08x}" != row["crc32"].lower():
                    raise ValueError(f"{name} #{row['id']}: size or CRC metadata mismatch.")
                # Reading every member to EOF also verifies its ZIP CRC.
                with archive.open(member) as source:
                    if hashlib.file_digest(source, "sha256").hexdigest() != row["sha256"].lower():
                        raise ValueError(f"{name} #{row['id']}: member SHA-256 mismatch.")
        print(f"{name}: SHA-256 and CRC verified for {len(entries)} entries.")


def prepare_review_images(rows, review, originals, output):
    posters = output / "posters"
    photos = output / "media"
    posters.mkdir(parents=True, exist_ok=True)
    photos.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(review) as review_zip:
        for row in rows:
            if originals and row["kind"] == "image":
                continue
            name = row["id"] + ".webp"
            with review_zip.open(row["thumbnail"]) as source:
                write_webp(source, posters / name, (480, 480), 80)
    if originals:
        image_archives = sorted({row["archive"] for row in rows if row["kind"] == "image"})
        for name in image_archives:
            with zipfile.ZipFile(originals / Path(name).name) as archive:
                for row in rows:
                    if row["kind"] == "image" and row["archive"] == name:
                        with archive.open(row["path"]) as source:
                            write_webp(source, photos / (row["id"] + ".webp"), (1600, 1600), 86)
                        with archive.open(row["path"]) as source:
                            write_webp(source, posters / (row["id"] + ".webp"), (480, 480), 80)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path, required=True, help="Private DJ_ARWENN_PREGLED_ZA_ARIO.zip")
    parser.add_argument("--originals", type=Path, help="Directory holding the two original ZIPs, for full verification and photo conversion")
    parser.add_argument("--output", type=Path, required=True, help="Private output directory outside this repository")
    args = parser.parse_args()
    output = args.output.resolve()
    repo = Path(__file__).resolve().parents[1]
    if output == repo or repo in output.parents:
        parser.error("--output must be outside the website repository.")
    with zipfile.ZipFile(args.review) as review:
        bad_member = review.testzip()
        if bad_member:
            raise ValueError("The review ZIP failed CRC verification.")
        rows = list(csv.DictReader(review.read("01_VSI_MEDIJI.csv").decode("utf-8-sig").splitlines()))
        summary = json.loads(review.read("00_POVZETEK.json"))
    media = [row for row in rows if row["kind"] in {"video", "image"}]
    expected_counts = {"video": 360, "image": 73}
    ids = {row["id"] for row in media}
    if (Counter(row["kind"] for row in media) != expected_counts or len(ids) != len(media)
            or not all(re.fullmatch(r"[0-9]{4}", value) for value in ids)):
        raise ValueError("Unexpected media count or invalid archive ID.")

    if args.originals:
        audit_originals(rows, args.originals, summary["zip_sha256"])
    else:
        print("Original ZIPs unavailable. Only the private review ZIP was verified.", file=sys.stderr)
    prepare_review_images(media, args.review, args.originals, output)
    print(f"{len(media)} WebP previews and {expected_counts['image'] if args.originals else 0} full-size WebP photos.")


if __name__ == "__main__":
    main()
