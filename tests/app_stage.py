#!/usr/bin/env python3
"""The first pass end to end, as she would use it: the welcome, where to begin (newest, oldest, a
year), deciding by buttons, swipes and keys, a swipe that is too short, "Zurück", a reload in the
middle of a stage, the end of a stage (milestone, never a stop), "Weiter" straight into the next
stage, "Pause", the stage size and the order in Einstellungen, a series, the very last picture, and
the work on the disk. Screenshots in landscape and portrait.
usage: app_stage.py <prepared disk> <out folder>"""
import json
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
        "--autoplay-policy=no-user-gesture-required"]
PORT = 8774
FAV, OUT, SEEN = 1, 2, 4

STATE = """async () => {
  const M = await import('/app/js/model.js');
  const W = window.App.Work.s, st = W.ui.stage;
  const flags = id => (W.p[id] ? W.p[id].f : 0);
  const unit = u => u ? { ids: u.ids, rep: M.unitRep(u).id, flags: u.ids.map(flags), t: (window.App.Cat.get(u.ids[0]) || {}).t || '' } : null;
  return { order: W.ui.order || null, size: M.stageSize(), seq: W.seq,
           stage: st ? { n: st.n, pos: st.pos, len: st.units.length, units: st.units.map(u => u.ids[0]), cur: unit(st.units[st.pos]),
                         all: st.units.map(unit) } : null,
           stages: (W.ui.stages || []).map(s => ({ n: s.n, units: s.units, favs: s.favs })),
           seen: M.sortProgress().seen, total: M.sortProgress().total };
}"""
PLAN = "async ([n, order]) => { const M = await import('/app/js/model.js'); return M.planStage(n, order).map(u => u.ids[0]); }"
SCREEN_BAD = r"""() => { const app = document.getElementById('app'), layer = document.getElementById('layer');
  const t = app.innerText + '\n' + layer.innerText;
  const m = t.match(/\b(null|undefined|NaN)\b/); if (m) return m[0];
  const v = [...document.querySelectorAll('#app, #layer')].map(n => { const c = n.cloneNode(true); c.querySelectorAll('pre').forEach(p => p.remove()); return c.innerText; }).join('\\n');
  const w = v.match(/(etappe|geschafft|erledigt|arbeit|sortier|durchseh|durchgeseh|fortschritt|aufgabe|pflicht)|\d\s?%|\bnoch \d/i); return w ? 'work word or counter: ' + w[0] : ''; }"""
# Pleasure, not work (Marc, 22.12.2026; PHOTOS L-014): no word of work, nothing that counts, on any screen


class T:
    def __init__(self, out):
        self.out, self.problems, self.checks = out, [], 0

    def ok(self, cond, text):
        self.checks += 1
        if not cond:
            self.problems.append(text)
            print("  FAIL", text)
        return cond


def main():
    src, out = sys.argv[1], sys.argv[2]
    disk = f"/tmp/stage-disk-{int(time.time())}"
    shutil.copytree(src, disk)
    os.makedirs(out, exist_ok=True)
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "devserver.py"), SITE, disk, str(PORT)])
    time.sleep(0.8)
    t = T(out)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
            ctx = b.new_context(viewport={"width": 1138, "height": 712}, device_scale_factor=1, has_touch=True)
            pg = ctx.new_page()
            pg.set_default_timeout(5000)
            pg.on("console", lambda m: t.problems.append(f"console {m.type}: {m.text}") if m.type == "error" and "404" not in m.text else None)
            pg.on("pageerror", lambda e: t.problems.append(f"pageerror: {e}"))
            run(pg, t, disk)
            ctx.close()
            # portrait on the same disk: the work comes from the disk
            ctx = b.new_context(viewport={"width": 712, "height": 1138}, device_scale_factor=1, has_touch=True)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: t.problems.append(f"portrait pageerror: {e}"))
            portrait(pg, t)
            ctx.close()
            startover(b, t, src)
            b.close()
    finally:
        srv.terminate()
    print(f"{t.checks} checks, {len(t.problems)} problems")
    for x in t.problems[:40]:
        print("  ", x[:300])
    sys.exit(1 if t.problems else 0)


