"""Self-test of the tablet check page (site/check/index.html).

Runs the page in headless Chrome with ?selftest=1: the page then uses the
browser's private test storage (OPFS) instead of a folder picker, so every
step can run without a person. Covers the planned path, a reload (access
log), wrong orders (buttons before a folder is picked) and seeded random
button sequences, in portrait and landscape.

Usage:  python3 tests/check_selftest.py [path-to-chrome]
Output: tests/out/ (screenshots, report text); exit code 0 = all checks passed.
"""
import base64, io, json, math, os, random, socket, struct, sys, threading, time, wave
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
OUT = ROOT / "tests" / "out"
CHROME = sys.argv[1] if len(sys.argv) > 1 else "/usr/bin/google-chrome"
ARGS = ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run",
        "--disable-component-update", "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
FAILS = []


def check(cond, text):
    print(("  ok   " if cond else "  FAIL ") + text)
    if not cond:
        FAILS.append(text)


# ---------- sample files (synthetic, no real photos) ----------
def jpeg(w, h, seed):
    rnd = random.Random(seed)
    im = Image.new("RGB", (w, h), (rnd.randrange(60, 200), rnd.randrange(60, 200), rnd.randrange(60, 200)))
    d = ImageDraw.Draw(im)
    for _ in range(12):
        x, y = rnd.randrange(w), rnd.randrange(h)
        r = rnd.randrange(w // 20, w // 5)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(rnd.randrange(256), rnd.randrange(256), rnd.randrange(256)))
    b = io.BytesIO(); im.save(b, "JPEG", quality=85); return b.getvalue()


def png(w, h, seed):
    im = Image.new("RGB", (w, h), (seed * 40 % 255, 120, 160))
    b = io.BytesIO(); im.save(b, "PNG"); return b.getvalue()


def wav(seconds=3, rate=22050):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / rate))) for i in range(seconds * rate)))
    return b.getvalue()


def sample_files():
    f = {}
    for i in range(14):
        f[f"IMG_{i + 1:04d}.JPG"] = jpeg(1600, 1067, i)
    f["IMG_BIG_6000x4000.jpg"] = jpeg(6000, 4000, 99)
    f["scan-1.png"] = png(1200, 900, 1)
    f["scan-2.png"] = png(900, 1200, 2)
    f["zz-broken.jpg"] = os.urandom(5000)
    f["IMG_0100.HEIC"] = os.urandom(3000)
    f["IMG_0101.CR2"] = os.urandom(3000)
    f["VID_0001.mp4"] = os.urandom(3000)
    f["notes.txt"] = b"hello"
    f["Musik/test-tone.wav"] = wav()
    for i in range(3):
        f[f"2019/05/IMG_2019_{i:02d}.jpg"] = jpeg(800, 600, 50 + i)
    return f


EXPECT_TOP_FILES = 22      # 14 + big + 2 png + broken + heic + cr2 + mp4 + txt
EXPECT_ALL_FILES = 26      # + wav + 3 in 2019/05


def populate(page, files):
    payload = {k: base64.b64encode(v).decode() for k, v in files.items()}
    page.evaluate("""async (files) => {
      const root = await navigator.storage.getDirectory();
      for (const [path, b64] of Object.entries(files)) {
        const parts = path.split('/'); let d = root;
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
        const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
        const w = await fh.createWritable(); await w.write(bin); await w.close();
      }
    }""", payload)


# ---------- helpers on the page ----------
def wait_idle(page, timeout=60000):
    page.wait_for_function("() => busy === false", timeout=timeout)
    page.wait_for_timeout(120)


def click(page, act, scope=None):
    sel = (f"#{scope} " if scope else "") + f"button[data-act={act}]"
    page.locator(sel).first.click()
    page.wait_for_timeout(60)


def record(page, ms):
    click(page, "voice")
    page.wait_for_function("() => recState && recState.ready", timeout=15000)
    page.wait_for_timeout(ms)
    click(page, "voice")
    wait_idle(page, 20000)


