#!/usr/bin/env python3
"""Test server: the site at /, and a folder as "the disk" at /disk/ (range reads, listing,
stat, writes), so the app can be tested headless with ?disk=/disk/ .

usage: devserver.py <site folder> <disk folder> [port]
"""
import json
import os
import sys
import threading
import urllib.parse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

SITE, DISK = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
PORT = int(sys.argv[3]) if len(sys.argv) > 3 else 8765
FAIL = {"gone": False}   # tests switch this on to pull the plug


class H(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def translate_path(self, path):
        p = urllib.parse.urlparse(path).path
        return os.path.join(SITE, urllib.parse.unquote(p).lstrip("/"))

    def disk_path(self):
        u = urllib.parse.urlparse(self.path)
        rel = urllib.parse.unquote(u.path[len("/disk/"):]).strip("/")
        full = os.path.normpath(os.path.join(DISK, rel))
        if not full.startswith(DISK):
            raise PermissionError(rel)
        return full, urllib.parse.parse_qs(u.query)

    def send_json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith("/__test/"):
            if self.path.startswith("/__test/gone/"):
                FAIL["gone"] = self.path.endswith("/1")
            return self.send_json(200, FAIL)
        if not self.path.startswith("/disk/"):
            return super().do_GET()
        if FAIL["gone"]:
            return self.send_json(503, {"gone": True})
        full, q = self.disk_path()
        if "stat" in q:
            if not os.path.exists(full):
                return self.send_json(404, None)
            st = os.stat(full)
            return self.send_json(200, {"dir": os.path.isdir(full), "size": st.st_size, "mtime": int(st.st_mtime * 1000)})
        if "list" in q:
            if not os.path.isdir(full):
                return self.send_json(404, None)
            out = []
            for n in sorted(os.listdir(full)):
                p = os.path.join(full, n)
                st = os.stat(p)
                out.append({"name": n, "dir": os.path.isdir(p), "size": st.st_size, "mtime": int(st.st_mtime * 1000)})
            return self.send_json(200, out)
        if not os.path.isfile(full):
            return self.send_json(404, None)
        size = os.path.getsize(full)
        rng = self.headers.get("Range")
        ext = full.rsplit(".", 1)[-1].lower()
        ctype = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "json": "application/json", "mp3": "audio/mpeg",
                 "m4a": "audio/mp4", "webm": "audio/webm", "mp4": "video/mp4"}.get(ext, "application/octet-stream")
        with open(full, "rb") as f:
            if rng and rng.startswith("bytes="):
                a, b = rng[6:].split("-", 1)
                start = int(a) if a else 0
                end = min(int(b), size - 1) if b else size - 1
                f.seek(start)
                data = f.read(end - start + 1)
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            else:
                data = f.read()
                self.send_response(200)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    def do_PUT(self):
        if FAIL["gone"]:
            return self.send_json(503, {"gone": True})
        full, q = self.disk_path()
        n = int(self.headers.get("Content-Length", 0))
        data = self.rfile.read(n)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(data)
        self.send_json(200, {"ok": True, "size": len(data)})

    def do_POST(self):
        if FAIL["gone"]:
            return self.send_json(503, {"gone": True})
        full, q = self.disk_path()
        if "mkdir" in q:
            os.makedirs(full, exist_ok=True)
            return self.send_json(200, {"ok": True})
        return self.send_json(400, None)


def serve():
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    srv.serve_forever()


if __name__ == "__main__":
    serve()
