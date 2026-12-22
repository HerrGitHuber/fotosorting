#!/usr/bin/env python3
"""Seeded random use of the app, like a person who taps anything in any order, goes back,
reloads, and pulls the disk. After every step: no script error, something on screen, her
work consistent; after a reload: nothing lost.
usage: app_random.py <prepared sample disk> [seeds] [steps] [stage]
("stage": she has chosen where to begin and mostly sorts: most jumps go to the stage)"""
import json
import os
import random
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
PORT = 8772
CLICKABLE = ("#layer .bigroot button, #layer .bigroot .chip, #layer .sheet button, #layer .sheet .tile, #layer .notice button, #layer .player button, #layer .side button, "
             "#layer .tools button, #layer .chip, #layer .stage .nav, "
             "#app button, #app .tile, #app .chip, #app .door, #app .album-card, #app .month, #app .event-row, #app .show-card, "
             "#app .track, #app .look, #app .station, #app .main-card, #app .card[role=button], #app .seg button")
ROUTES = ["#/", "#/etappe", "#/mehr", "#/etappe", "#/regal", "#/diashows", "#/jahre", "#/jahr/2011", "#/monat/2004-07", "#/ohne-platz", "#/neu", "#/einstellungen", "#/stapel/lieblinge", "#/stapel/aussortiert"]
STAGE_ROUTES = ["#/etappe"] * 5 + ["#/", "#/mehr", "#/einstellungen"]
FOCUS = sys.argv[4] if len(sys.argv) > 4 else ""
STATE_JS = "JSON.stringify((({ui, seq, ...rest}) => rest)(window.App.Work.s))"
CHECK_JS = r"""() => {
  const W = window.App.Work.s, ids = new Set(W.albums.map(a => a.id));
  const bad = [];
  for (const [id, r] of Object.entries(W.p)) {
    if ((r.f & 1) && (r.f & 2)) bad.push('fav and out: ' + id);
    for (const a of (r.a || [])) if (!ids.has(a)) bad.push('unknown album ' + a + ' at ' + id);
  }
  for (const s of W.shows) for (const id of s.items) if (!window.App.Cat.get(id)) bad.push('show item missing ' + id);
  const st = W.ui.stage, done = W.ui.stages || [];
  if (st) {
    if (!Array.isArray(st.units) || !(st.pos >= 0) || st.pos > st.units.length) bad.push('stage position ' + st.pos + ' of ' + (st.units || []).length);
    else for (const u of st.units) if (!u.ids.every(id => window.App.Cat.get(id))) { bad.push('stage unit missing'); break; }
    if (st.n !== done.length + 1) bad.push('stage number ' + st.n + ' after ' + done.length + ' stages');
  }
  done.forEach((d, i) => { if (d.n !== i + 1) bad.push('finished stage ' + i + ' has number ' + d.n); });
  if (W.ui.stageSize != null && ![20, 40, 60, 80].includes(W.ui.stageSize)) bad.push('stage size ' + W.ui.stageSize);
  for (const sh of document.querySelectorAll('#layer .sheet')) {
    const r = sh.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(40, r.height / 2));
    if (r.width && !sh.contains(el)) bad.push('a sheet is covered by ' + (el ? el.className : 'nothing'));
  }
  const app = document.getElementById('app'), layer = document.getElementById('layer');
  const txt = app.innerText + '\n' + layer.innerText;
  if (/\b(null|undefined|NaN)\b/.test(txt)) bad.push('the screen shows ' + txt.match(/\b(null|undefined|NaN)\b/)[0]);
  const vis = [...document.querySelectorAll('#app, #layer')].map(n => { const c = n.cloneNode(true); c.querySelectorAll('pre').forEach(p => p.remove()); return c.innerText; }).join('\n');
  const work = vis.match(/(etappe|geschafft|erledigt|arbeit|sortier|durchseh|durchgeseh|fortschritt|aufgabe|pflicht)|\d\s?%|\bnoch \d/i);   // pleasure, not work (PHOTOS L-014)
  if (work) bad.push('work word or counter on screen: ' + work[0]);
  const empty = !app.innerText.trim() && !layer.innerText.trim() && !layer.querySelector('.player');
  return { bad, empty, seq: W.seq };
}"""


