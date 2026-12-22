#!/usr/bin/env python3
"""The app in its Android mode ("native") with a stand-in for the Android bridge.

The real bridge (android/.../MainActivity.java) cannot run here; this stand-in answers the
same calls (rootInfo, stat, list, read, write, mkdir, pickFolder) through the test server,
so the app's native code path runs for real: picking the disk, reading files through the
file addresses /disk/<path>, the second read path through the bridge, and the reason line.

Scenarios:
  A  file addresses work                       -> welcome, home, pictures; addresses used
  B  file addresses fail (no answer at all)    -> the same, read through the bridge
  C  file addresses answer 503                 -> the same, read through the bridge
  D  addresses and bridge both fail            -> the disk notice with the reason line "Für Marc: ..."
Each of A to C also restarts the app (reload) and expects home without any question.

usage: app_native_mock.py <prepared disk> [out folder for screenshots]"""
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

BRIDGE = r"""
(() => {
  const enc = p => String(p || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  const xhr = (method, url, opt = {}) => {
    const x = new XMLHttpRequest();
    x.open(method, url, false);
    x.setRequestHeader('X-Bridge', '1');
    if (opt.range) x.setRequestHeader('Range', opt.range);
    if (opt.bin) x.overrideMimeType('text/plain; charset=x-user-defined');
    x.send(opt.body || null);
    return x;
  };
  const fail = (name, message) => JSON.stringify({ error: { name, message } });
  const guard = fn => (...a) => { try { return fn(...a); } catch (e) { return fail('NotReadableError', 'bridge: ' + e.message); } };
  window.FotosortingNative = {
    hasAccess: () => localStorage.mockPicked === '1',
    rootInfo: () => JSON.stringify({ ok: localStorage.mockPicked === '1', access: localStorage.mockPicked === '1', name: 'TESTSTICK', tree: 'content://test/tree/1234-ABCD%3A' }),
    pickFolder: cb => setTimeout(() => { localStorage.mockPicked = '1'; window.__fsNativeDone(cb, { ok: true, name: 'TESTSTICK' }); }, 60),
    stat: guard(rel => {
      const x = xhr('GET', '/disk/' + enc(rel) + '?stat=1');
      if (x.status === 404) return JSON.stringify({ exists: false });
      if (x.status !== 200) return fail('NotReadableError', 'stat HTTP ' + x.status);
      const s = JSON.parse(x.responseText);
      return JSON.stringify({ exists: true, dir: s.dir, size: s.size, mtime: s.mtime });
    }),
    list: guard(rel => {
      const x = xhr('GET', '/disk/' + enc(rel) + (enc(rel) ? '/' : '') + '?list=1');
      if (x.status === 404) return fail('NotFoundError', 'not found: ' + rel);
      if (x.status !== 200) return fail('NotReadableError', 'list HTTP ' + x.status);
      return JSON.stringify({ entries: JSON.parse(x.responseText) });
    }),
    read: guard((rel, start, len) => {
      const range = start >= 0 && len >= 0 ? `bytes=${start}-${start + len - 1}` : null;
      const x = xhr('GET', '/disk/' + enc(rel), { range, bin: true });
      if (x.status === 404) return fail('NotFoundError', 'not found: ' + rel);
      if (x.status !== 200 && x.status !== 206) return fail('NotReadableError', 'read HTTP ' + x.status);
      const t = x.responseText; let bin = '';
      for (let i = 0; i < t.length; i++) bin += String.fromCharCode(t.charCodeAt(i) & 0xff);
      window.__bridgeReads = (window.__bridgeReads || 0) + 1;
      return JSON.stringify({ size: bin.length, data: btoa(bin) });
    }),
    mkdir: guard(rel => { const x = xhr('POST', '/disk/' + enc(rel) + '/?mkdir=1'); return x.status < 300 ? '{"ok":true}' : fail('NotAllowedError', 'mkdir HTTP ' + x.status); }),
    createFile: guard(rel => '{"ok":true}'),
    write: guard((rel, b64) => {
      const bin = atob(b64 || ''); const body = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) body[i] = bin.charCodeAt(i);
      const x = xhr('PUT', '/disk/' + enc(rel), { body });
      return x.status < 300 ? JSON.stringify({ ok: true, size: body.length }) : fail('NotAllowedError', 'write HTTP ' + x.status);
    }),
    keepScreenOn: () => {}, setImmersive: () => {}, shareText: () => {}, copyText: () => {},
    appInfo: () => JSON.stringify({ package: 'app.fotosorting', version: 'mock', sdk: 30, model: 'mock' }),
  };
})();
"""


