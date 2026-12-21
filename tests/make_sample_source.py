#!/usr/bin/env python3
"""Make a sample "original disk" for testing the preparation: the CC0 demo photos with
camera dates, plus the odd cases her real disk may hold (series, identical copies, blurry
and dark shots, no date, a camera clock in 2099, WhatsApp names, screenshots, HEIC, a RAW
look-alike, a film, odd names, side files, junk, a broken file, same names in one month).

usage: make_sample_source.py <folder with uNNN.jpg> <demo-data.js> <out folder> [--music <folder>]
No photo leaves this machine; the CC0 photos come from the round-1 prototypes.
"""
import datetime as dt
import io
import json
import math
import os
import random
import shutil
import struct
import subprocess
import sys
import wave

from PIL import Image, ImageEnhance, ImageFilter

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pillow_heif = None

rnd = random.Random(2412)


def exif_bytes(t=None, model="PowerShot SX70", orient=1):
    e = Image.Exif()
    e[0x010F] = "Canon"
    e[0x0110] = model
    if orient != 1:
        e[0x0112] = orient
    if t:
        s = t.strftime("%Y:%m:%d %H:%M:%S")
        e[0x0132] = s
        e.get_ifd(0x8769)[0x9003] = s
        e.get_ifd(0x8769)[0x9004] = s
    return e.tobytes()


