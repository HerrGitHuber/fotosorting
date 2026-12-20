# fotosorting

A calm tablet app for looking through a large photo collection in short sessions,
ending in albums and slideshows to be proud of. Work in progress.

- `site/` is published with GitHub Pages: https://herrgithuber.github.io/fotosorting/
- `site/check/` is the tablet check: does the tablet reach the photo disk, write
  files, record a voice, keep access after a restart?
  https://herrgithuber.github.io/fotosorting/check/
- `tests/` holds the automatic tests (headless Chrome, Playwright):
  `python3 tests/check_selftest.py`

Privacy: this repository holds app code only. No photos, no names and no personal
data ever go here; the app works with files on a local disk.