def shot(pg, t, name):
    pg.screenshot(path=os.path.join(t.out, name + ".png"))
    bad = pg.evaluate(SCREEN_BAD)
    t.ok(not bad, f"{name}: the screen shows {bad}")


def state(pg):
    return pg.evaluate(STATE)


def wait_pos(pg, before, ms=2500):
    """wait until the stage has moved on (or ended)"""
    end = time.time() + ms / 1000
    while time.time() < end:
        s = state(pg)
        if not s["stage"] or s["stage"]["pos"] != before:
            return s
        pg.wait_for_timeout(60)
    return state(pg)


def decide_key(pg, key="ArrowRight"):
    s = state(pg)
    pos = s["stage"]["pos"] if s["stage"] else None
    pg.keyboard.press(key)
    pg.wait_for_timeout(380)
    return wait_pos(pg, pos)


def drag(pg, dx, dy, steps=10):
    box = pg.locator(".sw-card.cur").bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    pg.mouse.move(cx, cy)
    pg.mouse.down()
    pg.mouse.move(cx + dx, cy + dy, steps=steps)
    pg.mouse.up()
    pg.wait_for_timeout(420)


def finish_stage(pg, t, limit=200):
    for _ in range(limit):
        if pg.locator(".j-end").count():
            return True
        decide_key(pg)
    return t.ok(pg.locator(".j-end").count() > 0, "the end screen did not come")


