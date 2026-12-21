#!/usr/bin/env python3
"""Stage explicitly approved photos for a gallery review branch."""
import argparse
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path

from PIL import Image

MARKER = "# Individually approved archive photos"


def approved_ids(decisions):
    if not isinstance(decisions, dict) or decisions.get("version") != 1:
        raise ValueError("Expected the gallery approvals JSON, version 1.")
    records = decisions.get("decisions")
    if not isinstance(records, dict):
        raise ValueError("Expected decisions keyed by archive ID.")
    return {key for key, decision in records.items()
            if isinstance(decision, dict) and decision.get("status") == "approved"}


def load_catalog(repo, registry=None):
    public = json.loads((repo / "gallery/data/manifest.json").read_text())
    items = {}
    if registry is not None:
        private = json.loads(registry.read_text())
        items = {item["id"]: item for item in private["items"]}
    for item in public["items"]:
        items[item["id"]] = {**items.get(item["id"], {}), **item}
    return public, items


def public_manifest(manifest, items):
    fields = {"id", "type", "source", "year", "month", "duration", "approved",
              "hosted", "posterPath", "mediaPath", "cloudinary", "youtubeId", "socialUrl", "alt"}
    published = [{key: value for key, value in item.items() if key in fields}
                 for item in items if item.get("approved") is True]
    return {**manifest, "items": published, "count": len(published)}


def stage(repo, decisions, photos, posters, output, registry=None):
    ids = approved_ids(decisions)
    if not all(re.fullmatch(r"[0-9]{4}", value) for value in ids):
        raise ValueError("An approved record has an invalid archive ID.")

    output = output.resolve()
    repo = repo.resolve()
    if output.exists() or output == repo or repo in output.parents:
        raise ValueError("Choose a new staging directory outside the repository.")

    manifest, items = load_catalog(repo, registry)
    if not ids <= items.keys():
        raise ValueError("An approval refers to an ID missing from the catalog.")
    non_photo_ids = sorted(value for value in ids if items[value]["type"] != "image")
    if non_photo_ids:
        raise ValueError(f"Photo staging does not publish video IDs: {', '.join(non_photo_ids)}.")
    photo_ids = sorted(ids)
    public_ids = {item["id"] for item in manifest["items"] if item.get("approved") is True}
    published_ids = public_ids | ids
    chosen_hashes = {}
    for value in sorted(published_ids):
        item = items[value]
        if item.get("type") != "image":
            continue
        duplicate = item.get("duplicateOf")
        if duplicate and duplicate != value and duplicate in published_ids:
            raise ValueError(f"Photo IDs {value} and {duplicate} are exact duplicate candidates; choose one.")
        original_hash = item.get("sha256") or item.get("originalSha256")
        if original_hash:
            previous = chosen_hashes.setdefault(original_hash, value)
            if previous != value:
                raise ValueError(f"Photo IDs {value} and {previous} share an original SHA-256; choose one.")
    for value in photo_ids:
        item = items[value]
        item.update(approved=True, hosted=False,
                    posterPath=f"gallery/posters/{value}.webp",
                    mediaPath=f"gallery/media/{value}.webp")

    base_rules = (repo / ".assetsignore").read_text().split(MARKER, 1)[0].rstrip()
    rules = [base_rules, "", MARKER, "!gallery/media/", "gallery/media/*",
             "!gallery/posters/", "gallery/posters/*"]
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        staging = Path(temp) / "staging"
        catalog = staging / "gallery/data/manifest.json"
        catalog.parent.mkdir(parents=True)
        published = [item for value, item in items.items() if value in published_ids]
        for item in published:
            value = item["id"]
            expected = (("posterPath", f"gallery/posters/{value}.webp", posters),
                        ("mediaPath", f"gallery/media/{value}.webp", photos))
            for key, path, source in expected:
                if item.get(key) != path or item.get("hosted") is True:
                    continue
                rules.append("!" + path)
                if value not in photo_ids:
                    continue
                src = source / f"{value}.webp"
                with Image.open(src) as image:
                    if image.format != "WEBP":
                        raise ValueError(f"{value} is missing the expected WebP derivative.")
                    image.verify()
                expected_hash = item.get("posterSha256" if key == "posterPath" else "webSha256")
                if expected_hash:
                    with src.open("rb") as stream:
                        if hashlib.file_digest(stream, "sha256").hexdigest() != expected_hash:
                            raise ValueError(f"{value} does not match the reviewed WebP derivative.")
                dst = staging / path
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)

        catalog.write_text(json.dumps(public_manifest(manifest, published), ensure_ascii=False, indent=2) + "\n")
        (staging / ".assetsignore").write_text("\n".join(rules) + "\n")
        staging.rename(output)
    print(f"Prepared {len(photo_ids)} approved photographs and {len(photo_ids)} matching WebP previews.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--decisions", type=Path, required=True)
    parser.add_argument("--photos", type=Path, required=True)
    parser.add_argument("--posters", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--registry", type=Path, help="Private full catalog with stable candidate IDs")
    args = parser.parse_args()
    stage(Path(__file__).resolve().parents[1], json.loads(args.decisions.read_text()),
          args.photos, args.posters, args.output, args.registry)


if __name__ == "__main__":
    main()