def save_jpeg(im, path, t=None, model="PowerShot SX70", orient=1, q=90, mtime=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kw = {"quality": q}
    if t is not None or model:
        kw["exif"] = exif_bytes(t, model, orient)
    im.save(path, "JPEG", **kw)
    if mtime:
        ts = mtime.timestamp()
        os.utime(path, (ts, ts))


def main():
    src, demo, out = sys.argv[1], sys.argv[2], sys.argv[3]
    if os.path.exists(out):
        shutil.rmtree(out)
    os.makedirs(out)
    s = open(demo, encoding="utf-8").read()
    d = json.loads(s[s.index("{"):s.rindex("}") + 1])
    have = {f[:-4] for f in os.listdir(src) if f.endswith(".jpg")}
    photos = [p for p in d["photos"] if p["f"] in have and not p["f"].endswith(("b", "c", "m"))]
    seen = set()
    uniq = []
    for p in photos:
        if p["f"] not in seen:
            seen.add(p["f"])
            uniq.append(p)
    root = os.path.join(out, "Alle Fotos")  # her disk: (reportedly) one big folder
    copy_day = dt.datetime(2023, 3, 18, 14, 2, 0)
    made = []
    big = set(rnd.sample(range(len(uniq)), 14))
    for i, p in enumerate(uniq):
        im = Image.open(os.path.join(src, p["f"] + ".jpg")).convert("RGB")
        t = dt.datetime.fromisoformat(p["t"])
        if i in big:  # camera size, to see real decoding work
            im = im.resize((5472, round(5472 * im.height / im.width)), Image.LANCZOS)
        name = p["n"]
        path = os.path.join(root, name)
        if os.path.exists(path):
            name = os.path.splitext(name)[0] + "_1.JPG"
            path = os.path.join(root, name)
        save_jpeg(im, path, t, mtime=copy_day)
        made.append((p, path, t, im))
    print(f"{len(made)} dated photos")

    # a series of five quick shots (burst) from three base photos
    for k, (p, path, t, im) in enumerate(made[5:8]):
        for j in range(1, 5):
            v = im.copy()
            v = v.crop((j * 6, j * 4, v.width - j * 5, v.height - j * 3)).resize(im.size)
            v = ImageEnhance.Brightness(v).enhance(1 + 0.02 * j)
            if j == 3:
                v = v.filter(ImageFilter.GaussianBlur(3))  # one of them shaky
            stem = os.path.splitext(os.path.basename(path))[0]
            save_jpeg(v, os.path.join(root, f"{stem}_S{j}.JPG"), t + dt.timedelta(seconds=j), mtime=copy_day)
    # identical copies under other names
    for p, path, t, im in made[10:13]:
        stem = os.path.basename(path)
        shutil.copy2(path, os.path.join(root, "Kopie von " + stem))
    shutil.copy2(made[14][1], os.path.join(root, os.path.splitext(os.path.basename(made[14][1]))[0] + " (1).JPG"))
    # blurry and dark shots inside real moments
    for p, path, t, im in made[20:23]:
        stem = os.path.splitext(os.path.basename(path))[0]
        save_jpeg(im.filter(ImageFilter.GaussianBlur(9)), os.path.join(root, stem + "_W.JPG"), t + dt.timedelta(seconds=40), mtime=copy_day)
    p, path, t, im = made[25]
    save_jpeg(ImageEnhance.Brightness(im).enhance(0.07), os.path.join(root, "IMG_9001.JPG"), t + dt.timedelta(minutes=2), mtime=copy_day)
    # turned camera: stored landscape with an orientation tag
    for p, path, t, im in made[30:32]:
        stem = os.path.splitext(os.path.basename(path))[0]
        save_jpeg(im.rotate(90, expand=True), os.path.join(root, stem + "_R.JPG"), t + dt.timedelta(minutes=5), orient=6, mtime=copy_day)
    # camera clock set to 2099 and a reset clock (2000-01-01 00:00)
    save_jpeg(made[35][3], os.path.join(root, "DSC_2099.JPG"), dt.datetime(2099, 5, 1, 10, 0, 0), mtime=copy_day)
    save_jpeg(made[36][3], os.path.join(root, "DSC_0001.JPG"), dt.datetime(2000, 1, 1, 0, 0, 7), mtime=copy_day)
    # no date at all, plain names, copied on one day (file times are the copy day)
    os.makedirs(os.path.join(root, "Scans"), exist_ok=True)
    for k, (p, path, t, im) in enumerate(made[40:46]):
        im.save(os.path.join(root, "Scans", f"Scan {k + 1:03d}.jpg"), "JPEG", quality=88)
        ts = copy_day.timestamp()
        os.utime(os.path.join(root, "Scans", f"Scan {k + 1:03d}.jpg"), (ts, ts))
    for k, (p, path, t, im) in enumerate(made[46:70]):
        if k % 6 == 0:
            n = os.path.join(root, f"Bild{k + 100}.jpg")
            im.save(n, "JPEG", quality=85)
            os.utime(n, (copy_day.timestamp(), copy_day.timestamp()))
    # messenger names with a date and no camera data
    for k, (p, path, t, im) in enumerate(made[50:54]):
        n = os.path.join(root, f"IMG-2019061{k + 4}-WA000{k}.jpg")
        im.resize((1280, round(1280 * im.height / im.width))).save(n, "JPEG", quality=80)
        os.utime(n, (copy_day.timestamp(), copy_day.timestamp()))
    # screenshots (PNG with a date in the name)
    for k, (p, path, t, im) in enumerate(made[55:57]):
        n = os.path.join(root, f"Screenshot_2020030{k + 1}-101500.png")
        im.resize((1200, 800)).save(n, "PNG")
        os.utime(n, (copy_day.timestamp(), copy_day.timestamp()))
    # HEIC from a phone
    if pillow_heif:
        for k, (p, path, t, im) in enumerate(made[60:63]):
            n = os.path.join(root, f"IMG_{7700 + k}.HEIC")
            im.save(n, format="HEIF", quality=80, exif=exif_bytes(dt.datetime(2021, 8, 7, 15, 10 + k, 0), "iPhone 12"))
            os.utime(n, (copy_day.timestamp(), copy_day.timestamp()))
    # RAW look-alike: TIFF header with a camera date and a JPEG preview inside
    def fake_raw(path, im, t):
        prev = io.BytesIO()
        im.save(prev, "JPEG", quality=85)
        pj = prev.getvalue()
        date = t.strftime("%Y:%m:%d %H:%M:%S").encode() + b"\x00"
        # IFD0: 2 entries (DateTime, ExifIFD), Exif IFD: 1 entry (DateTimeOriginal)
        hdr = b"II*\x00" + struct.pack("<I", 8)
        ifd0_off = 8
        exif_off = ifd0_off + 2 + 2 * 12 + 4
        date_off = exif_off + 2 + 12 + 4
        jpg_off = date_off + len(date)
        ifd0 = struct.pack("<H", 2)
        ifd0 += struct.pack("<HHII", 0x0132, 2, len(date), date_off)
        ifd0 += struct.pack("<HHII", 0x8769, 4, 1, exif_off) + struct.pack("<I", 0)
        exif = struct.pack("<H", 1) + struct.pack("<HHII", 0x9003, 2, len(date), date_off) + struct.pack("<I", 0)
        data = hdr + ifd0 + exif + date + pj + os.urandom(200_000)
        with open(path, "wb") as f:
            f.write(data)
        os.utime(path, (copy_day.timestamp(), copy_day.timestamp()))
    p, path, t, im = made[65]
    fake_raw(os.path.splitext(path)[0] + ".CR2", im, t)          # RAW next to its JPEG
    p, path, t, im = made[66]
    fake_raw(os.path.join(root, "IMG_5501.CR2"), im, t + dt.timedelta(hours=3))  # RAW alone
    # side file of a photo, junk and other files
    with open(os.path.splitext(made[67][1])[0] + ".xmp", "w") as f:
        f.write("<x:xmpmeta xmlns:x='adobe:ns:meta/'/>")
    open(os.path.join(root, "Thumbs.db"), "wb").write(b"\x00" * 100)
    open(os.path.join(root, "desktop.ini"), "w").write("[.ShellClassInfo]")
    open(os.path.join(root, "Rechnung Fotobuch.pdf"), "wb").write(b"%PDF-1.4\n%%EOF\n")
    # odd names and the same name twice in one month (two cameras)
    p, path, t, im = made[70]
    save_jpeg(im, os.path.join(root, "Urlaub Ägypten – Tag 1 (Strand) #3 ß.jpg"), t + dt.timedelta(minutes=9), mtime=copy_day)
    p, path, t, im = made[71]
    os.makedirs(os.path.join(root, "Kamera 2"), exist_ok=True)
    save_jpeg(im, os.path.join(root, "Kamera 2", os.path.basename(made[72][1])), made[72][2] + dt.timedelta(days=1), model="Lumix", mtime=copy_day)
    long_name = "Sehr langer Dateiname " + "mit vielen Wörtern " * 8 + "Ende.jpg"
    save_jpeg(made[73][3], os.path.join(root, long_name), made[73][2] + dt.timedelta(minutes=1), mtime=copy_day)
    # a broken file (cut off while copying long ago)
    data = open(made[74][1], "rb").read()
    open(os.path.join(root, "IMG_KAPUTT.JPG"), "wb").write(data[: len(data) // 3])
    open(os.path.join(root, "leer.jpg"), "wb").write(b"")
    # a film (H.264 MP4 with a creation time)
    vt = made[76][2] + dt.timedelta(minutes=4)
    vid = os.path.join(root, "MVI_0042.MP4")
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-i", made[76][1], "-t", "6",
                    "-vf", "scale=1280:-2,zoompan=z='min(zoom+0.0015,1.2)':d=150:s=1280x720,format=yuv420p",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-metadata",
                    f"creation_time={vt.strftime('%Y-%m-%dT%H:%M:%S')}Z", vid], check=True)
    os.utime(vid, (copy_day.timestamp(), copy_day.timestamp()))
    n = sum(len(f) for _, _, f in os.walk(out))
    print(f"sample source ready: {n} files in {out}")


if __name__ == "__main__":
    main()
