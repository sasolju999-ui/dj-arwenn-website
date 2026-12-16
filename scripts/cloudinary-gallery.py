#!/usr/bin/env python3
"""Read Cloudinary Free quota and send threshold crossings to stdout."""
import argparse
import base64
import json
import math
import os
import re
import sys
import tempfile
from pathlib import Path
from urllib.error import URLError
from urllib.parse import unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

THRESHOLDS = (70, 85, 95)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def credentials(value):
    config = urlsplit(value)
    cloud = config.hostname or ""
    if (config.scheme != "cloudinary" or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", cloud)
            or not config.username or not config.password or config.path not in ("", "/")
            or config.port is not None or config.query or config.fragment):
        raise ValueError("Invalid CLOUDINARY_URL.")
    pair = f"{unquote(config.username)}:{unquote(config.password)}".encode()
    return cloud, base64.b64encode(pair).decode("ascii")


def get_usage(value):
    cloud, token = credentials(value)
    request = Request(f"https://api.cloudinary.com/v1_1/{cloud}/usage",
                      headers={"Authorization": "Basic " + token, "Accept": "application/json"})
    with build_opener(NoRedirect()).open(request, timeout=15) as result:
        return cloud, json.load(result)


def snapshot(data):
    credits = data["credits"]
    quota, usage = float(credits["limit"]), float(credits["usage"])
    if quota <= 0 or usage < 0 or not math.isfinite(quota) or not math.isfinite(usage):
        raise ValueError("Cloudinary returned invalid credit totals.")
    if str(data.get("plan", "")).strip().lower() not in ("free", "free plan") or quota != 25:
        raise ValueError("Cloudinary did not confirm the expected Free plan with 25 credits.")
    details = {}
    for key in ("storage", "bandwidth", "transformations", "resources", "derived_resources"):
        raw = data.get(key)
        if isinstance(raw, dict):
            raw = raw.get("usage")
        if isinstance(raw, (int, float)):
            details[key] = raw
    return dict(plan="Free", credits=usage, limit=quota, percent=100 * usage / quota,
                updated_at=data.get("last_updated"), details=details)


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False, encoding="utf-8") as file:
        temporary = Path(file.name)
        try:
            json.dump(value, file, ensure_ascii=False, indent=2)
            file.write("\n")
            file.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def report(cloud, usage, state):
    active = [limit for limit in THRESHOLDS if usage["percent"] >= limit]
    previous = json.loads(state.read_text()) if state and state.exists() else {}
    if previous.get("cloud") != cloud:
        previous = {}
    alerts = [limit for limit in active if limit not in previous.get("active", [])]
    if state:
        write_json(state, {"cloud": cloud, "active": active})
    return dict(usage, alerts=alerts, pause_uploads=85 in active, pause_playback=95 in active)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", type=Path, help="Turn threshold crossings into one alert per crossing")
    parser.add_argument("--snapshot", type=Path, help="Save a usage snapshot for pilot comparison")
    args = parser.parse_args()
    try:
        cloud, data = get_usage(os.environ.get("CLOUDINARY_URL", ""))
        result = report(cloud, snapshot(data), args.state)
        if args.snapshot:
            write_json(args.snapshot, result)
        print(json.dumps(result, ensure_ascii=False))
        return 2 if result["pause_uploads"] else 0
    except (OSError, KeyError, TypeError, ValueError, URLError) as error:
        print(f"Cloudinary usage check failed ({type(error).__name__}). Check Free plan, API access and configuration.",
              file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