def run(p, port, scenario, out, src):
    shutil.rmtree("/tmp/native-mock-disk", ignore_errors=True)
    shutil.copytree(src, "/tmp/native-mock-disk")
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    ctx = b.new_context(viewport={"width": 1138, "height": 712}, has_touch=True)
    ctx.add_init_script(BRIDGE)
    problems = []

    def route(r):
        bridge = "x-bridge" in {k.lower() for k in r.request.headers}
        if scenario == "A" or (bridge and scenario in "BC"):
            return r.continue_()
        if scenario == "C" and not bridge:
            return r.fulfill(status=503, body="SecurityException: test refusal")
        return r.abort("failed")

    ctx.route("**/disk/**", route)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
    pg.goto(f"http://127.0.0.1:{port}/app/index.html")
    res = {"scenario": scenario}

    def notice_text():
        return pg.evaluate("[...document.querySelectorAll('.notice')].map(n => n.innerText.replace(/\\s+/g, ' ')).join(' | ')")

    pick = pg.locator("button:has-text('Festplatte auswählen')")
    pick.wait_for(timeout=8000)
    pick.click()
    deadline = time.time() + 10
    while time.time() < deadline:
        if pg.locator(".welcome input").count() or "nicht eingesteckt" in notice_text():
            break
        pg.wait_for_timeout(250)
    if scenario == "D":
        pg.wait_for_timeout(2600)   # one more check round of the notice
        res["notice"] = notice_text()[:400]
        res["ok"] = "Für Marc:" in res["notice"] and "bridge:" in res["notice"] and not pg.locator(".welcome input").count()
    else:
        res["welcome"] = bool(pg.locator(".welcome input").count())
        if res["welcome"]:
            pg.fill(".welcome input", "Erika")
            pg.click("text=Los geht")
        pg.wait_for_timeout(1200)
        pg.evaluate("location.hash = '#/monat/2012-06'")
        pg.wait_for_timeout(2500)
        res["pictures"] = pg.evaluate("[...document.querySelectorAll('.tile img')].filter(i => i.complete && i.naturalWidth > 0).length")
        res["notice_after"] = notice_text()[:200]
        st = pg.evaluate("({ via: App.Disk.viaBridge, problem: App.Disk.fetchProblem, last: App.Disk.lastError, reads: window.__bridgeReads || 0 })")
        res.update(st)
        if out:
            pg.screenshot(path=os.path.join(out, f"native-{scenario}-review.png"))
        # restart of the app: the disk stays chosen, no question, home straight away
        pg.reload()
        pg.wait_for_timeout(2500)
        res["restart_pictures"] = pg.evaluate("[...document.querySelectorAll('.tile img')].filter(i => i.complete && i.naturalWidth > 0).length")
        res["restart_home"] = not pg.locator(".welcome input").count() and res["restart_pictures"] >= 4 \
            and not pg.locator("button:has-text('Festplatte auswählen')").count() and "nicht eingesteckt" not in notice_text()
        res["restart_via"] = pg.evaluate("App.Disk.viaBridge")
        # her journey through the same read path: the big picture of the first part
        pg.evaluate("App.Work.setUI({ order: 'new', dayoneSeen: true }); location.hash = '#/etappe'")
        pg.wait_for_timeout(2500)
        res["stage_picture"] = pg.evaluate("[...document.querySelectorAll('.sw-card.cur img.ph')].filter(i => i.complete && i.naturalWidth > 0).length")
        if out:
            pg.screenshot(path=os.path.join(out, f"native-{scenario}-stage.png"))
        expect_bridge = scenario in "BC"
        res["ok"] = res["welcome"] and res["pictures"] >= 4 and not res["notice_after"] and res["via"] == expect_bridge \
            and res["restart_home"] and res["restart_via"] == expect_bridge and res["stage_picture"] == 1
    res["problems"] = problems[:5]
    b.close()
    return res


def main():
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else None
    if out:
        os.makedirs(out, exist_ok=True)
    disk = "/tmp/native-mock-disk"
    shutil.rmtree(disk, ignore_errors=True)
    shutil.copytree(src, disk)
    port = 8773
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "devserver.py"), SITE, disk, str(port)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    bad = 0
    try:
        with sync_playwright() as p:
            for sc in "ABCD":
                r = run(p, port, sc, out, src)
                bad += 0 if r.get("ok") else 1
                print(json.dumps(r, ensure_ascii=False)[:700])
    finally:
        srv.terminate()
    print(f"{bad} scenario(s) failed")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