def badge(page, sid):
    return page.locator(f"#{sid} .badge").inner_text()


def lines(page, sid):
    return page.locator(f"#{sid} .out").inner_text()


def page_errors(page):
    return page.evaluate("() => pageErrors.slice()")


def invariants(page, where):
    errs = page_errors(page)
    check(not errs, f"{where}: no page errors {errs[:2] if errs else ''}")
    st = page.evaluate("""() => ({
      busy,
      disabled: [...document.querySelectorAll('button[data-act]')].filter(b => !b.dataset.always && b.disabled).length,
      badges: [...document.querySelectorAll('.badge')].map(b => b.textContent),
      report: document.getElementById('report').value.startsWith('FOTOSORTING TABLET CHECK')
    })""")
    check(st["busy"] is False and st["disabled"] == 0, f"{where}: no button left disabled when idle")
    allowed = {"not run", "OK", "check", "problem", "running…", "for Claude"}
    check(all(b in allowed for b in st["badges"]), f"{where}: badges valid {st['badges']}")
    check(st["report"], f"{where}: report text present")


# ---------- server ----------
def serve():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = partial(Quiet, directory=str(SITE))
    httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{port}/check/index.html?selftest=1"


def new_page(browser, url, landscape=False):
    vp = {"width": 1280, "height": 800} if landscape else {"width": 800, "height": 1280}
    ctx = browser.new_context(viewport=vp, device_scale_factor=2, has_touch=True, is_mobile=True)
    ctx.grant_permissions(["microphone", "clipboard-read", "clipboard-write"], origin=url.split("/check")[0])
    page = ctx.new_page()
    page.goto(url)
    page.wait_for_function("() => document.getElementById('devline').textContent.indexOf('Reading') < 0")
    wait_idle(page)
    return ctx, page


