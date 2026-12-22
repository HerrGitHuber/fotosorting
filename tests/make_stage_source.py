#!/usr/bin/env python3
"""A bigger sample "original disk" of drawn pictures for the stage tests: twenty years with a few
days each, one long day of 130 pictures (the preparation splits it), quiet days of one week,
bursts of similar shots (series) and pictures without a date.
usage: make_stage_source.py <out folder>"""
import datetime as dt
import os
import random
import sys

from PIL import Image, ImageDraw


def picture(seed, w=960, h=640):
    r = random.Random(seed)
    im = Image.new("RGB", (w, h), (r.randrange(40, 200), r.randrange(40, 200), r.randrange(60, 220)))
    d = ImageDraw.Draw(im)
    for _ in range(18):
        x, y, s = r.randrange(w), r.randrange(h), r.randrange(30, 220)
        d.ellipse((x, y, x + s, y + s), fill=(r.randrange(256), r.randrange(256), r.randrange(256)), outline=(0, 0, 0), width=3)
    d.text((20, 20), f"#{seed}", fill=(255, 255, 255))
    return im


def exif(t):
    e = Image.Exif()
    e[0x0110] = "TestCam"
    if t:
        e.get_ifd(0x8769)[0x9003] = t.strftime("%Y:%m:%d %H:%M:%S")
    return e.tobytes()


def main():
    root = os.path.join(sys.argv[1], "Alle Fotos")
    os.makedirs(root, exist_ok=True)
    r = random.Random(7)
    n = 0

    def save(t, seed=None, im=None, name=None):
        nonlocal n
        (im or picture(seed if seed is not None else n)).save(os.path.join(root, name or f"IMG_{10000 + n}.JPG"), quality=82, exif=exif(t))
        n += 1

    for year in range(2005, 2025):
        for _ in range(r.randrange(2, 5)):
            day = dt.datetime(year, r.randrange(1, 13), r.randrange(1, 28), r.randrange(7, 12), 0)
            for k in range(r.randrange(3, 15)):
                save(day + dt.timedelta(minutes=k * r.randrange(5, 40)))
    long_day = dt.datetime(2018, 8, 11, 8, 0)          # one long holiday day
    t = long_day
    for k in range(130):
        t += dt.timedelta(minutes=r.choice([1, 2, 3, 2, 1, 45 if k in (40, 85) else 2]))
        save(t)
    for d in range(3):                                   # quiet days of one week
        for k in range(2):
            save(dt.datetime(2011, 3, 7 + 2 * d, 10, 0) + dt.timedelta(minutes=k * 20))
    for b, when in enumerate([dt.datetime(2016, 5, 14, 15, 0), dt.datetime(2022, 9, 2, 17, 30)]):   # bursts
        base = picture(90000 + b)
        for j in range(6):
            v = base.crop((j * 4, j * 3, base.width - j * 3, base.height - j * 2)).resize(base.size)
            save(when + dt.timedelta(seconds=j), im=v, name=f"SERIE_{b}_{j}.JPG")
    os.makedirs(os.path.join(root, "Scans"), exist_ok=True)
    for k in range(10):                                  # no date
        picture(80000 + k).save(os.path.join(root, "Scans", f"Scan {k}.jpg"), quality=82)
    print("stage source ready:", sum(len(f) for _, _, f in os.walk(sys.argv[1])), "files")


if __name__ == "__main__":
    main()