def run(pg, t, disk):
    base = f"http://127.0.0.1:{PORT}/app/index.html?disk=/disk/"
    pg.goto(base)
    pg.wait_for_timeout(1500)
    if pg.locator(".welcome input").count():
        pg.fill(".welcome input", "Erika")
        pg.click("text=Los geht")
    pg.wait_for_timeout(900)

    # 1 the welcome show is offered, sorting can start right away
    t.ok(pg.locator("text=Eine Reise durch deine Bilder").count() > 0, "home: no welcome show card")
    shot(pg, t, "L01-home-welcome")
    pg.click("text=Gleich zu deinen Bildern")
    pg.wait_for_timeout(700)

    # 2 where she begins: two tiles, nothing chosen for her
    t.ok(pg.locator("text=Wo soll die Reise beginnen?").count() > 0, "home: no start choice")
    t.ok(state(pg)["order"] is None, "an order was chosen for her")
    tiles = pg.locator(".j-tile").all_inner_texts()
    t.ok(len(tiles) == 2 and "September 2024" in tiles[0] and "Februar 2005" in tiles[1], f"tiles: {tiles}")
    shot(pg, t, "L02-choice")
    pg.click("text=In einem bestimmten Jahr beginnen")
    pg.wait_for_timeout(300)
    t.ok(pg.locator(".j-years button").count() == 20, f"year buttons: {pg.locator('.j-years button').count()}")
    shot(pg, t, "L03-choice-years")
    expected = pg.evaluate(PLAN, [40, "new"])
    pg.click(".j-tile:has-text('Bei den neuesten Bildern')")
    pg.wait_for_timeout(900)

    # 3 the first stage: 40 pictures, the newest first
    s = state(pg)
    t.ok(s["order"] == "new", f"order {s['order']}")
    t.ok(s["stage"] and s["stage"]["n"] == 1 and s["stage"]["len"] == 40, f"stage {s['stage'] and (s['stage']['n'], s['stage']['len'])}")
    t.ok(s["stage"]["units"] == expected, "stage 1 is not the 40 newest units")
    t.ok(s["stage"]["cur"]["t"].startswith("2024-09"), f"first picture {s['stage']['cur']['t']}")
    shot(pg, t, "L04-stage")

    # 4 buttons
    def check_last(kind, s_before, s_after, label):
        u = s_before["stage"]["cur"]
        flags = [state_flags(pg, i) for i in u["ids"]]
        repf = state_flags(pg, u["rep"])
        t.ok(all(f & SEEN for f in flags), f"{label}: not all seen")
        if kind == "keep":
            t.ok(not any(f & (OUT | FAV) for f in flags), f"{label}: keep set other flags {flags}")
        if kind == "fav":
            t.ok(repf & FAV and not repf & OUT, f"{label}: fav flags {repf}")
        if kind == "out":
            t.ok(all(f & OUT for f in flags) and not any(f & FAV for f in flags), f"{label}: out flags {flags}")
        t.ok(s_after["stage"]["pos"] == s_before["stage"]["pos"] + 1, f"{label}: pos {s_before['stage']['pos']} -> {s_after['stage']['pos']}")

    for kind, sel in (("keep", ".sw-b.keep"), ("fav", ".sw-b.fav"), ("out", ".sw-b.out")):
        before = state(pg)
        pg.click(sel)
        after = wait_pos(pg, before["stage"]["pos"])
        check_last(kind, before, after, "button " + kind)

    # 5 swipes, and one that is too short
    for kind, dx, dy in (("keep", 220, 0), ("fav", 0, -220), ("out", -220, 0)):
        before = state(pg)
        drag(pg, dx, dy)
        after = wait_pos(pg, before["stage"]["pos"])
        check_last(kind, before, after, "swipe " + kind)
    before = state(pg)
    drag(pg, 40, 6, steps=12)
    pg.wait_for_timeout(300)
    after = state(pg)
    t.ok(after["stage"]["pos"] == before["stage"]["pos"] and not state_flags(pg, before["stage"]["cur"]["ids"][0]) & SEEN, "a short swipe decided")

    # 6 keys
    for kind, key in (("keep", "ArrowRight"), ("fav", "ArrowUp"), ("out", "ArrowLeft")):
        before = state(pg)
        after = decide_key(pg, key)
        check_last(kind, before, after, "key " + kind)

    # 7 Zurück: Backspace and the button take back the last two decisions
    before = state(pg)
    pg.keyboard.press("Backspace")
    pg.wait_for_timeout(300)
    a1 = state(pg)
    last = before["stage"]["all"][before["stage"]["pos"] - 1]
    t.ok(a1["stage"]["pos"] == before["stage"]["pos"] - 1 and not any(state_flags(pg, i) & (SEEN | OUT) for i in last["ids"]), "Backspace did not take back the last decision")
    pg.click(".sw-undo")
    pg.wait_for_timeout(300)
    a2 = state(pg)
    prev = before["stage"]["all"][before["stage"]["pos"] - 2]
    t.ok(a2["stage"]["pos"] == before["stage"]["pos"] - 2 and not state_flags(pg, prev["rep"]) & (SEEN | FAV), "Zurück did not take back the heart")

    # 8 a reload in the middle of the stage: nothing lost, it goes on exactly there
    pg.evaluate("window.App.Work.flush()")
    mid = state(pg)
    pg.reload()
    pg.wait_for_timeout(1500)
    s = state(pg)
    t.ok(pg.locator(".sw-card.cur").count() == 1 and s["stage"]["pos"] == mid["stage"]["pos"] and s["stage"]["cur"]["ids"] == mid["stage"]["cur"]["ids"],
         "after a reload the stage did not go on at the same picture")
    pg.click(".sw-pause")
    pg.wait_for_timeout(700)
    t.ok(pg.locator("text=Hier geht deine Reise weiter.").count() > 0 and pg.locator(".j-go:has-text('Weiter ansehen')").count() == 1, "home after Pause: not 'Hier geht deine Reise weiter.'")
    shot(pg, t, "L05-home-resume")
    pg.click(".j-go")
    pg.wait_for_timeout(900)
    s = state(pg)
    t.ok(s["stage"]["pos"] == mid["stage"]["pos"] and s["stage"]["cur"]["ids"] == mid["stage"]["cur"]["ids"], "the stage did not resume at the same picture")

    # 9 the end of stage 1: a milestone with her favourites; Zurück there brings the last picture back
    finish_stage(pg, t)
    s = state(pg)
    favs = s["stages"][-1]["favs"] if s["stages"] else -1
    title = pg.locator(".j-end h1").inner_text()
    t.ok((favs == 1 and title == "Ein neues Lieblingsbild") or (favs > 1 and title == f"{favs} neue Lieblingsbilder") or (favs == 0 and pg.locator("text=Diesmal ohne neues Lieblingsbild.").count() == 1), f"end title {title!r} for {favs} favourites")
    t.ok(pg.locator(".j-end .j-mos img").count() >= 1, "end: no pictures")
    rt = pg.locator(".j-end .p-text").inner_text()
    t.ok(rt.startswith("Schon besucht: ") and "2024" in rt and "Lieblingsbild" in rt, f"end: river text {rt!r}")
    t.ok(pg.locator(".j-end button:has-text('Weiter')").count() == 1 and pg.locator(".j-end button:has-text('Pause')").count() == 1, "end: Weiter or Pause missing")
    t.ok(pg.locator("text=Für heute").count() == 0, "end: the patronizing bye text is back")
    shot(pg, t, "L06-end")
    pg.click(".j-end .j-undo")
    pg.wait_for_timeout(400)
    s = state(pg)
    t.ok(s["stage"] and s["stage"]["pos"] == 39 and not s["stages"], f"Zurück on the end screen: stage {s['stage'] and s['stage']['pos']}, stages {len(s['stages'])}")
    decide_key(pg)
    pg.wait_for_timeout(300)
    t.ok(pg.locator(".j-end").count() == 1 and len(state(pg)["stages"]) == 1, "the end did not come again")

    # 10 Weiter: the next stage at once, continuing in her order
    expected2 = pg.evaluate(PLAN, [40, "new"])
    pg.click(".j-end button:has-text('Weiter')")
    pg.wait_for_timeout(700)
    s = state(pg)
    t.ok(s["stage"] and s["stage"]["n"] == 2 and s["stage"]["units"] == expected2, "stage 2 does not continue the order")
    decide_key(pg)
    decide_key(pg, "ArrowUp")

    # 11 Pause: home shows the stage in progress and one light on the path
    pg.click(".sw-pause")
    pg.wait_for_timeout(700)
    t.ok(pg.locator("text=Hier geht deine Reise weiter.").count() > 0, "home after Pause: not 'Hier geht deine Reise weiter.'")
    lit = pg.locator(".j-path .p-done, .j-path .p-part").count()
    t.ok(lit >= 1 and pg.locator(".j-path .p-year.cur").count() == 1, f"time river: {lit} lit years, current year shown {pg.locator('.j-path .p-year.cur').count()}")
    t.ok(pg.locator(".p-text").inner_text().startswith("Schon besucht: 2"), f"river text: {pg.locator('.p-text').inner_text()}")
    shot(pg, t, "L07-home-after-pause")

    # 12 Einstellungen: 20 pictures, the oldest first; the stage in progress ends as it began
    pg.click(".j-more")
    pg.wait_for_timeout(500)
    shot(pg, t, "L08-more")
    pg.click("text=Einstellungen")
    pg.wait_for_timeout(500)
    pg.click(".seg button:text-is('20')")
    pg.wait_for_timeout(200)
    pg.click(".seg button:has-text('Bei den ältesten')")
    pg.wait_for_timeout(300)
    s = state(pg)
    t.ok(s["size"] == 20 and s["order"] == "old", f"settings: size {s['size']} order {s['order']}")
    t.ok(pg.locator("text=kommen noch wie geplant").count() > 0, "settings: no note for the pictures in progress")
    t.ok(pg.locator("text=Probelauf von vorn").count() == 0, "settings: the fresh start is offered on a disk that is not the sample disk")
    shot(pg, t, "L09-settings")
    pg.click(".top .back")
    pg.wait_for_timeout(400)
    t.ok(pg.evaluate("location.hash") == "#/mehr", f"back from Einstellungen goes to {pg.evaluate('location.hash')}")
    pg.evaluate("location.hash = '#/'")
    pg.wait_for_timeout(500)
    pg.click(".j-go")
    pg.wait_for_timeout(700)
    s = state(pg)
    t.ok(s["stage"]["n"] == 2 and s["stage"]["len"] == 40, "stage 2 changed after the settings")
    finish_stage(pg, t)
    expected3 = pg.evaluate(PLAN, [20, "old"])
    t.ok("Als Nächstes" in pg.locator(".j-end").inner_text(), "end: no 'Als Nächstes'")
    pg.click(".j-end button:has-text('Weiter')")
    pg.wait_for_timeout(700)
    s = state(pg)
    t.ok(s["stage"]["n"] == 3 and s["stage"]["len"] == 20 and s["stage"]["units"] == expected3, "stage 3 is not 20 pictures from the oldest")
    t.ok(s["stage"]["cur"]["t"].startswith("2005-02"), f"stage 3 begins at {s['stage']['cur']['t']}")

    # 13 a year: from 2016 on
    pg.click(".sw-pause")
    pg.wait_for_timeout(400)
    pg.evaluate("location.hash = '#/einstellungen'")
    pg.wait_for_timeout(500)
    pg.click(".seg button:has-text('In einem Jahr')")
    pg.wait_for_timeout(400)
    shot(pg, t, "L10-settings-year")
    pg.click(".sheet .btn:has-text('2016')")
    pg.wait_for_timeout(300)
    t.ok(state(pg)["order"] == {"year": 2016}, f"order {state(pg)['order']}")
    pg.evaluate("location.hash = '#/'")
    pg.wait_for_timeout(500)
    pg.click(".j-go")
    pg.wait_for_timeout(600)
    finish_stage(pg, t)
    pg.click(".j-end button:has-text('Weiter')")
    pg.wait_for_timeout(700)
    s = state(pg)
    t.ok(s["stage"]["n"] == 4 and s["stage"]["cur"]["t"].startswith("2016"), f"stage 4 begins at {s['stage']['cur']['t']}")

    # 14 a series: one card, the strip, her pick gets the heart
    for _ in range(40):
        s = state(pg)
        if s["stage"] and len(s["stage"]["cur"]["ids"]) > 1:
            break
        decide_key(pg)
    s = state(pg)
    if t.ok(s["stage"] and len(s["stage"]["cur"]["ids"]) == 6, "no series came up in 2016"):
        shot(pg, t, "L11-series")
        pg.locator(".sw-ths button").nth(3).click()
        pg.wait_for_timeout(300)
        pick = state(pg)["stage"]["cur"]["rep"]
        t.ok(pick == s["stage"]["cur"]["ids"][3], "the pick in the series did not take")
        after = decide_key(pg, "ArrowUp")
        t.ok(state_flags(pg, pick) & FAV and all(state_flags(pg, i) & SEEN for i in s["stage"]["cur"]["ids"]), "the heart did not go to her pick")

    # 15 the very last picture: everything else is looked at
    pg.evaluate("""async () => { const M = await import('/app/js/model.js'); const W = window.App.Work;
      const rest = M.planStage(100000, 'old'); for (const u of rest.slice(0, -3)) W.decideUnit(u.ids, u.ids[0], 'keep'); }""")
    pg.evaluate("location.hash = '#/'")
    pg.wait_for_timeout(600)
    pg.click(".j-go")
    pg.wait_for_timeout(700)
    finish_stage(pg, t)
    t.ok("Durch alle Jahre gereist" in pg.locator(".j-end").inner_text() and pg.locator(".j-end button:has-text('Zur Startseite')").count() == 1, "the last end: no 'Durch alle Jahre gereist'")
    t.ok(pg.locator(".j-end .p-text").inner_text().startswith("Alle Jahre besucht"), f"the last end: river text {pg.locator('.j-end .p-text').inner_text()!r}")
    s = state(pg)
    t.ok(s["seen"] == s["total"], f"seen {s['seen']} of {s['total']}")
    shot(pg, t, "L12-end-all")
    pg.click(".j-end button:has-text('Zur Startseite')")
    pg.wait_for_timeout(600)
    t.ok(pg.locator("text=Durch alle Jahre gereist").count() > 0, "home: not 'Durch alle Jahre gereist'")
    shot(pg, t, "L13-home-all")

    # 16 the work is on the disk
    pg.evaluate("window.App.Work.flush()")
    pg.wait_for_timeout(600)
    mem = pg.evaluate("window.App.Work.s.seq")
    slots = [json.load(open(os.path.join(disk, "Fotosorting-Daten", "work", f"slot-{x}.json"), encoding="utf-8"))["seq"]
             for x in "ab" if os.path.exists(os.path.join(disk, "Fotosorting-Daten", "work", f"slot-{x}.json"))]
    t.ok(slots and max(slots) == mem, f"disk seq {slots} vs tablet {mem}")