def planned_path(browser, url):
    print("PLANNED PATH (portrait)")
    ctx, page = new_page(browser, url)
    invariants(page, "start")
    click(page, "count"); wait_idle(page)
    check("Pick a folder first" in lines(page, "s2") and badge(page, "s2") == "not run", "count before pick: plain note, not an error")
    populate(page, sample_files())
    click(page, "pick"); wait_idle(page)
    check(badge(page, "s1") == "OK" and "picked" in lines(page, "s1"), "1 pick folder")
    click(page, "count"); wait_idle(page)
    t = lines(page, "s2")
    check(f"This folder: {EXPECT_TOP_FILES} files, 2 folders" in t, f"2 count top level ({t.splitlines()[0] if t else ''})")
    check("1 HEIC, 1 RAW" in t and "1 video" in t, "2 types classified")
    click(page, "countAll"); wait_idle(page)
    t = lines(page, "s2")
    check(f"With all subfolders" in t and f": {EXPECT_ALL_FILES} files" in t, "2 count with subfolders")
    click(page, "photo"); wait_idle(page)
    t = lines(page, "s3")
    check(("px" in t and badge(page, "s3") == "OK") or ("could not be opened" in t and badge(page, "s3") == "check"), f"3 show photo ({badge(page, 's3')})")
    for _ in range(3):
        click(page, "next"); wait_idle(page)
    click(page, "time10"); wait_idle(page)
    t = lines(page, "s3")
    check("full decode avg" in t and "Thumbnail 400 px" in t, "3 time 10 photos")
    click(page, "write"); wait_idle(page)
    t = lines(page, "s4")
    check(badge(page, "s4") == "OK" and t.count("identical") == 2 and "shorter text: OK" in t, "4 write and read back")
    record(page, 2500)
    t = lines(page, "s5")
    check("Voice, filters off:" in t and "Saved as fotosorting-check/voice-" in t and "filters-off.webm" in t and "size checked" in t, "5 voice (filters off) recorded and saved")
    check("echo cancellation off" in t and "shorter than the time recorded" not in t, "5 filters off applied, playable length complete")
    check(page.locator("#c5voice").is_visible(), "5 rating question shown")
    click(page, "voiceGood"); page.wait_for_timeout(100)
    check("Your rating, filters off: sounds good." in lines(page, "s5"), "5 rating recorded")
    page.select_option("#vfilter", "on")
    record(page, 1500)
    t = lines(page, "s5")
    check("Voice, filters on:" in t and "echo cancellation on" in t, "5 voice (filters on) recorded")
    click(page, "voicePoor"); page.wait_for_timeout(100)
    check("Your rating, filters on: sounds POOR." in lines(page, "s5") and badge(page, "s5") == "check", "5 poor rating marks the step for checking")
    click(page, "music"); wait_idle(page, 20000)
    t = lines(page, "s5")
    check("Music: “Musik/test-tone.wav”" in t and "3 s long" in t, f"5 music found and playing")
    click(page, "musicNo"); page.wait_for_timeout(100)
    check("You did NOT hear the music." in lines(page, "s5") and badge(page, "s5") == "check", "5 'No' answer marks the step for checking")
    click(page, "musicStop")
    click(page, "fullscreen"); wait_idle(page, 20000)
    print("     fullscreen in headless:", lines(page, "s6").replace("\n", " | ")[:160])
    click(page, "wake"); wait_idle(page)
    print("     wake lock in headless:", lines(page, "s6").replace("\n", " | ")[:160])
    page.select_option("#nfiles", "500")
    click(page, "many"); wait_idle(page, 120000)
    t = lines(page, "s8")
    check("Wrote 500 of 500" in t and "Counted that folder: 500 entries" in t and "at random: OK" in t, "8 many files (500)")
    click(page, "big"); wait_idle(page)
    check("Big folder" in lines(page, "s8"), "8 count a big folder")
    click(page, "copy"); page.wait_for_timeout(300)
    clip = page.evaluate("() => navigator.clipboard.readText()")
    check(clip.startswith("FOTOSORTING TABLET CHECK v2"), "9 copy report to clipboard")
    click(page, "share"); page.wait_for_timeout(300)
    check(page.locator("#p9").inner_text() != "", "9 share answers (" + page.locator("#p9").inner_text()[:50] + ")")
    # simulate the state after a restart: Chrome answers "prompt" until the person taps Allow
    page.evaluate("""() => { let ok = false;
      FileSystemHandle.prototype.queryPermission = async function () { return ok ? 'granted' : 'prompt'; };
      FileSystemHandle.prototype.requestPermission = async function () { ok = true; return 'granted'; }; }""")
    click(page, "saveReport"); page.wait_for_timeout(800)
    check("Saved as “report.txt”" in page.locator("#p9").inner_text(), "9 save report asks for permission first, then saves report.txt")
    check("restore tap · access: granted" in page.locator("#accessLog").inner_text(), "7 the permission request is logged")
    head = page.evaluate("async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('report.txt')).getFile()).text()")
    check(head.startswith("FOTOSORTING TABLET CHECK v2"), "9 report.txt holds the report")
    invariants(page, "after planned path")
    OUT.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(OUT / "portrait-after-run.png"), full_page=True)
    print("RELOAD (access log)")
    page.reload()
    page.wait_for_function("() => document.getElementById('devline').textContent.indexOf('Reading') < 0")
    wait_idle(page)
    log = page.locator("#accessLog").inner_text()
    last = log.strip().splitlines()[-1]
    check("opened · access: granted · read: ok" in last, f"7 reopened with access ({last[-60:]})")
    check(badge(page, "s7") == "OK" and badge(page, "s1") == "OK", "7 access kept after reload")
    click(page, "checkNow"); wait_idle(page)
    check("check now · access: granted · read: ok" in page.locator("#accessLog").inner_text(), "7 check access now")
    check("identical" in lines(page, "s4") and "last result" in page.locator("#report").input_value(), "results kept after reload")
    click(page, "count"); wait_idle(page)
    check(f"{EXPECT_TOP_FILES + 1} files, 3 folders" in lines(page, "s2"), "2 after reload: counts include report.txt and the test folder")
    report = page.locator("#report").input_value()
    (OUT / "report-selftest.txt").write_text(report, encoding="utf-8")
    invariants(page, "after reload")
    page.once("dialog", lambda d: d.accept())
    click(page, "clear"); page.wait_for_timeout(500)
    check(badge(page, "s4") == "not run" and "Results cleared." in page.locator("#p9").inner_text(), "9 clear results")
    ctx.close()


