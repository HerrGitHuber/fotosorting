#!/usr/bin/env python3
"""Fotosorting preparation (runs on Marc's PC).

Copies the photos of one source folder (her original disk or Marc's backup of it) to
the tablet disk in year and month folders, checks every copy, and writes the catalog
and the previews the tablet app needs. The source is only read, never changed.

Run again after an interruption: it continues where it stopped.
Format of what it writes: docs/disk-format.md.
"""
import argparse
import bisect
import concurrent.futures as cf
import datetime as dt
import hashlib
import io
import json
import os
import re
import shutil
import sqlite3
import struct
import sys
import time
import traceback

VERSION = "1.0.0"

try:
    from PIL import Image, ImageFile, ImageFilter, ImageOps, ImageStat
    ImageFile.LOAD_TRUNCATED_IMAGES = True
    Image.MAX_IMAGE_PIXELS = 400_000_000
except ImportError:  # pragma: no cover
    print("Pillow is missing. This tool must run with the Python in its own folder.")
    sys.exit(2)
try:
    import pillow_heif
    pillow_heif.register_heif_opener()
    HEIF = True
except Exception:
    HEIF = False

DATA = "Fotosorting-Daten"
PHOTOS = "Fotos"
UNDATED = "Ohne festen Platz"
NEW = "Neue Bilder"
MUSIC = "Musik für Diashows"

PHOTO_EXT = {"jpg", "jpeg", "jpe", "jfif", "png", "gif", "webp", "bmp", "tif", "tiff", "heic", "heif", "avif"}
RAW_EXT = {"cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "dng", "orf", "rw2", "raf", "pef", "srw",
           "x3f", "3fr", "erf", "kdc", "mrw", "mef", "mos", "iiq", "rwl", "dcr"}
VIDEO_EXT = {"mp4", "m4v", "mov", "3gp", "3g2", "avi", "mts", "m2ts", "mpg", "mpeg", "wmv", "mkv", "webm"}
SIDECAR_EXT = {"xmp", "thm", "aae"}
JUNK_NAMES = {"thumbs.db", "desktop.ini", ".ds_store", "picasa.ini", ".picasa.ini", "zbthumbnail.info"}

SMALL_PX = 640
LARGE_CHOICES = [2048, 1600, 1280, 0]
EST_SMALL = 60_000                      # bytes per photo, measured on the sample set (rounded up)
EST_LARGE = {2048: 650_000, 1600: 420_000, 1280: 270_000, 0: 0}
RESERVE = 20 * 1024 ** 3                # free space left for her (voice, new photos)
PACK_HEAD = b"FSPACK01" + b"\x00" * 8
PACK_SMALL_MAX = 256 * 1024 ** 2
PACK_LARGE_MAX = 2 * 1024 ** 3
MOMENT_MAX = 48
MOMENT_MIN_SPLIT = 8


# --------------------------------------------------------------------------- helpers

def lp(path):
    """Long paths on Windows."""
    if os.name == "nt":
        p = os.path.abspath(path)
        if not p.startswith("\\\\?\\") and len(p) > 240:
            return "\\\\?\\" + p
    return path


def now_text():
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def gb(n):
    return f"{n / 1024 ** 3:,.1f} GB"


def nice(n):
    return f"{n:,}"


def ext_of(name):
    i = name.rfind(".")
    return name[i + 1:].lower() if i >= 0 else ""


def classify(name):
    low = name.lower()
    if low in JUNK_NAMES or low.startswith("._") or low.endswith(".tmp"):
        return "junk"
    e = ext_of(name)
    if e in PHOTO_EXT:
        return "photo"
    if e in RAW_EXT:
        return "raw"
    if e in VIDEO_EXT:
        return "video"
    if e in SIDECAR_EXT:
        return "sidecar"
    return "other"


def stem_of(name):
    i = name.rfind(".")
    return name[:i] if i > 0 else name


def valid_time(t, now=None):
    """t: datetime. Camera default clocks and impossible dates count as no date."""
    if t is None:
        return False
    now = now or dt.datetime.now()
    if t.year < 1990 or t > now + dt.timedelta(days=1):
        return False
    for y in (1970, 1980, 2000):
        if t.year == y and t.month == 1 and t.day == 1 and t.hour == 0 and t.minute < 10:
            return False
    return True


def parse_exif_time(s):
    if not s:
        return None
    if isinstance(s, bytes):
        s = s.decode("ascii", "ignore")
    s = str(s).strip().strip("\x00")
    m = re.match(r"(\d{4})[:\-./](\d{2})[:\-./](\d{2})[ T](\d{2}):(\d{2}):(\d{2})", s)
    if not m:
        return None
    try:
        return dt.datetime(*[int(x) for x in m.groups()])
    except ValueError:
        return None


NAME_DT = re.compile(r"(?<!\d)(19[89]\d|20[0-4]\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])"
                     r"[ _T.-]{1,3}([01]\d|2[0-3])[-_.:h]?([0-5]\d)[-_.:m]?([0-5]\d)")
NAME_D = re.compile(r"(?<!\d)(19[89]\d|20[0-4]\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)")


def time_from_name(name):
    s = stem_of(name)
    m = NAME_DT.search(s)
    try:
        if m:
            return dt.datetime(*[int(x) for x in m.groups()])
        m = NAME_D.search(s)
        if m:
            return dt.datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)), 12, 0, 0)
    except ValueError:
        return None
    return None


def tiff_dates(data):
    """DateTimeOriginal / DateTime from a TIFF structure (TIFF-based RAW files)."""
    try:
        if data[:2] == b"II":
            e = "<"
        elif data[:2] == b"MM":
            e = ">"
        else:
            return None
        off = struct.unpack(e + "I", data[4:8])[0]
        found = {}

        def read_ifd(o, depth):
            if depth > 3 or o <= 0 or o + 2 > len(data):
                return
            n = struct.unpack(e + "H", data[o:o + 2])[0]
            for i in range(min(n, 400)):
                p = o + 2 + i * 12
                if p + 12 > len(data):
                    return
                tag, typ, cnt = struct.unpack(e + "HHI", data[p:p + 8])
                if tag in (0x9003, 0x0132, 0x9004) and typ == 2:
                    vo = struct.unpack(e + "I", data[p + 8:p + 12])[0] if cnt > 4 else p + 8
                    found.setdefault(tag, data[vo:vo + cnt])
                elif tag == 0x8769:
                    read_ifd(struct.unpack(e + "I", data[p + 8:p + 12])[0], depth + 1)

        read_ifd(off, 0)
        for tag in (0x9003, 0x9004, 0x0132):
            t = parse_exif_time(found.get(tag))
            if t:
                return t
    except Exception:
        return None
    return None


