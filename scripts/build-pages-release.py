#!/usr/bin/env python3
"""Stage a complete DJ Arwenn Pages release from an approved gallery bundle."""
import argparse
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SITE = (
    "index.html", "styles.css", "premium.css", "app.js", "availability.js",
    "gallery.js", "zasebnost.html", "sitemap.xml", "robots.txt", "_headers",
    "assets/favicon.svg", "assets/dj-arwenn-portret.webp",
    "assets/dj-arwenn-logo-transparent.png", "assets/dj-arwenn-story-approved.png",
)
GALLERY = (
    "galerija.html", "gallery/approved-photos.js", "gallery/gallery.css",
    "gallery/gallery.js", "gallery/data/manifest.json",
)
PHOTO = re.compile(r"(?:assets/gallery/[0-9]{2}(?:-thumb)?|gallery/(?:media|posters)/[0-9]{4})\.webp\Z")


def build(bundle, output, expected_hash):
    with bundle.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected_hash:
            raise ValueError("Gallery bundle differs from the approved release.")
    if output.exists():
        raise ValueError("Use a new empty release path.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(bundle) as archive, tempfile.TemporaryDirectory(dir=output.parent) as temp:
        names = archive.namelist()
        photos = [name for name in names if PHOTO.fullmatch(name)]
        if len(photos) != 64 or len(set(names)) != len(names):
            raise ValueError("Expected 64 distinct WebP assets.")
        manifest = json.loads(archive.read("gallery/data/manifest.json"))
        items = manifest["items"]
        if len(items) != 14 or any(
            item["type"] != "image" or item["approved"] is not True
            or item["posterPath"] != f"gallery/posters/{item['id']}.webp"
            or item["mediaPath"] != f"gallery/media/{item['id']}.webp"
            or item["mediaPath"] not in photos or item["posterPath"] not in photos
            for item in items
        ):
            raise ValueError("Expected only the 14 explicitly approved manifest photos.")
        stage = Path(temp) / "release"
        for name in SITE:
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        for name in (*GALLERY, *photos):
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(name))
        gallery_page = stage / "galerija.html"
        gallery_page.write_text(gallery_page.read_text().replace('<meta name="robots" content="noindex">\n', ""))
        for name in ("_worker.js", "googlefdb7c6d26ac3df0f.html"):
            shutil.copyfile(ROOT / "pages-alias" / name, stage / name)
        stage.rename(output)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("bundle", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--sha256", required=True, help="SHA-256 of the approved gallery ZIP")
    opts = cli.parse_args()
    try:
        build(opts.bundle, opts.output.resolve(), opts.sha256.lower())
    except (OSError, KeyError, ValueError) as error:
        cli.exit(1, f"{error}\n")
    print(opts.output.resolve())
