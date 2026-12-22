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


def stage_release(read_gallery, photos, output):
    if len(photos) != 64 or len(set(photos)) != 64:
        raise ValueError("Expected 64 distinct WebP assets.")
    manifest = json.loads(read_gallery("gallery/data/manifest.json"))
    items = manifest["items"]
    if len(items) != 14 or len({item["id"] for item in items}) != 14 or any(
        item["type"] != "image" or item["approved"] is not True
        or item["posterPath"] != f"gallery/posters/{item['id']}.webp"
        or item["mediaPath"] != f"gallery/media/{item['id']}.webp"
        or item["mediaPath"] not in photos or item["posterPath"] not in photos
        for item in items
    ):
        raise ValueError("Expected only the 14 explicitly approved manifest photos.")
    if output.exists():
        raise ValueError("Use a new empty release path.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp) / "release"
        for name in SITE:
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        for name in (*GALLERY, *photos):
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(read_gallery(name))
        gallery_page = stage / "galerija.html"
        gallery_page.write_text(gallery_page.read_text().replace('<meta name="robots" content="noindex">\n', ""))
        for name in ("_worker.js", "googlefdb7c6d26ac3df0f.html"):
            shutil.copyfile(ROOT / "pages-alias" / name, stage / name)
        stage.rename(output)


def build(bundle, output, expected_hash):
    with bundle.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected_hash:
            raise ValueError("Gallery bundle differs from the approved release.")
    with ZipFile(bundle) as archive:
        names = archive.namelist()
        if len(set(names)) != len(names):
            raise ValueError("The ZIP contains duplicate paths.")
        stage_release(archive.read, [name for name in names if PHOTO.fullmatch(name)], output)


def build_from_git(output):
    checksums = {}
    for line in (ROOT / "gallery/data/approved-photos.sha256").read_text().splitlines():
        digest, name = line.split("  ", 1)
        if not re.fullmatch(r"[a-f0-9]{64}", digest) or not PHOTO.fullmatch(name) or name in checksums:
            raise ValueError(f"Invalid WebP checksum entry: {name}")
        checksums[name] = digest

    def read(name):
        data = (ROOT / name).read_bytes()
        if name in checksums and hashlib.sha256(data).hexdigest() != checksums[name]:
            raise ValueError(f"WebP differs from the approved release: {name}")
        return data

    stage_release(read, list(checksums), output)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("bundle", type=Path, nargs="?")
    cli.add_argument("output", type=Path)
    cli.add_argument("--sha256", help="SHA-256 of the approved gallery ZIP")
    cli.add_argument("--from-git", action="store_true", help="Build from the verified WebPs in Git")
    opts = cli.parse_args()
    try:
        if opts.from_git and opts.bundle is None and opts.sha256 is None:
            build_from_git(opts.output.resolve())
        elif not opts.from_git and opts.bundle is not None and opts.sha256 is not None:
            build(opts.bundle, opts.output.resolve(), opts.sha256.lower())
        else:
            cli.error("Use --from-git or supply both a gallery ZIP and --sha256.")
    except (OSError, KeyError, ValueError) as error:
        cli.exit(1, f"{error}\n")
    print(opts.output.resolve())
