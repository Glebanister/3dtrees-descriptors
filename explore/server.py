#!/usr/bin/env python3
"""The explore site's server: snapshots, shared views and the built site.

Standard library only, so it runs on geos's bare python3.

    python3 explore/server.py --data /mnt/data/3dtrees/explore --site site/dist --port 8080

Routes:
    GET  /api/snapshots                  ids, newest first, and which one is current
    GET  /api/snapshots/<id>/<file>      a file of a frozen snapshot (datasets.json, manifest.json)
    POST /api/views                      store a view state; returns {"id": ...}
    GET  /api/views/<id>                 a stored view state
    GET  /*                              the built site (index.html for unknown paths)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import re
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SNAPSHOT_ID = re.compile(r"^\d{4}-\d{2}-\d{2}-[0-9a-f]{4}$")
VIEW_ID = re.compile(r"^[0-9a-z]{8}$")
SNAPSHOT_FILES = {"datasets.json", "manifest.json", "references.json", "world.json", "alphaearth_coverage.png", "alphaearth_neighbours.bin"}
MAX_VIEW_BYTES = 256 * 1024
# Module workers (MapLibre's) need a JavaScript type; older Pythons do not know .mjs.
mimetypes.add_type("text/javascript", ".mjs")


def make_handler(data: Path, site: Path | None):
    snapshots, views = data / "snapshots", data / "views"
    views.mkdir(parents=True, exist_ok=True)

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, fmt, *args):  # quieter: one line per request
            print(f"{self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")

        def send_json(self, body, status=HTTPStatus.OK, cache="no-store"):
            raw = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", cache)
            self.end_headers()
            self.wfile.write(raw)

        def send_file(self, path: Path, cache: str):
            raw = path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", cache)
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            parts = [p for p in path.split("/") if p]
            if parts[:2] == ["api", "snapshots"]:
                return self.get_snapshot(parts[2:])
            if parts[:2] == ["api", "views"] and len(parts) == 3 and VIEW_ID.match(parts[2]):
                f = views / f"{parts[2]}.json"
                if f.exists():
                    return self.send_file(f, "public, max-age=31536000, immutable")
                return self.send_json({"error": "no such view"}, HTTPStatus.NOT_FOUND)
            if parts and parts[0] == "api":
                return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
            if site is None:
                return self.send_json({"error": "no site built; use the Vite dev server"}, HTTPStatus.NOT_FOUND)
            target = (site / path.lstrip("/")).resolve()
            if site in target.parents and target.is_file():
                return self.send_file(target, "public, max-age=3600")
            return self.send_file(site / "index.html", "no-store")

        def get_snapshot(self, rest: list[str]):
            if not rest:
                ids = sorted((p.name for p in snapshots.iterdir() if SNAPSHOT_ID.match(p.name)), reverse=True)
                current = (snapshots / "current").resolve().name if (snapshots / "current").exists() else None
                manifests = {}
                for i in ids:
                    m = json.loads((snapshots / i / "manifest.json").read_text())
                    manifests[i] = {"created_at": m.get("created_at"), "dataset_count": m.get("dataset_count"),
                                    "builder": m.get("builder")}
                return self.send_json({"current": current, "snapshots": [{"id": i, **manifests[i]} for i in ids]})
            if len(rest) == 2 and SNAPSHOT_ID.match(rest[0]) and rest[1] in SNAPSHOT_FILES:
                f = snapshots / rest[0] / rest[1]
                if f.exists():
                    # Snapshots are frozen, so their files never change.
                    return self.send_file(f, "public, max-age=31536000, immutable")
            return self.send_json({"error": "no such snapshot file"}, HTTPStatus.NOT_FOUND)

        def do_POST(self):
            if self.path.split("?", 1)[0].rstrip("/") != "/api/views":
                return self.send_json({"error": "not found"}, HTTPStatus.NOT_FOUND)
            length = int(self.headers.get("Content-Length") or 0)
            if not 0 < length <= MAX_VIEW_BYTES:
                return self.send_json({"error": "view state missing or too large"}, HTTPStatus.BAD_REQUEST)
            try:
                state = json.loads(self.rfile.read(length))
            except json.JSONDecodeError:
                return self.send_json({"error": "not JSON"}, HTTPStatus.BAD_REQUEST)
            if not isinstance(state, dict) or not SNAPSHOT_ID.match(str(state.get("snapshot", ""))):
                return self.send_json({"error": "a view must name its snapshot"}, HTTPStatus.BAD_REQUEST)
            canonical = json.dumps(state, sort_keys=True, separators=(",", ":")).encode()
            # Content-addressed: the same state always gets the same id, and an id never changes meaning.
            view_id = hashlib.sha256(canonical).hexdigest()[:8]
            f = views / f"{view_id}.json"
            if not f.exists():
                f.write_bytes(canonical)
            return self.send_json({"id": view_id}, HTTPStatus.CREATED)

    return Handler


def main():
    ap = argparse.ArgumentParser(description="Serve the explore site and its data.")
    ap.add_argument("--data", type=Path, required=True, help="folder holding snapshots/ and views/")
    ap.add_argument("--site", type=Path, help="the built site (site/dist); omit in development")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    args = ap.parse_args()
    site = args.site.resolve() if args.site else None
    server = ThreadingHTTPServer((args.host, args.port), make_handler(args.data.resolve(), site))
    print(f"explore server on http://{args.host}:{args.port} (data {args.data})")
    server.serve_forever()


if __name__ == "__main__":
    main()
