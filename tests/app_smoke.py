#!/usr/bin/env python3
"""Walk through every page of the app with the sample disk; report console problems and
save screenshots. usage: app_smoke.py <prepared sample disk> <out folder>"""
import os
import shutil
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, "..", "site")
CHROME = "/usr/bin/google-chrome"
ARGS = ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-component-update",
        "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"]


def main():
    src, out = sys.argv[1], sys.argv[2]
    disk = "/tmp/smoke-disk"
    shutil.rmtree(disk, ignore_errors=True)
    shutil.copytree(src, disk)
    os.makedirs(out, exist_ok=True)
    port = 8771
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "devserver.py"), SITE, disk, str(port)])
    time.sleep(0.8)
    problems = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
            for orient, vp in (("landscape", {"width": 1138, "height": 712}), ("portrait", {"width": 712, "height": 1138})):
                ctx = b.new_context(viewport=vp, device_scale_factor=1, has_touch=True)
                pg = ctx.new_page()
                pg.on("console", lambda m: problems.append(f"{orient} console {m.type}: {m.text}") if m.type in ("error", "warning") else None)
                pg.on("pageerror", lambda e: problems.append(f"{orient} pageerror: {e}"))
                base = f"http://127.0.0.1:{port}/app/index.html?disk=/disk/"
                pg.goto(base)
                pg.wait_for_timeout(1500)
                shot = lambda name: pg.screenshot(path=os.path.join(out, f"{orient}-{name}.png"))
                if pg.locator(".welcome input").count():
                    shot("00-welcome")
                    pg.fill(".welcome input", "Erika")
                    pg.click("text=Los geht")
                pg.wait_for_timeout(1200)
                shot("01-home")
                for name, hash_ in (("02-review", "#/durchsehen"), ("03-shelf", "#/regal"), ("04-shows", "#/diashows"),
                                    ("05-years", "#/jahre"), ("06-year", "#/jahr/2011"), ("07-month", "#/monat/2011-10"),
                                    ("08-undated", "#/ohne-platz"), ("09-new", "#/neu"), ("10-settings", "#/einstellungen")):
                    pg.evaluate(f"location.hash = '{hash_}'")
                    pg.wait_for_timeout(1300)
                    shot(name)
                if orient == "landscape":
                    pg.evaluate("location.hash = '#/durchsehen'")
                    pg.wait_for_timeout(800)
                    pg.locator(".tile .c-heart").first.click()
                    pg.locator(".tile .c-out").nth(1).click()
                    pg.wait_for_timeout(300)
                    shot("11-review-marked")
                    pg.locator(".chip.add").first.click()
                    pg.fill(".sheet input", "Meer")
                    pg.click(".sheet >> text=Album anlegen")
                    pg.wait_for_timeout(500)
                    shot("12-review-album")
                    pg.locator(".tile img").nth(2).click()
                    pg.wait_for_timeout(1200)
                    shot("13-big")
                    pg.go_back()
                    pg.wait_for_timeout(400)
                    pg.click("text=Eins nach dem anderen")
                    pg.wait_for_timeout(1000)
                    shot("14-single")
                ctx.close()
            b.close()
    finally:
        srv.terminate()
    print(f"{len(problems)} problems")
    for x in problems[:40]:
        print("  ", x[:300])


if __name__ == "__main__":
    main()
