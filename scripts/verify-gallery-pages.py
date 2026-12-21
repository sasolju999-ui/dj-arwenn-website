#!/usr/bin/env python3
"""Verify the Pages photo preview against the approved deployment ZIP."""

import argparse
import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen
from zipfile import ZipFile


def fingerprint(data):
    return hashlib.sha256(data).digest()


def verify(archive, origin):
    with ZipFile(archive) as bundle:
        names = bundle.namelist()
        if len(set(names)) != len(names):
            raise ValueError("The ZIP contains duplicate paths.")
        manifest_path = "gallery/data/manifest.json"
        files = {
            "galerija.html": "text/html",
            "gallery/gallery.css": "text/css",
            "gallery/gallery.js": "text/javascript",
            "gallery/approved-photos.js": "text/javascript",
            manifest_path: "application/json",
        }
        manifest = json.loads(bundle.read(manifest_path))
        media = [f for f in names if f.startswith(("assets/gallery/", "gallery/media/", "gallery/posters/"))]
        if len(media) != 64 or any(not f.endswith(".webp") for f in media):
            raise ValueError("Expected 32 photos with 64 WebP files.")
        items = manifest["items"]
        if len(items) != 14 or any(
            item["type"] != "image" or item["approved"] is not True
            or item["mediaPath"] not in media or item["posterPath"] not in media
            for item in items
        ):
            raise ValueError("Expected 14 approved photos in the deployment manifest.")
        files.update(dict.fromkeys(media, "image/webp"))
        expected = {path: fingerprint(bundle.read(path)) for path in files}

    def check(entry):
        path, mime = entry
        try:
            with urlopen(f"{origin}/{path}", timeout=20) as response:
                if response.status != 200 or urlsplit(response.url).netloc != urlsplit(origin).netloc:
                    raise ValueError("expected HTTP 200 on the same host")
                content_type = response.headers.get_content_type()
                if content_type != mime and (mime, content_type) != ("text/javascript", "application/javascript"):
                    raise ValueError(f"expected {mime}, received {content_type}")
                if path == "galerija.html" and "noindex" not in response.headers.get("X-Robots-Tag", "").lower():
                    raise ValueError("preview page lacks its noindex header")
                content = response.read()
                if path == "galerija.html":
                    # Pages can insert its configured Web Analytics beacon at the end of the document.
                    content = re.sub(
                        rb"<!-- Cloudflare Pages Analytics --><script defer "
                        rb"""src=['"]https://static\.cloudflareinsights\.com/beacon\.min\.js['"] """
                        rb"data-cf-beacon='[^']*'></script><!-- Cloudflare Pages Analytics -->",
                        b"",
                        content,
                    )
                if fingerprint(content) != expected[path]:
                    raise ValueError("served bytes differ from the approved ZIP")
        except (OSError, ValueError) as error:
            return f"{path}: {error}"
        return None

    with ThreadPoolExecutor(max_workers=8) as executor:
        failures = [result for result in executor.map(check, files.items()) if result]
    if failures:
        raise ValueError(f"{len(failures)}/{len(files)} checks failed:\n" + "\n".join(failures))
    print("Verified 32 photos, all 64 WebPs, the manifest, and the gallery page and scripts.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("origin", help="The immutable Pages preview deployment URL.")
    args = parser.parse_args()
    origin = urlsplit(args.origin)
    host = origin.hostname or ""
    if not ((origin.scheme == "https" and host.endswith(".djarwenn.pages.dev"))
            or (origin.scheme == "http" and host in {"127.0.0.1", "localhost"})):
        parser.error("Use a djarwenn Pages preview or a local Wrangler Pages origin.")
    if origin.path not in ("", "/") or origin.query or origin.fragment or origin.username:
        parser.error("Provide the bare preview origin.")
    try:
        verify(args.archive, args.origin.rstrip("/"))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"{error}\n")