def largest_embedded_jpeg(data):
    """Best preview inside a RAW file: the largest embedded JPEG that decodes."""
    best = None
    best_px = 0
    start = 0
    tries = 0
    while tries < 24:
        i = data.find(b"\xff\xd8\xff", start)
        if i < 0:
            break
        start = i + 3
        tries += 1
        try:
            im = Image.open(io.BytesIO(data[i:]))
            px = im.size[0] * im.size[1]
            if px > best_px and im.format == "JPEG":
                best_px = px
                best = i
        except Exception:
            continue
    if best is None:
        return None
    return data[best:]


def mp4_info(path):
    """(creation time, duration in s) from the mvhd box of MP4/MOV/3GP files."""
    try:
        with open(lp(path), "rb") as f:
            size = os.fstat(f.fileno()).st_size
            pos = 0
            while pos + 8 <= size:
                f.seek(pos)
                hdr = f.read(16)
                if len(hdr) < 8:
                    break
                bsize, btype = struct.unpack(">I4s", hdr[:8])
                hlen = 8
                if bsize == 1:
                    bsize = struct.unpack(">Q", hdr[8:16])[0]
                    hlen = 16
                elif bsize == 0:
                    bsize = size - pos
                if bsize < hlen:
                    break
                if btype == b"moov":
                    f.seek(pos + hlen)
                    moov = f.read(min(bsize - hlen, 64 * 1024 * 1024))
                    j = moov.find(b"mvhd")
                    if j < 4:
                        return None, None
                    b = moov[j + 4:]
                    ver = b[0]
                    if ver == 1:
                        ctime, _, scale, dur = struct.unpack(">QQIQ", b[4:32])
                    else:
                        ctime, _, scale, dur = struct.unpack(">IIII", b[4:20])
                    t = None
                    if ctime > 0:
                        t = dt.datetime(1904, 1, 1) + dt.timedelta(seconds=ctime)
                    d = (dur / scale) if scale else None
                    return t, d
                pos += bsize
    except Exception:
        return None, None
    return None, None


def to_rgb(im):
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[-1])
        return bg
    if im.mode != "RGB":
        return im.convert("RGB")
    return im


def jpeg_bytes(im, q):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=q, optimize=False, progressive=False)
    return b.getvalue()


