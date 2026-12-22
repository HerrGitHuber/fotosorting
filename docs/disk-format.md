# Disk format v1

The tablet app reads one folder: the root of her external disk (exFAT). The
preparation tool (`prep/`, runs on Marc's PC) fills it; the app writes only into
`Fotosorting-Daten/work`, `Fotosorting-Daten/voice` and `Fotosorting-Daten/new`.
Nothing is ever deleted or overwritten in place, except the two work slots (below).

```
<disk root>/
  Fotos/<YYYY>/<YYYY-MM>/<name>        copies of her photos and videos, by capture month
  Fotos/Ohne festen Platz/<name>       no reliable date (original subfolders kept below it)
  Neue Bilder/                         new photos copied at a PC (the app reads, never moves)
  Musik für Diashows/                  music for the shows (mp3, m4a, aac, ogg, opus, wav, flac)
  Fotosorting-Daten/
    LIES-MICH.txt                      German note: what this folder is
    catalog/catalog-NNNN.json          written by the preparation; the highest valid number wins
    previews/pNNNN.small.bin           packed JPEG previews: a 16-byte header "FSPACK01"+8 zero bytes,
    previews/pNNNN.large.bin           then the JPEG files one after the other
    work/slot-a.json, work/slot-b.json her saved work; alternating; the higher valid "seq" wins
    work/days/<YYYY-MM-DD>.json        first save of each day (history, never overwritten)
    voice/<photo id>-<stamp>.webm      her recordings (never overwritten)
    new/                               what the app made for "Neue Bilder"
    prep/                              copies of the preparation logs
```

## Catalog (catalog-NNNN.json)

```
{ "format": "fotosorting-catalog", "version": 1, "complete": true,
  "made": "YYYY-MM-DDTHH:MM:SS", "tool": "fotosorting-prep x.y.z",
  "previews": {"small": <long edge px>, "large": <long edge px or 0>},
  "packs": ["<run>-0001", ...],              // previews/<pack>.small.bin and .large.bin
  "items": [[...], ...],                     // see positions below; sorted: dated by time, then undated
  "moments": [[first, count, kind], ...],    // contiguous item ranges; kind "d" dated, "u" undated
  "series": [[first, count, best], ...],     // contiguous ranges inside one moment; best = item index
  "dayone": [item, ...],                     // proposal for the first slideshow
  "stats": {...} }
```

Item positions:

| # | field | meaning |
|---|---|---|
| 0 | id | first 16 hex digits of the SHA-1 of the file content; her saved work refers to this |
| 1 | path | relative to the disk root, forward slashes |
| 2 | t | capture time "YYYY-MM-DDTHH:MM:SS" (local, no zone) or "" |
| 3 | tq | where the time came from: "c" camera, "n" file name, "v" video header, "f" file time, "" none |
| 4, 5 | w, h | display size with rotation applied |
| 6 | kind | "p" photo, "v" video |
| 7 | moment | index into moments |
| 8 | series | index into series or -1 |
| 9 | flags | 1 looks blurry, 2 very dark, 4 very bright, 8 best of its series, 16 has identical copies, 32 no preview |
| 10 | q | quality 0..100 (sharpness, exposure, size) |
| 11 | pack | index into packs or -1 |
| 12, 13 | small offset, length | byte range in the small pack |
| 14, 15 | large offset, length | byte range in the large pack; length 0 = use the original |
| 16 | size | bytes of the original |
| 17 | extra | 0, or {"dups": [other original names], "raw": "<path of a RAW companion>", "dur": seconds} |

## Her saved work (work/slot-a.json, slot-b.json)

Written by the app as gzip-free JSON: `{"format":"fotosorting-work","version":1,"seq":N,"saved":"...","sum":"<sha-1 of the body>","body":{...}}`.
The app writes to the older slot; a torn write leaves the other slot intact. The tablet keeps the same
state in IndexedDB; at start the higher valid seq wins. `body` holds the name, albums, per-photo
decisions (heart, set aside, seen, albums, title, date guess, voice), events (Erlebnisse) and shows.

## Space

The preparation checks before copying: originals + previews + 20 GB reserve must fit. The large
preview size is chosen from the free space (2048, 1600, 1280 px or none); the log says which.
