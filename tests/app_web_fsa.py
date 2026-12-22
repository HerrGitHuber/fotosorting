#!/usr/bin/env python3
"""The web fallback (Chrome's File System Access): the sample disk is copied into the
browser's private file system, its folder handle is given to the app as "the disk",
and the main pages, a heart, an album, a reload and the saved work are checked.
usage: app_web_fsa.py <prepared sample disk>"""
import os
import shutil
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, "..", "site")
PORT = 8775

COPY_JS = """async () => {
  const root = await navigator.storage.getDirectory();
  async function walk(rel, dir) {
    const r = await fetch('/disk/' + rel.split('/').filter(Boolean).map(encodeURIComponent).join('/') + (rel ? '/' : '') + '?list=1');
    for (const e of await r.json()) {
      const p = rel ? rel + '/' + e.name : e.name;
      if (e.dir) await walk(p, await dir.getDirectoryHandle(e.name, { create: true }));
      else {
        const b = await (await fetch('/disk/' + p.split('/').map(encodeURIComponent).join('/'))).blob();
        const w = await (await dir.getFileHandle(e.name, { create: true })).createWritable();
        await w.write(b); await w.close();
      }
    }
  }
  await walk('', root);
  const db = await new Promise((res, rej) => { const q = indexedDB.open('meine-bilder', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(root, 'disk-handle'); t.oncomplete = res; t.onerror = () => rej(t.error); });
  return 'copied';
}"""


def main():
    src = sys.argv[1]
    disk = "/tmp/fsa-disk"
    shutil.rmtree(disk, ignore_errors=True)
    shutil.copytree(src, disk)
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "devserver.py"), SITE, disk, str(PORT)])
    time.sleep(0.7)
    problems = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=["--no-sandbox"])
            pg = b.new_page(viewport={"width": 1138, "height": 712})
            pg.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
            pg.goto(f"http://127.0.0.1:{PORT}/app/index.html")
            pg.wait_for_timeout(1000)
            print(pg.evaluate(COPY_JS))
            pg.reload()
            pg.wait_for_timeout(2000)
            if pg.locator(".welcome input").count():
                pg.fill(".welcome input", "Erika")
                pg.click("text=Los geht")
            pg.wait_for_timeout(1000)
            mode = pg.evaluate("window.App.Disk.mode")
            items = pg.evaluate("window.App.Cat.items.length")
            print("mode", mode, "items", items)
            pg.evaluate("window.App.Work.setUI({ order: 'old', dayoneSeen: true }); location.hash='#/etappe'")
            pg.wait_for_timeout(1800)
            loaded = pg.evaluate("[...document.querySelectorAll('.sw-card.cur img.ph')].filter(i => i.complete && i.naturalWidth > 0).length")
            print("picture shown", loaded)
            if not loaded:
                problems.append("no picture shown in web mode")
            pg.keyboard.press("ArrowUp")
            pg.wait_for_timeout(600)
            pg.evaluate("location.hash='#/monat/2012-06'")
            pg.wait_for_timeout(1200)
            pg.locator(".tile img").first.click()
            pg.wait_for_timeout(900)
            pg.locator("#layer .chip.add").first.click()
            pg.fill(".sheet input", "Vögel")
            pg.click(".sheet >> text=Album anlegen")
            pg.wait_for_timeout(300)
            pg.evaluate("window.App.Work.flush()")
            pg.wait_for_timeout(800)
            slot = pg.evaluate("""async () => { const r = await navigator.storage.getDirectory();
                const d = await (await r.getDirectoryHandle('Fotosorting-Daten')).getDirectoryHandle('work');
                const out = []; for await (const h of d.values()) out.push(h.name); return out; }""")
            print("work folder on the disk:", slot)
            if not any(s.startswith("slot-") for s in slot):
                problems.append("no work slot written in web mode")
            seq = pg.evaluate("window.App.Work.s.seq")
            pg.reload()
            pg.wait_for_timeout(2500)
            seq2 = pg.evaluate("window.App && window.App.Work ? window.App.Work.s.seq : -1")
            albums = pg.evaluate("window.App.Work.s.albums.map(a => a.name)")
            print("seq before/after reload", seq, seq2, "albums", albums)
            if seq2 != seq or "Vögel" not in albums:
                problems.append("work lost across reload in web mode")
            pg.evaluate("location.hash='#/diashows'")
            pg.wait_for_timeout(500)
            pg.screenshot(path="/tmp/fsa-shows.png")
            b.close()
    finally:
        srv.terminate()
    print(f"{len(problems)} problems", problems[:5])


if __name__ == "__main__":
    main()