def run_seed(b, seed, steps, src, log):
    rnd = random.Random(seed)
    disk = f"/tmp/rand-disk-{seed}"
    shutil.rmtree(disk, ignore_errors=True)
    shutil.copytree(src, disk)
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "devserver.py"), SITE, disk, str(PORT)])
    time.sleep(0.7)
    problems = []
    vp = {"width": 1138, "height": 712} if seed % 2 else {"width": 712, "height": 1138}
    ctx = b.new_context(viewport=vp, device_scale_factor=1, has_touch=True)
    pg = ctx.new_page()
    pg.set_default_timeout(4000)
    pg.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
    pg.on("console", lambda m: problems.append(f"console: {m.text}") if m.type == "error" and "404" not in m.text and "503" not in m.text else None)
    pg.on("filechooser", lambda fc: None)
    base = f"http://127.0.0.1:{PORT}/app/index.html?disk=/disk/"
    try:
        pg.goto(base)
        pg.wait_for_timeout(1200)
        if pg.locator(".welcome input").count():
            pg.fill(".welcome input", "Erika")
            pg.click("text=Los geht")
            pg.wait_for_timeout(500)
        if FOCUS == "stage":
            pg.evaluate("window.App.Work.setUI({ order: 'new', dayoneSeen: true })")
            pg.evaluate("location.hash = '#/etappe'")
            pg.wait_for_timeout(600)
        last_seq = 0
        gone = False
        expected = None
        for step in range(steps):
            r = rnd.random()
            what = ""
            try:
                if r < 0.06:
                    what = "back"
                    pg.go_back(timeout=2000)
                elif r < 0.12:
                    what = "route"
                    pg.evaluate(f"location.hash = '{rnd.choice(STAGE_ROUTES if FOCUS == 'stage' else ROUTES)}'")
                elif r < 0.14:
                    what = "reload"
                    pg.evaluate("window.App.Work.flush()")
                    before = pg.evaluate(STATE_JS)
                    pg.reload()
                    pg.wait_for_timeout(1500)
                    after = pg.evaluate(STATE_JS) if pg.evaluate("!!window.App && !!window.App.Work") else None
                    if gone:
                        expected = before   # the app waits for the disk; compare after it is back
                    elif after != before:
                        a, bb = json.loads(before), json.loads(after or "{}")
                        diff = [k for k in set(a) | set(bb) if a.get(k) != bb.get(k)]
                        problems.append(f"step {step}: work changed across reload in {diff}")
                elif r < 0.36 and not gone and pg.locator("#app .sw-card.cur").count() and not pg.locator("#layer .veil, #layer .player, #layer .bigroot").count():
                    dx, dy = rnd.choice([(260, 0), (-260, 0), (0, -260), (60, 10), (-30, 40), (180, -170), (0, 200)])
                    what = f"swipe {dx},{dy}"
                    box = pg.locator("#app .sw-card.cur").bounding_box()
                    if box:
                        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
                        pg.mouse.move(cx, cy)
                        pg.mouse.down()
                        pg.mouse.move(cx + dx, cy + dy, steps=rnd.choice([3, 8, 15]))
                        pg.mouse.up()
                elif r < 0.40 and not gone and pg.locator("#app .sw, #app .j-end").count():
                    what = "key"
                    pg.keyboard.press(rnd.choice(["ArrowRight", "ArrowLeft", "ArrowUp", "Backspace", "Enter"]))
                elif r < 0.16 and not gone:
                    what = "pull the disk"
                    pg.evaluate(f"fetch('/__test/gone/1')")
                    gone = True
                elif r < 0.30 and gone:
                    what = "plug the disk back"
                    pg.evaluate(f"fetch('/__test/gone/0')")
                    gone = False
                    pg.wait_for_timeout(2600)
                    if expected is not None:
                        now = pg.evaluate(STATE_JS)
                        if now != expected:
                            a, bb = json.loads(expected), json.loads(now)
                            problems.append(f"step {step}: work after the disk came back differs in {[k for k in set(a) | set(bb) if a.get(k) != bb.get(k)]}")
                        expected = None
                    if pg.locator("text=Die Festplatte ist nicht eingesteckt").count():
                        problems.append(f"step {step}: disk notice still there after the disk came back")
                else:
                    inputs = pg.locator("#layer .sheet input[type=text], #layer .sheet textarea")
                    if inputs.count() and rnd.random() < 0.7:
                        what = "type"
                        inputs.first.fill(rnd.choice(["Vögel", "Mond", "Urlaub 2024", "Garten", "  ", "Ein sehr langer Name für ein Album mit Umlauten äöü ß"]))
                        prim = pg.locator("#layer .sheet .btn.primary")
                        if prim.count():
                            prim.last.click()
                    else:
                        top = pg.locator("#layer .veil, #layer .notice, #layer .player, #layer .bigroot")
                        els = pg.locator(CLICKABLE.replace("#app ", "#layer #nothing ") if top.count() else CLICKABLE)
                        n = els.count()
                        if n:
                            k = rnd.randrange(n)
                            el = els.nth(k)
                            what = "tap " + ((el.text_content(timeout=1000) or "")[:30].replace("\n", " ") or el.get_attribute("class") or "?")
                            if "Andere Festplatte" in what or "Bilder auswählen" in what:
                                what += " (skipped)"
                            else:
                                el.click(timeout=2000, force=rnd.random() < 0.1)
                pg.wait_for_timeout(rnd.choice([30, 80, 200, 450]))
            except Exception as e:
                if what == "type" and not getattr(run_seed, "_shots", 0):
                    run_seed._shots = 1
                    pg.screenshot(path="/tmp/type-fail.png")
                what += f" [{type(e).__name__}: {str(e).splitlines()[0][:120] if str(e) else ''}]"
            try:
                c = pg.evaluate(CHECK_JS)
            except Exception as e:
                c = {"bad": [f"check failed: {e}"], "empty": False, "seq": last_seq}
            for x in c["bad"]:
                problems.append(f"step {step} after {what}: {x}")
            if c["empty"] and not gone:
                pg.wait_for_timeout(800)
                c2 = pg.evaluate(CHECK_JS)
                if c2["empty"]:
                    problems.append(f"step {step} after {what}: blank screen")
            if c["seq"] < last_seq and expected is None and not gone:
                problems.append(f"step {step} after {what}: seq went back {last_seq} -> {c['seq']}")
            last_seq = c["seq"]
            log.append(f"{seed}:{step} {what}")
        if gone:
            pg.evaluate("fetch('/__test/gone/0')")
            pg.wait_for_timeout(2600)
        # the work must reach the disk (a decision still flying lands about 330 ms after its tap)
        pg.wait_for_timeout(600)
        pg.evaluate("window.App.Work.flush()")
        pg.wait_for_timeout(600)
        mem = json.loads(pg.evaluate("JSON.stringify(window.App.Work.s)"))
        slots = []
        for sl in ("a", "b"):
            p = os.path.join(disk, "Fotosorting-Daten", "work", f"slot-{sl}.json")
            if os.path.exists(p):
                slots.append(json.load(open(p, encoding="utf-8")))
        if mem["seq"] > 0:
            if not slots:
                problems.append("no work slot on the disk")
            else:
                best = max(slots, key=lambda s: s["seq"])
                if best["seq"] != mem["seq"]:
                    problems.append(f"disk slot seq {best['seq']} != tablet seq {mem['seq']}")
    finally:
        ctx.close()
        srv.terminate()
        srv.wait()
    return problems


def main():
    src = sys.argv[1]
    seeds = int(sys.argv[2]) if len(sys.argv) > 2 else 4
    steps = int(sys.argv[3]) if len(sys.argv) > 3 else 120
    total = 0
    log = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
        for seed in range(1, seeds + 1):
            probs = run_seed(b, seed, steps, src, log)
            total += len(probs)
            print(f"seed {seed}: {len(probs)} problems")
            for x in probs[:12]:
                print("   ", x[:260])
        b.close()
    with open("/tmp/app_random_log.txt", "w") as f:
        f.write("\n".join(log))
    print(f"TOTAL {total} problems in {seeds} seeds x {steps} steps (log /tmp/app_random_log.txt)")


if __name__ == "__main__":
    main()