def state_flags(pg, pid):
    return pg.evaluate("id => { const r = window.App.Work.s.p[id]; return r ? r.f : 0; }", pid)


def portrait(pg, t):
    base = f"http://127.0.0.1:{PORT}/app/index.html?disk=/disk/"
    pg.goto(base)
    pg.wait_for_timeout(1500)
    # a fresh look at the start: back to an untouched collection in memory only (the disk stays)
    pg.evaluate("""() => { const W = window.App.Work; W.s.p = {}; W.s.ui = { dayoneSeen: true, stageSize: 20 }; W.touch('ui'); }""")
    pg.wait_for_timeout(500)
    shot(pg, t, "P01-choice")
    pg.click(".j-tile:has-text('Bei den neuesten Bildern')")
    pg.wait_for_timeout(900)
    shot(pg, t, "P02-stage")
    for _ in range(3):
        decide_key(pg, "ArrowUp")
    finish_stage(pg, t)
    pg.wait_for_timeout(600)
    shot(pg, t, "P03-end")
    pg.evaluate("location.hash = '#/'")
    pg.wait_for_timeout(700)
    shot(pg, t, "P04-home")


def startover(b, t, src):
    """the sample disk (its id) offers a fresh start for the demo; everything else stays"""
    disk = f"/tmp/startover-disk-{int(time.time())}"
    shutil.copytree(src, disk)
    with open(os.path.join(disk, "Fotosorting-Daten", "disk-id.txt"), "w") as f:
        f.write("91fe90b3-05c7-4516-94cb-886f9e3956dc\n")
    port = PORT + 1
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "devserver.py"), SITE, disk, str(port)])
    time.sleep(0.8)
    try:
        ctx = b.new_context(viewport={"width": 1138, "height": 712}, device_scale_factor=1, has_touch=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: t.problems.append(f"startover pageerror: {e}"))
        pg.goto(f"http://127.0.0.1:{port}/app/index.html?disk=/disk/")
        pg.wait_for_timeout(1500)
        pg.fill(".welcome input", "Erika")
        pg.click("text=Los geht")
        pg.wait_for_timeout(800)
        pg.click("text=Gleich zu deinen Bildern")
        pg.wait_for_timeout(500)
        pg.click(".j-tile:has-text('Bei den ältesten Bildern')")
        pg.wait_for_timeout(800)
        for _ in range(3):
            decide_key(pg, "ArrowUp")
        before = pg.evaluate("window.App.Work.s.seq")
        pg.evaluate("location.hash = '#/einstellungen'")
        pg.wait_for_timeout(600)
        pg.click("text=Probelauf von vorn beginnen")
        pg.wait_for_timeout(300)
        pg.click(".sheet .btn.primary")
        pg.wait_for_timeout(2500)
        t.ok(pg.locator(".welcome input").count() == 1, "after the fresh start: no welcome")
        s = pg.evaluate("window.App.Work.s")
        t.ok(not s["p"] and not s["name"] and not s["ui"] and s["seq"] > before, f"after the fresh start: seq {before} -> {s['seq']}, p {len(s['p'])}")
        slots = [json.load(open(os.path.join(disk, "Fotosorting-Daten", "work", f"slot-{x}.json"), encoding="utf-8"))
                 for x in "ab" if os.path.exists(os.path.join(disk, "Fotosorting-Daten", "work", f"slot-{x}.json"))]
        best = max(slots, key=lambda x: x["seq"]) if slots else None
        t.ok(best and best["seq"] == s["seq"] and not best["body"]["p"], "the fresh start is not on the disk")
        ctx.close()
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
