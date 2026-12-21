#!/usr/bin/env python3
"""A sample "original disk" made only of drawn pictures (no photos needed), for the
Windows test of the preparation: dates, a series, identical copies, no date, a camera
clock in 2099, HEIC, PNG, umlauts and a path longer than 260 characters.
usage: make_synthetic_source.py <out folder>"""
import datetime as dt
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pillow_heif = None


def picture(seed, w=2400, h=1600):
    r = random.Random(seed)
    im = Image.new("RGB", (w, h), (r.randrange(40, 200), r.randrange(40, 200), r.randrange(60, 220)))
    d = ImageDraw.Draw(im)
    for _ in range(40):
        x, y = r.randrange(w), r.randrange(h)
        s = r.randrange(40, 400)
        d.ellipse((x, y, x + s, y + s), fill=(r.randrange(256), r.randrange(256), r.randrange(256)), outline=(0, 0, 0), width=4)
    for _ in range(30):
        d.line((r.randrange(w), r.randrange(h), r.randrange(w), r.randrange(h)), fill=(255, 255, 255), width=3)
    return im


def exif(t):
    e = Image.Exif()
    e[0x0110] = "TestCam"
    if t:
        s = t.strftime("%Y:%m:%d %H:%M:%S")
        e.get_ifd(0x8769)[0x9003] = s
    return e.tobytes()


def main():
    out = sys.argv[1]
    root = os.path.join(out, "Alle Fotos")
    os.makedirs(root, exist_ok=True)
    t = dt.datetime(2012, 6, 3, 9, 0, 0)
    n = 0
    for day in range(8):
        for k in range(6):
            tt = t + dt.timedelta(days=day * 37, minutes=k * 11)
            picture(n).save(os.path.join(root, f"IMG_{1000 + n}.JPG"), quality=88, exif=exif(tt))
            n += 1
    base = picture(999)
    for j in range(4):
        v = base.crop((j * 8, j * 5, base.width - j * 7, base.height - j * 4)).resize(base.size)
        if j == 2:
            v = v.filter(ImageFilter.GaussianBlur(4))
        v.save(os.path.join(root, f"SERIE_{j}.JPG"), quality=88, exif=exif(t + dt.timedelta(days=400, seconds=j)))
    with open(os.path.join(root, "IMG_1001.JPG"), "rb") as f:
        data = f.read()
    with open(os.path.join(root, "Kopie von IMG_1001.JPG"), "wb") as f:
        f.write(data)
    picture(2001).save(os.path.join(root, "Uhr 2099.JPG"), quality=85, exif=exif(dt.datetime(2099, 1, 1, 10, 0, 0)))
    os.makedirs(os.path.join(root, "Scans"), exist_ok=True)
    for k in range(3):
        picture(3000 + k).save(os.path.join(root, "Scans", f"Scan {k}.jpg"), quality=85)
    picture(4000).resize((1200, 800)).save(os.path.join(root, "Screenshot_20200301-101500.png"))
    if pillow_heif:
        picture(5000).save(os.path.join(root, "IMG_7700.HEIC"), format="HEIF", quality=70, exif=exif(t + dt.timedelta(days=800)))
    picture(6000).save(os.path.join(root, "Grüße aus Köln – Tag 1 (Dom) #3 ß.jpg"), quality=85, exif=exif(t + dt.timedelta(days=900)))
    deep = os.path.join(root, "Ein sehr langer Ordnername mit vielen Wörtern darin " * 3, "Noch ein langer Ordnername mit Wörtern " * 2)
    if os.name == "nt":
        deep = "\\\\?\\" + os.path.abspath(deep)
    os.makedirs(deep, exist_ok=True)
    picture(7000).save(os.path.join(deep, "Ein langer Dateiname " * 4 + "Ende.jpg"), quality=85, exif=exif(t + dt.timedelta(days=950)))
    open(os.path.join(root, "Thumbs.db"), "wb").write(b"\x00" * 64)
    open(os.path.join(root, "Rechnung.pdf"), "wb").write(b"%PDF-1.4\n%%EOF\n")
    print("synthetic source ready:", sum(len(f) for _, _, f in os.walk(out)), "files")


if __name__ == "__main__":
    main()