def stop_test(browser, url):
    print("STOP DURING A LONG RUN")
    ctx, page = new_page(browser, url)
    populate(page, {"a.jpg": jpeg(400, 300, 1)})
    click(page, "pick"); wait_idle(page)
    page.select_option("#nfiles", "10000")
    click(page, "many"); page.wait_for_timeout(1500)
    click(page, "stop", "s8"); wait_idle(page, 60000)
    t = lines(page, "s8")
    check("stopped by you" in t and badge(page, "s8") == "check", f"8 stop works ({t.splitlines()[0][:80] if t else ''})")
    invariants(page, "after stop")
    ctx.close()


def random_runs(browser, url, seeds=(11, 23, 37), n=30):
    acts = ["pick", "count", "countAll", "photo", "next", "time10", "write", "voice", "music", "musicStop",
            "fullscreen", "checkNow", "many", "big", "copy", "saveReport", "stop"]
    for seed in seeds:
        print(f"RANDOM SEQUENCE seed {seed}")
        rnd = random.Random(seed)
        ctx, page = new_page(browser, url, landscape=(seed % 2 == 1))
        populate(page, {k: v for k, v in list(sample_files().items())[:8]} | {"Musik/t.wav": wav(1)})
        page.select_option("#nfiles", "500")
        done = []
        for i in range(n):
            a = rnd.choice(acts)
            done.append(a)
            if a == "stop":
                click(page, "stop", "s2")
            elif a == "voice":
                click(page, "voice"); page.wait_for_timeout(rnd.randrange(200, 1500))
                if page.evaluate("() => !!recState"):
                    page.wait_for_function("() => !recState || recState.ready", timeout=15000)
                    click(page, "voice")
            else:
                click(page, a)
                if a in ("many", "countAll") and rnd.random() < 0.5:
                    page.wait_for_timeout(rnd.randrange(50, 400)); click(page, "stop", "s8")
            wait_idle(page, 120000)
            for q in ("c5voice", "c5music", "c6"):
                if page.locator(f"#{q}").is_visible() and rnd.random() < 0.5:
                    page.locator(f"#{q} button").nth(rnd.randrange(2)).click()
            if page_errors(page):
                break
        invariants(page, f"seed {seed} after {len(done)} actions ({' '.join(done[-5:])})")
        ctx.close()


def main():
    httpd, url = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
        try:
            planned_path(browser, url)
            stop_test(browser, url)
            random_runs(browser, url)
            print("LANDSCAPE SCREENSHOT")
            ctx, page = new_page(browser, url, landscape=True)
            populate(page, {k: v for k, v in list(sample_files().items())[:6]})
            click(page, "pick"); wait_idle(page); click(page, "photo"); wait_idle(page)
            page.screenshot(path=str(OUT / "landscape-photo.png"), full_page=False)
            ctx.close()
        finally:
            browser.close(); httpd.shutdown()
    print(f"\nRESULT: {'ALL CHECKS PASSED' if not FAILS else str(len(FAILS)) + ' FAILED'}")
    for f in FAILS:
        print("  -", f)
    return 0 if not FAILS else 1


if __name__ == "__main__":
    sys.exit(main())