def sharpness(gray):
    """Second highest tile contrast of a Laplacian: sharp subject on a soft background still counts."""
    lap = gray.filter(ImageFilter.Kernel((3, 3), [0, 1, 0, 1, -4, 1, 0, 1, 0], 1, 128))
    w, h = lap.size
    vals = []
    for ty in range(4):
        for tx in range(4):
            box = (tx * w // 4, ty * h // 4, (tx + 1) * w // 4, (ty + 1) * h // 4)
            vals.append(ImageStat.Stat(lap.crop(box)).stddev[0])
    vals.sort()
    return round(vals[-2], 3)


def dhash(gray):
    g = gray.resize((9, 8), Image.BILINEAR)
    px = g.tobytes()
    bits = 0
    for y in range(8):
        for x in range(8):
            bits = (bits << 1) | (1 if px[y * 9 + x] > px[y * 9 + x + 1] else 0)
    return bits - (1 << 64) if bits >= (1 << 63) else bits  # fits SQLite's signed 64 bits


# --------------------------------------------------------------------------- worker

def analyze(task):
    """Read one file, hash it, find its date, make previews. Runs in a worker process."""
    path, rel, kind, size, mtime, large_px = task
    out = {"rel": rel, "kind": kind, "size": size, "mtime": mtime, "ok": False}
    try:
        name = os.path.basename(rel)
        if kind == "video":
            h = hashlib.sha1()
            with open(lp(path), "rb") as f:
                while True:
                    b = f.read(8 * 1024 * 1024)
                    if not b:
                        break
                    h.update(b)
            out["sha"] = h.hexdigest()
            t, dur = mp4_info(path) if ext_of(name) in ("mp4", "m4v", "mov", "3gp", "3g2") else (None, None)
            out["t_v"] = t.isoformat() if t and valid_time(t) else None
            out["dur"] = round(dur, 1) if dur else None
            tn = time_from_name(name)
            out["t_n"] = tn.isoformat() if tn and valid_time(tn) else None
            out["ok"] = True
            return out
        with open(lp(path), "rb") as f:
            data = f.read()
        out["sha"] = hashlib.sha1(data).hexdigest()
        src = data
        t_c = None
        if kind == "raw":
            t_c = tiff_dates(data)
            emb = largest_embedded_jpeg(data)
            if emb is None:
                out["err"] = "no preview inside this RAW file"
                tn = time_from_name(name)
                out["t_n"] = tn.isoformat() if tn and valid_time(tn) else None
                out["ok"] = True
                out["nopreview"] = True
                return out
            src = emb
        im = Image.open(io.BytesIO(src))
        fmt = im.format
        exif = None
        try:
            exif = im.getexif()
        except Exception:
            exif = None
        if exif:
            try:
                sub = exif.get_ifd(0x8769)
            except Exception:
                sub = {}
            for tag, d in ((0x9003, sub), (0x9004, sub), (0x0132, exif)):
                t = parse_exif_time(d.get(tag)) if d else None
                if t:
                    t_c = t_c or t
                    break
            out["model"] = str(exif.get(0x0110) or "").strip("\x00 ")[:40]
        orient = 1
        if exif:
            try:
                orient = int(exif.get(0x0112) or 1)
            except Exception:
                orient = 1
        target = large_px or 1024
        try:
            iw, ih = im.size
            if orient in (5, 6, 7, 8):
                iw, ih = ih, iw
            im.draft("RGB", (target, 1) if iw >= ih else (1, target))
        except Exception:
            pass
        im = ImageOps.exif_transpose(im)
        im = to_rgb(im)
        w0, h0 = im.size
        # the true display size of the original (draft may have shrunk the decode)
        try:
            ow, oh = Image.open(io.BytesIO(src)).size
            if orient in (5, 6, 7, 8):
                ow, oh = oh, ow
        except Exception:
            ow, oh = w0, h0
        out["w"], out["h"] = ow, oh
        large = None
        if large_px:
            if fmt == "JPEG" and kind == "photo" and orient == 1 and max(ow, oh) <= large_px * 1.15 and size < 2_500_000:
                large = None  # the original is small enough: the app shows it directly
            else:
                li = im.copy()
                li.thumbnail((large_px, large_px), Image.LANCZOS)
                large = jpeg_bytes(li, 84)
        base = im.copy()
        base.thumbnail((1024, 1024), Image.LANCZOS)
        small = base.copy()
        small.thumbnail((SMALL_PX, SMALL_PX), Image.LANCZOS)
        out["small"] = jpeg_bytes(small, 78)
        out["large"] = large
        g = base.convert("L")
        out["sharp"] = sharpness(g)
        st = ImageStat.Stat(small.convert("L"))
        out["bright"] = round(st.mean[0], 1)
        out["contrast"] = round(st.stddev[0], 1)
        out["dhash"] = dhash(small.convert("L"))
        out["t_c"] = t_c.isoformat() if t_c and valid_time(t_c) else None
        out["t_bad"] = bool(t_c and not valid_time(t_c))
        tn = time_from_name(name)
        out["t_n"] = tn.isoformat() if tn and valid_time(tn) else None
        out["ok"] = True
    except Exception as e:  # unreadable or broken file
        out["err"] = f"{type(e).__name__}: {e}"
        if "sha" not in out:
            try:
                h = hashlib.sha1()
                with open(lp(path), "rb") as f:
                    for b in iter(lambda: f.read(8 * 1024 * 1024), b""):
                        h.update(b)
                out["sha"] = h.hexdigest()
            except Exception:
                pass
    return out


# --------------------------------------------------------------------------- the job

class Job:
    def __init__(self, source, target, copy_dups=False, large="auto", workers=0, log=print, now=None):
        self.source = os.path.abspath(source)
        self.target = os.path.abspath(target)
        self.copy_dups = copy_dups
        self.large_opt = large
        self.workers = workers or max(1, min(8, (os.cpu_count() or 2) - 1))
        self.say = log
        self.now = now or dt.datetime.now()
        self.data = os.path.join(self.target, DATA)
        os.makedirs(os.path.join(self.data, "prep"), exist_ok=True)
        os.makedirs(os.path.join(self.data, "previews"), exist_ok=True)
        os.makedirs(os.path.join(self.data, "catalog"), exist_ok=True)
        self.db = sqlite3.connect(os.path.join(self.data, "prep", "prep-state.sqlite"), timeout=30)
        self.db.execute("pragma journal_mode=delete")
        self.db.executescript("""
            create table if not exists meta(k text primary key, v text);
            create table if not exists files(
                rel text primary key, kind text, size integer, mtime real,
                state text, sha text, t text, tq text, t_c text, t_n text, t_v text, t_bad integer,
                w integer, h integer, sharp real, bright real, contrast real, dhash integer,
                model text, dur real, pack integer, so integer, sl integer, lo integer, ll integer,
                nopreview integer, err text, dest text, verified integer default 0);
            create table if not exists packs(id integer primary key, name text, small_end integer, large_end integer, closed integer);
        """)
        self.db.commit()

    # ---- meta
    def meta(self, k, v=None):
        if v is None:
            r = self.db.execute("select v from meta where k=?", (k,)).fetchone()
            return r[0] if r else None
        self.db.execute("insert or replace into meta values(?,?)", (k, str(v)))
        self.db.commit()

    # ---- phase 0
    def scan(self):
        self.say(f"Looking at the source folder: {self.source}")
        if not os.path.isdir(self.source):
            raise SystemExit(f"STOP: the source folder does not exist: {self.source}")
        tgt_real = os.path.realpath(self.target)
        found = []
        skipped = {"junk": 0, "other": []}
        # on Windows walk with the long-path prefix, so deep folders are never skipped silently
        walk_root = ("\\\\?\\" + os.path.abspath(self.source)) if os.name == "nt" else self.source
        def unreadable(err):
            skipped["other"].append(f"{getattr(err, 'filename', '?')}  (folder cannot be read)")
        for root, dirs, files in os.walk(walk_root, onerror=unreadable):
            dirs[:] = sorted(d for d in dirs if os.path.realpath(os.path.join(root, d)).replace("\\\\?\\", "") != tgt_real and d != DATA
                             and not d.startswith("$") and d.lower() != "system volume information")
            for fn in sorted(files):
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, walk_root).replace("\\", "/")
                k = classify(fn)
                if k == "junk":
                    skipped["junk"] += 1
                    continue
                try:
                    st = os.stat(full)
                except OSError:
                    skipped["other"].append(rel + "  (cannot be read)")
                    continue
                if k == "other":
                    skipped["other"].append(rel)
                    continue
                found.append((rel, k, st.st_size, st.st_mtime))
        self.say(f"Found {nice(sum(1 for f in found if f[1] in ('photo', 'raw')))} photos, "
                 f"{nice(sum(1 for f in found if f[1] == 'video'))} videos, "
                 f"{nice(sum(1 for f in found if f[1] == 'sidecar'))} side files, "
                 f"{nice(len(skipped['other']))} other files (not copied).")
        cur = self.db.cursor()
        for rel, k, size, mtime in found:
            r = cur.execute("select size, mtime from files where rel=?", (rel,)).fetchone()
            if r and (r[0] != size or abs((r[1] or 0) - mtime) > 2):
                cur.execute("delete from files where rel=?", (rel,))
                r = None
            if not r:
                cur.execute("insert into files(rel, kind, size, mtime, state) values(?,?,?,?, 'new')", (rel, k, size, mtime))
        self.db.commit()
        self.found = found
        self.other = skipped["other"]
        return found

    def plan_space(self):
        total = sum(f[2] for f in self.found)
        n_ph = sum(1 for f in self.found if f[1] in ("photo", "raw"))
        done = self.db.execute("select coalesce(sum(size),0) from files where verified=1").fetchone()[0]
        free = shutil.disk_usage(self.target).free
        need_copy = max(0, total - done)
        opts = LARGE_CHOICES if self.large_opt == "auto" else [int(self.large_opt)]
        chosen = None
        for px in opts:
            need = need_copy + n_ph * (EST_SMALL + EST_LARGE[px]) + RESERVE
            if need <= free:
                chosen = px
                break
        prev = self.meta("large_px")
        if prev is not None:
            chosen = int(prev)  # keep the size of an earlier run of this disk
        self.say(f"Space: originals {gb(total)}, free on the target {gb(free)}.")
        if chosen is None:
            need = need_copy + n_ph * EST_SMALL + RESERVE
            raise SystemExit(f"STOP: this does not fit. Needed about {gb(need)} (with {gb(RESERVE)} kept free for her), "
                             f"free {gb(free)}. Nothing was copied. A bigger disk is needed.")
        self.large_px = chosen
        self.meta("large_px", chosen)
        self.say(f"Large previews: {str(chosen) + ' px' if chosen else 'none (the app shows the originals)'}.")
        return chosen

    # ---- packs
    def open_pack(self):
        r = self.db.execute("select id, name, small_end, large_end from packs where closed=0 order by id desc limit 1").fetchone()
        if r is None:
            n = (self.db.execute("select coalesce(max(id),0) from packs").fetchone()[0] or 0) + 1
            name = f"p{n:04d}"
            # a 16-byte header: a pack must not look like a JPEG file to copy tools that stamp
            # pictures (they would insert data and shift every offset)
            self.db.execute("insert into packs values(?,?,?,?,0)", (n, name, len(PACK_HEAD), len(PACK_HEAD)))
            self.db.commit()
            r = (n, name, len(PACK_HEAD), len(PACK_HEAD))
        self.pack_id, self.pack_name, self.small_end, self.large_end = r
        base = os.path.join(self.data, "previews", self.pack_name)
        self.fs = open(lp(base + ".small.bin"), "a+b")
        self.fl = open(lp(base + ".large.bin"), "a+b")
        for f, end in ((self.fs, self.small_end), (self.fl, self.large_end)):
            f.seek(0, 2)
            if f.tell() == 0:
                f.write(PACK_HEAD)
            elif f.tell() != end:  # cut what an interrupted run left behind
                f.truncate(end)
            f.seek(0, 2)

    def close_pack(self, final=False):
        for f in (self.fs, self.fl):
            f.flush()
            os.fsync(f.fileno())
            f.close()
        if not final:
            self.db.execute("update packs set closed=1 where id=?", (self.pack_id,))
            self.db.commit()

    def add_previews(self, small, large):
        if self.small_end + len(small) > PACK_SMALL_MAX or self.large_end + len(large or b"") > PACK_LARGE_MAX:
            self.close_pack()
            self.open_pack()
        so = self.small_end
        self.fs.write(small)
        self.small_end += len(small)
        lo, ll = 0, 0
        if large:
            lo = self.large_end
            self.fl.write(large)
            self.large_end += len(large)
            ll = len(large)
        return self.pack_id, so, len(small), lo, ll

    # ---- phase 1
    def analyze_all(self):
        todo = self.db.execute("select rel, kind, size, mtime from files where state='new' and kind in ('photo','raw','video') order by rel").fetchall()
        total = self.db.execute("select count(*) from files where kind in ('photo','raw','video')").fetchone()[0]
        done0 = total - len(todo)
        if done0:
            self.say(f"Continuing: {nice(done0)} files were already looked at.")
        if not todo:
            return
        self.say(f"Reading and checking {nice(len(todo))} files with {self.workers} workers ...")
        self.open_pack()
        t0 = time.time()
        last = t0
        n = 0
        tasks = ((os.path.join(self.source, rel), rel, k, size, mtime, self.large_px) for rel, k, size, mtime in todo)
        pending_commit = 0
        with cf.ProcessPoolExecutor(max_workers=self.workers) as ex:
            for r in ex.map(analyze, tasks, chunksize=4):
                n += 1
                self.store(r)
                pending_commit += 1
                if pending_commit >= 40 or time.time() - last > 5:
                    self.fs.flush(); self.fl.flush()
                    os.fsync(self.fs.fileno()); os.fsync(self.fl.fileno())
                    self.db.execute("update packs set small_end=?, large_end=? where id=?", (self.small_end, self.large_end, self.pack_id))
                    self.db.commit()
                    pending_commit = 0
                if time.time() - last > 10:
                    last = time.time()
                    rate = n / max(0.1, last - t0)
                    left = (len(todo) - n) / max(rate, 0.01)
                    self.say(f"  {nice(done0 + n)} of {nice(total)} looked at, about {int(left // 60) + 1} min left")
        self.fs.flush(); self.fl.flush()
        self.db.execute("update packs set small_end=?, large_end=? where id=?", (self.small_end, self.large_end, self.pack_id))
        self.db.commit()
        self.close_pack(final=True)
        self.say(f"  all {nice(total)} files looked at ({int(time.time() - t0)} s).")

    def store(self, r):
        rel = r["rel"]
        if not r.get("ok") and not r.get("sha"):
            self.db.execute("update files set state='failed', err=? where rel=?", (r.get("err"), rel))
            return
        pack = so = sl = lo = ll = None
        if r.get("small"):
            pack, so, sl, lo, ll = self.add_previews(r["small"], r.get("large"))
        state = "analyzed" if r.get("ok") else "unreadable"
        self.db.execute("""update files set state=?, sha=?, t_c=?, t_n=?, t_v=?, t_bad=?, w=?, h=?, sharp=?, bright=?, contrast=?,
                           dhash=?, model=?, dur=?, pack=?, so=?, sl=?, lo=?, ll=?, nopreview=?, err=? where rel=?""",
                        (state, r.get("sha"), r.get("t_c"), r.get("t_n"), r.get("t_v"), int(bool(r.get("t_bad"))),
                         r.get("w"), r.get("h"), r.get("sharp"), r.get("bright"), r.get("contrast"),
                         r.get("dhash"), r.get("model"), r.get("dur"), pack, so, sl, lo, ll,
                         int(bool(r.get("nopreview")) or not r.get("small")), r.get("err"), rel))

    # ---- phase 2: dates and destinations
    def decide(self):
        rows = self.db.execute("select rel, kind, size, mtime, sha, t_c, t_n, t_v from files where state in ('analyzed','unreadable') and kind in ('photo','raw','video')").fetchall()
        # File times are trusted only on days that do not look like a copy date: a day on which
        # files with camera dates from several different days were written, or very many files.
        ft = {}
        by_day = {}
        for rel, kind, size, mtime, sha, t_c, t_n, t_v in rows:
            d = dt.datetime.fromtimestamp(mtime)
            day = by_day.setdefault(d.date(), {"n": 0, "real": set()})
            day["n"] += 1
            real = t_c or t_v or t_n
            if real:
                day["real"].add(real[:10])
            else:
                ft[rel] = d
        recent = (self.now - dt.timedelta(days=30)).date()  # touched lately: a copy, not the photo
        bad_days = {day for day, v in by_day.items()
                    if len(v["real"] - {day.isoformat()}) >= 2 or v["n"] >= 200 or day >= recent}
        for rel, kind, size, mtime, sha, t_c, t_n, t_v in rows:
            t, tq = None, ""
            if t_c:
                t, tq = t_c, "c"
            elif t_v:
                t, tq = t_v, "v"
            elif t_n:
                t, tq = t_n, "n"
            elif rel in ft and ft[rel].date() not in bad_days and valid_time(ft[rel], self.now):
                t, tq = ft[rel].replace(microsecond=0).isoformat(), "f"
            self.db.execute("update files set t=?, tq=? where rel=?", (t, tq, rel))
        self.db.commit()

    def destinations(self):
        """Unique contents get a place in Fotos/YYYY/YYYY-MM or Fotos/Ohne festen Platz."""
        rows = self.db.execute("""select rel, kind, sha, t, dest from files where state in ('analyzed','unreadable')
                                  and kind in ('photo','raw','video') order by rel""").fetchall()
        taken = {}
        for rel, kind, sha, t, dest in rows:
            if dest:
                taken[dest.lower()] = sha
        first = {}
        for rel, kind, sha, t, dest in rows:
            if sha in first and not self.copy_dups:
                continue
            first.setdefault(sha, rel)
            if dest:
                continue
            name = os.path.basename(rel)
            if t:
                folder = f"{PHOTOS}/{t[:4]}/{t[:7]}"
            else:
                sub = os.path.dirname(rel)
                folder = f"{PHOTOS}/{UNDATED}" + (f"/{sub}" if sub else "")
            d = f"{folder}/{name}"
            k = 2
            while d.lower() in taken and taken[d.lower()] != sha:
                d = f"{folder}/{stem_of(name)} ({k}){'.' + ext_of(name) if ext_of(name) else ''}"
                k += 1
            taken[d.lower()] = sha
            self.db.execute("update files set dest=? where rel=?", (d, rel))
        self.db.commit()
        # RAW files that belong to a JPEG of the same name, and side files, go next to it
        by_stem = {}
        for rel, kind, sha, t, dest in self.db.execute("select rel, kind, sha, t, dest from files where kind in ('photo','video') and dest is not null"):
            by_stem.setdefault((os.path.dirname(rel), stem_of(os.path.basename(rel)).lower()), (rel, t, dest))
        for rel, kind, t in self.db.execute("select rel, kind, t from files where kind in ('raw','sidecar')").fetchall():
            key = (os.path.dirname(rel), stem_of(os.path.basename(rel)).lower())
            if key in by_stem:
                prel, pt, pdest = by_stem[key]
                if kind == "sidecar" or not t or not pt or abs((dt.datetime.fromisoformat(t) - dt.datetime.fromisoformat(pt)).total_seconds()) <= 2:
                    oe = os.path.basename(rel)[len(stem_of(os.path.basename(rel))):]
                    d = f"{os.path.dirname(pdest)}/{stem_of(os.path.basename(pdest))}{oe}"
                    self.db.execute("update files set dest=?, state=case when kind='sidecar' then 'companion' else 'companion' end where rel=?", (d, rel))
            elif kind == "sidecar":
                self.db.execute("update files set state='orphan' where rel=?", (rel,))
        self.db.commit()

    # ---- phase 3: copy and check
    def copy_all(self):
        rows = self.db.execute("select rel, size, mtime, sha, dest, kind from files where dest is not null and verified=0 order by dest").fetchall()
        if not rows:
            return
        total = sum(r[1] for r in rows)
        self.say(f"Copying {nice(len(rows))} files ({gb(total)}) and checking every copy ...")
        t0 = time.time()
        last = t0
        moved = 0
        for i, (rel, size, mtime, sha, dest, kind) in enumerate(rows):
            src = os.path.join(self.source, rel)
            dst = os.path.join(self.target, dest)
            os.makedirs(lp(os.path.dirname(dst)), exist_ok=True)
            ok = False
            for attempt in range(2):
                part = dst + ".part"
                with open(lp(src), "rb") as fi, open(lp(part), "wb") as fo:
                    h = hashlib.sha1()
                    while True:
                        b = fi.read(4 * 1024 * 1024)
                        if not b:
                            break
                        h.update(b)
                        fo.write(b)
                    fo.flush()
                    os.fsync(fo.fileno())
                src_sha = h.hexdigest()
                h2 = hashlib.sha1()
                with open(lp(part), "rb") as fc:
                    for b in iter(lambda: fc.read(4 * 1024 * 1024), b""):
                        h2.update(b)
                if h2.hexdigest() == src_sha and (sha is None or src_sha == sha):
                    os.replace(lp(part), lp(dst))
                    try:
                        os.utime(lp(dst), (mtime, mtime))
                    except OSError:
                        pass
                    ok = True
                    break
            if ok:
                self.db.execute("update files set verified=1 where rel=?", (rel,))
            else:
                self.db.execute("update files set err=? where rel=?", ("copy did not match the source", rel))
            moved += size
            if i % 25 == 0:
                self.db.commit()
            if time.time() - last > 10:
                last = time.time()
                rate = moved / max(0.1, last - t0)
                left = (total - moved) / max(rate, 1)
                self.say(f"  {gb(moved)} of {gb(total)} copied, about {int(left // 60) + 1} min left")
        self.db.commit()
        bad = self.db.execute("select count(*) from files where dest is not null and verified=0").fetchone()[0]
        self.say(f"  copying done ({int(time.time() - t0)} s)" + (f"; {bad} copies did not match and are listed in the log" if bad else "; every copy matches its source."))

    # ---- phase 4: catalog
    def catalog(self):
        rows = self.db.execute("""select rel, kind, size, sha, t, tq, w, h, sharp, bright, contrast, dhash, pack, so, sl, lo, ll,
                                  nopreview, dest, dur, err from files where kind in ('photo','raw','video') and dest is not null
                                  and verified=1 and state in ('analyzed','unreadable') order by rel""").fetchall()
        dups = {}
        for rel, sha in self.db.execute("select rel, sha from files where kind in ('photo','raw','video') and sha is not null and state in ('analyzed','unreadable')"):
            dups.setdefault(sha, []).append(rel)
        raws = {}
        for rel, dest in self.db.execute("select rel, dest from files where kind='raw' and state='companion'"):
            raws[(os.path.dirname(rel), stem_of(os.path.basename(rel)).lower())] = dest
        seen = set()
        items = []
        sharp_all = sorted(r[8] for r in rows if r[8] is not None)
        med = sharp_all[len(sharp_all) // 2] if sharp_all else 0
        packs = {}
        for (rel, kind, size, sha, t, tq, w, h, sharp, bright, contrast, dh, pack, so, sl, lo, ll, nopv, dest, dur, err) in rows:
            iid = sha[:16]
            if iid in seen:
                continue
            if kind != "video" and (nopv or pack is None):
                continue  # copied, but nothing to show: listed for Marc in the log, never shown to her
            seen.add(iid)
            flags = 0
            # hints only, kept strict: clouds, snow, night sky and the moon must not count as misses
            if kind != "video" and sharp is not None and med and sharp < 0.25 * med and sharp < 8:
                flags |= 1
            if bright is not None and bright < 18 and (contrast or 0) < 10:
                flags |= 2
            if bright is not None and bright > 240 and (contrast or 0) < 10:
                flags |= 4
            others = [x for x in dups.get(sha, []) if x != rel]
            if others:
                flags |= 16
            if nopv or pack is None:
                flags |= 32
            q = 0
            if sharp is not None and sharp_all:
                rank = bisect.bisect_left(sharp_all, sharp) / max(1, len(sharp_all) - 1)
                expo = 0 if flags & 6 else 1
                mp = (w or 0) * (h or 0) / 1e6
                q = round(rank * 60 + expo * 25 + min(1.0, mp / 8) * 15)
            extra = {}
            if others:
                extra["dups"] = others[:20]
            rk = (os.path.dirname(rel), stem_of(os.path.basename(rel)).lower())
            if rk in raws and kind == "photo":
                extra["raw"] = raws[rk]
            if dur:
                extra["dur"] = dur
            pidx = -1
            if pack is not None and not (flags & 32):
                pname = f"p{pack:04d}"
                pidx = packs.setdefault(pname, len(packs))
            items.append({"id": iid, "path": dest, "t": t or "", "tq": tq or "", "w": w or 0, "h": h or 0,
                          "kind": "v" if kind == "video" else "p", "flags": flags, "q": q, "pack": pidx,
                          "so": so or 0, "sl": sl or 0, "lo": lo or 0, "ll": ll or 0, "size": size,
                          "extra": extra or 0, "dh": dh, "rel": rel})
        dated = sorted([i for i in items if i["t"]], key=lambda i: (i["t"], i["rel"]))
        undated = sorted([i for i in items if not i["t"]], key=lambda i: i["rel"])
        items = dated + undated
        moments = make_moments(items, len(dated))
        series = make_series(items, moments)
        for si, (first, count, best) in enumerate(series):
            for k in range(first, first + count):
                items[k]["series"] = si
            items[best]["flags"] |= 8
        dayone = pick_dayone(items, len(dated))
        mom_of = {}
        for mi, (first, count, kind) in enumerate(moments):
            for k in range(first, first + count):
                mom_of[k] = mi
        out_items = []
        for k, i in enumerate(items):
            out_items.append([i["id"], i["path"], i["t"], i["tq"], i["w"], i["h"], i["kind"], mom_of.get(k, -1),
                              i.get("series", -1), i["flags"], i["q"], i["pack"], i["so"], i["sl"], i["lo"], i["ll"],
                              i["size"], i["extra"]])
        pack_names = [None] * len(packs)
        for name, idx in packs.items():
            pack_names[idx] = name
        stats = {
            "photos": sum(1 for i in items if i["kind"] == "p"),
            "videos": sum(1 for i in items if i["kind"] == "v"),
            "undated": len(undated),
            "dates": {q: sum(1 for i in items if i["tq"] == q) for q in ("c", "v", "n", "f", "")},
            "identical_not_copied": sum(len(v) - 1 for v in dups.values() if len(v) > 1) if not self.copy_dups else 0,
            "blurry": sum(1 for i in items if i["flags"] & 1),
            "series": len(series),
            "moments": len(moments),
            "first": dated[0]["t"][:10] if dated else "",
            "last": dated[-1]["t"][:10] if dated else "",
        }
        cat = {"format": "fotosorting-catalog", "version": 1, "complete": True,
               "made": dt.datetime.now().replace(microsecond=0).isoformat(), "tool": f"fotosorting-prep {VERSION}",
               "previews": {"small": SMALL_PX, "large": self.large_px}, "packs": pack_names,
               "items": out_items, "moments": moments, "series": series, "dayone": dayone, "stats": stats}
        body = json.dumps(cat, ensure_ascii=False, separators=(",", ":"))
        prev = sorted(f for f in os.listdir(os.path.join(self.data, "catalog")) if re.match(r"catalog-\d{4}\.json$", f))
        if prev:
            with open(os.path.join(self.data, "catalog", prev[-1]), "r", encoding="utf-8") as f:
                old = json.load(f)
            old_cmp = dict(old); new_cmp = dict(cat)
            for x in (old_cmp, new_cmp):
                x.pop("made", None); x.pop("tool", None)
            if old_cmp == new_cmp:
                self.say(f"Catalog unchanged ({prev[-1]}).")
                self.stats = stats
                return prev[-1]
        n = int(prev[-1][8:12]) + 1 if prev else 1
        name = f"catalog-{n:04d}.json"
        part = os.path.join(self.data, "catalog", name + ".part")
        with open(part, "w", encoding="utf-8") as f:
            f.write(body)
            f.flush()
            os.fsync(f.fileno())
        os.replace(part, os.path.join(self.data, "catalog", name))
        self.say(f"Catalog written: {name} ({nice(len(out_items))} pictures and films, {nice(len(moments))} moments).")
        self.stats = stats
        return name

    def folders(self):
        for d, note in ((NEW, NEW_NOTE), (MUSIC, MUSIC_NOTE)):
            p = os.path.join(self.target, d)
            os.makedirs(p, exist_ok=True)
        did = os.path.join(self.data, "disk-id.txt")
        if not os.path.exists(did):  # the app keeps her work per disk; this name never changes
            import uuid
            with open(did, "w", encoding="ascii") as f:
                f.write(str(uuid.uuid4()))
        readme = os.path.join(self.data, "LIES-MICH.txt")
        if not os.path.exists(readme):
            with open(readme, "w", encoding="utf-8", newline="\r\n") as f:
                f.write(DATA_NOTE)
        for d, note in ((NEW, NEW_NOTE), (MUSIC, MUSIC_NOTE)):
            p = os.path.join(self.target, d, "LIES-MICH.txt")
            if not os.path.exists(p):
                with open(p, "w", encoding="utf-8", newline="\r\n") as f:
                    f.write(note)

    def report(self, logfile):
        s = self.stats
        failed = self.db.execute("select rel, coalesce(err,'') from files where kind in ('photo','raw','video') and (state='failed' or (dest is not null and verified=0)) order by rel").fetchall()
        unread = self.db.execute("select rel, coalesce(err,'') from files where state='unreadable' or (nopreview=1 and kind!='video') order by rel").fetchall()
        orphans = [r[0] for r in self.db.execute("select rel from files where state='orphan' order by rel")]
        dupl = self.db.execute("""select f.rel, g.rel from files f join files g on f.sha=g.sha and f.rel>g.rel
                                  where f.kind in ('photo','raw','video') and f.dest is null and f.state in ('analyzed','unreadable')
                                  group by f.rel order by f.rel""").fetchall()
        lines = ["", "=" * 70, " RESULT", "=" * 70,
                 f" Pictures: {nice(s['photos'])}   Films: {nice(s['videos'])}   from {s['first']} to {s['last']}",
                 f" Without a reliable date (folder 'Fotos/{UNDATED}'): {nice(s['undated'])}",
                 f" Dates from: camera {nice(s['dates']['c'])}, film header {nice(s['dates']['v'])}, file name {nice(s['dates']['n'])}, file time {nice(s['dates']['f'])}",
                 f" Identical copies, copied once: {nice(len(dupl))}",
                 f" Moments to look through: {nice(s['moments'])}   Series of similar pictures: {nice(s['series'])}",
                 f" Large previews: {str(self.large_px) + ' px' if self.large_px else 'none'}",
                 f" Free space left on the target: {gb(shutil.disk_usage(self.target).free)}"]
        if failed:
            lines += ["", f" NOT COPIED OR NOT MATCHING ({len(failed)}): these stay only on the source:"]
            lines += [f"   {r}  ({e})" for r, e in failed]
        if unread:
            lines += ["", f" COPIED, BUT NO PREVIEW ({len(unread)}): on the disk, not shown in the app:"]
            lines += [f"   {r}  ({e})" for r, e in unread[:500]]
        if dupl:
            lines += ["", f" IDENTICAL COPIES ({len(dupl)}): same content as the file on the right, copied once:"]
            lines += [f"   {a}  =  {b}" for a, b in dupl[:2000]]
        if self.other:
            lines += ["", f" OTHER FILES, NOT COPIED ({len(self.other)}):"] + [f"   {r}" for r in self.other[:2000]]
        if orphans:
            lines += ["", f" SIDE FILES WITHOUT THEIR PICTURE, NOT COPIED ({len(orphans)}):"] + [f"   {r}" for r in orphans[:500]]
        for ln in lines:
            self.say(ln)
        return failed


def make_moments(items, n_dated):
    """Moments: one day each, long days split at their biggest gaps, quiet days of one week joined."""
    days = []
    cur = []
    for k in range(n_dated):
        if cur and items[k]["t"][:10] != items[cur[-1]]["t"][:10]:
            days.append(cur)
            cur = []
        cur.append(k)
    if cur:
        days.append(cur)

    def ts(k):
        return dt.datetime.fromisoformat(items[k]["t"]).timestamp()

    def split(group):
        if len(group) <= MOMENT_MAX:
            return [group]
        best, gap = None, -1
        for j in range(MOMENT_MIN_SPLIT, len(group) - MOMENT_MIN_SPLIT + 1):
            g = ts(group[j]) - ts(group[j - 1])
            if g > gap:
                best, gap = j, g
        if best is None:
            best = len(group) // 2
        return split(group[:best]) + split(group[best:])

    parts = []
    for d in days:
        parts.extend(split(d))
    joined = []
    for p in parts:
        if joined:
            prev = joined[-1]
            same_month = items[prev[0]]["t"][:7] == items[p[0]]["t"][:7]
            close = ts(p[0]) - ts(prev[-1]) < 7 * 86400
            if same_month and close and len(prev) < 6 and len(p) < 6 and len(prev) + len(p) <= MOMENT_MAX \
                    and items[prev[0]]["t"][:10] != items[p[0]]["t"][:10]:
                joined[-1] = prev + p
                continue
        joined.append(p)
    moments = [[g[0], len(g), "d"] for g in joined]
    k = n_dated
    n = len(items)
    while k < n:
        folder = os.path.dirname(items[k]["rel"])
        j = k
        while j < n and j - k < 30 and os.path.dirname(items[j]["rel"]) == folder:
            j += 1
        moments.append([k, j - k, "u"])
        k = j
    return moments


def make_series(items, moments):
    series = []
    for first, count, kind in moments:
        if kind != "d":
            continue
        k = first
        end = first + count
        while k < end:
            j = k + 1
            while j < end:
                a, b = items[j - 1], items[j]
                if a["kind"] != "p" or b["kind"] != "p" or a["dh"] is None or b["dh"] is None:
                    break
                gap = (dt.datetime.fromisoformat(b["t"]) - dt.datetime.fromisoformat(a["t"])).total_seconds()
                ham = bin(((a["dh"] or 0) ^ (b["dh"] or 0)) & 0xFFFFFFFFFFFFFFFF).count("1")
                if not ((gap <= 2 and ham <= 20) or (gap <= 90 and ham <= 10)):
                    break
                j += 1
            if j - k >= 2:
                best = max(range(k, j), key=lambda x: (items[x]["q"], items[x]["w"] * items[x]["h"]))
                series.append([k, j - k, best])
            k = j
    return series


def pick_dayone(items, n_dated, want=40):
    good = [k for k in range(n_dated) if items[k]["kind"] == "p" and not (items[k]["flags"] & (1 | 2 | 4 | 32))
            and (items[k].get("series", -1) == -1 or items[k]["flags"] & 8)]
    if not good:
        return []
    if len(good) <= want:
        return good
    out = []
    for b in range(want):
        seg = good[b * len(good) // want:(b + 1) * len(good) // want]
        if seg:
            out.append(max(seg, key=lambda k: items[k]["q"] + (10 if items[k]["w"] >= items[k]["h"] else 0)))
    return out


DATA_NOTE = """Fotosorting-Daten
=================

In diesem Ordner merkt sich die App "Meine Bilder" alles, was du beim Durchsehen
entscheidest: Lieblingsbilder, Alben, Titel, deine Stimme und deine Diashows.

Bitte hier nichts verschieben, umbenennen oder löschen.
Deine Bilder selbst liegen im Ordner "Fotos".
"""
NEW_NOTE = """Neue Bilder
===========

Neue Fotos von der Kamera einfach in diesen Ordner kopieren
(zum Beispiel am Computer von der Speicherkarte).
Die App "Meine Bilder" findet sie hier von selbst.
"""
MUSIC_NOTE = """Musik für Diashows
==================

Musikstücke für die Diashows in diesen Ordner kopieren
(MP3 oder M4A). Die App "Meine Bilder" zeigt sie bei jeder Diashow zur Auswahl.
"""


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fotosorting preparation")
    ap.add_argument("--source", required=True)
    ap.add_argument("--target", required=True)
    ap.add_argument("--copy-duplicates", choices=["yes", "no"], default="no")
    ap.add_argument("--large", default="auto")
    ap.add_argument("--workers", type=int, default=0)
    ap.add_argument("--yes", action="store_true", help="do not wait for Enter after the space check")
    a = ap.parse_args(argv)
    os.makedirs(os.path.join(a.target, DATA, "prep"), exist_ok=True)
    stamp = dt.datetime.now().strftime("%y%m%d.%H%M%S")
    logpath = os.path.join(a.target, DATA, "prep", f"{stamp}_prep-log.txt")
    logf = open(logpath, "a", encoding="utf-8", newline="\r\n")

    def say(s=""):
        line = f"{dt.datetime.now().strftime('%H:%M:%S')}  {s}"
        try:
            print(line, flush=True)
        except UnicodeEncodeError:
            print(line.encode("ascii", "replace").decode(), flush=True)
        logf.write(line + "\n")
        logf.flush()

    say(f"Fotosorting preparation {VERSION}  (Pillow {Image.__version__ if hasattr(Image, '__version__') else ''}, HEIC {'yes' if HEIF else 'no'})")
    say(f"Source: {os.path.abspath(a.source)}")
    say(f"Target: {os.path.abspath(a.target)}")
    if os.path.abspath(a.source).rstrip("\\/").lower() == os.path.abspath(a.target).rstrip("\\/").lower():
        say("STOP: source and target are the same folder.")
        return 2
    try:
        job = Job(a.source, a.target, copy_dups=(a.copy_duplicates == "yes"), large=a.large, workers=a.workers, log=say)
        job.scan()
        job.plan_space()
        if not a.yes and sys.stdin and sys.stdin.isatty():
            input("Press Enter to start (or close this window to stop) ... ")
        job.analyze_all()
        job.decide()
        job.destinations()
        job.copy_all()
        job.folders()
        job.catalog()
        failed = job.report(logpath)
        say("")
        say("DONE." + (" Some files need a look: see the list above (also in the log)." if failed else " Everything is ready for the tablet."))
        say(f"Log: {logpath}")
        return 1 if failed else 0
    except SystemExit as e:
        say(str(e))
        return 2
    except KeyboardInterrupt:
        say("Stopped. Start again to continue where it stopped.")
        return 3
    except Exception:
        say("UNEXPECTED PROBLEM. Nothing on the source was changed. Details:")
        for ln in traceback.format_exc().splitlines():
            say("  " + ln)
        say("Start again to continue; if it happens again, send this log to Claude.")
        return 4
    finally:
        logf.close()


if __name__ == "__main__":
    sys.exit(main())
