// Neue Bilder: photos copied into the folder "Neue Bilder" on the disk, and a few from the tablet.
// The tablet prepares their previews itself (never moves a file) and keeps them with her work.
import { h, icon, btn, topbar, toast, ask, sheet, notice } from '../ui.js';
import { Disk } from '../disk.js';
import { Cat, plural } from '../catalog.js';
import { Work, onChange } from '../work.js';
import { visible, byTime } from '../model.js';
import { photoGrid } from '../grid.js';
import { albumBar } from '../albumbar.js';
import { openBig } from '../bigview.js';
import { go } from '../layers.js';
import { play } from '../player.js';
import { defaultMusic } from './shows.js';

const DIR = 'Neue Bilder';
const IMG = /\.(jpe?g|png|webp)$/i;
let pending = null;     // files in the folder that are not prepared yet
let tabletPics = [];    // picked from the tablet (only in memory)

export function restore() {
  Cat.setNew((Work.s.newpics || []).map(toItem));
  scan().then(() => Work.touch && window.dispatchEvent(new Event('newpics'))).catch(() => {});
}
function toItem(n) {
  return { id: n.id, path: n.path, t: n.t || '', ts: n.t ? Date.parse(n.t + 'Z') : null, tq: n.t ? 'c' : '', w: n.w, h: n.h, kind: 'p', m: -1, s: -1,
    flags: 0, q: 50, pack: -1, src: 'new', pk: n.pk, so: n.so, sl: n.sl, lo: n.lo, ll: n.ll, size: n.size, y: n.t ? +n.t.slice(0, 4) : 0 };
}
export function newCount() {
  const unseen = (Work.s.newpics || []).filter(n => !Work.isSeen(n.id)).length;
  return unseen + (pending ? pending.length : 0);
}

async function walk(path, depth, out) {
  let entries;
  try { entries = await Disk.list(path); } catch (e) { if (e.name === 'DiskGone') throw e; return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name.startsWith('_')) continue;
    const p = `${path}/${e.name}`;
    if (e.dir) { if (depth < 3) await walk(p, depth + 1, out); }
    else if (IMG.test(e.name)) out.push({ path: p, size: e.size });
  }
  return out;
}
export async function scan() {
  const files = await walk(DIR, 0, []);
  const known = new Set((Work.s.newpics || []).map(n => n.path));
  const skipped = new Set(Work.s.ui.newSkipped || []);
  pending = files.filter(f => !known.has(f.path) && !skipped.has(f.path));
  return pending;
}

// ------------------------------------------------------------------ making previews on the tablet
function exifDate(buf) {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xFFD8) return '';
    let o = 2;
    while (o < Math.min(v.byteLength - 4, 256 * 1024)) {
      const mk = v.getUint16(o), len = v.getUint16(o + 2);
      if (mk === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const u16 = p => v.getUint16(t + p, le), u32 = p => v.getUint32(t + p, le);
        const found = {};
        const ifd = (p, depth) => {
          const n = u16(p);
          for (let i = 0; i < n && i < 300; i++) {
            const e = p + 2 + i * 12, tag = u16(e);
            if ((tag === 0x9003 || tag === 0x0132) && u16(e + 2) === 2) {
              const cnt = u32(e + 4), at = cnt > 4 ? u32(e + 8) : e + 8;
              let s = '';
              for (let k = 0; k < Math.min(cnt, 20); k++) s += String.fromCharCode(v.getUint8(t + at + k));
              found[tag] = s;
            } else if (tag === 0x8769 && depth < 2) ifd(u32(e + 8), depth + 1);
          }
        };
        ifd(u32(4), 0);
        const s = found[0x9003] || found[0x0132] || '';
        const m = s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (!m || +m[1] < 1990 || +m[1] > new Date().getFullYear()) return '';
        return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
      }
      if ((mk & 0xFF00) !== 0xFF00) break;
      o += 2 + len;
    }
  } catch (e) { /* no date */ }
  return '';
}
function nameDate(name) {
  const m = name.match(/(19[89]\d|20[0-4]\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[ _T.-]{1,3}([01]\d|2[0-3])[-_.:]?([0-5]\d)[-_.:]?([0-5]\d))?/);
  if (!m) return '';
  return `${m[1]}-${m[2]}-${m[3]}T${m[4] || '12'}:${m[5] || '00'}:${m[6] || '00'}`;
}
async function sha16(buf) {
  const d = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(d)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
}
async function scaled(bmp, px, q) {
  const k = Math.min(1, px / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), hh = Math.max(1, Math.round(bmp.height * k));
  const c = new OffscreenCanvas(w, hh);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, hh);
  return c.convertToBlob({ type: 'image/jpeg', quality: q });
}
export async function prepareOne(blob, name) {
  const buf = await blob.arrayBuffer();
  const id = await sha16(buf);
  const bmp = await createImageBitmap(new Blob([buf], { type: blob.type || 'image/jpeg' }), { imageOrientation: 'from-image' });
  const small = await scaled(bmp, 640, 0.8);
  const large = Math.max(bmp.width, bmp.height) > 2300 ? await scaled(bmp, 2048, 0.86) : null;
  const out = { id, w: bmp.width, h: bmp.height, t: exifDate(buf) || nameDate(name), small, large, size: blob.size };
  bmp.close && bmp.close();
  return out;
}

async function prepareAll(files, onStep) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  let batch = [], parts = [], off = 0, nPack = 0, done = 0;
  const added = [], skipped = [];
  const flush = async () => {
    if (!batch.length) return;
    const pk = `Fotosorting-Daten/new/${stamp}-${String(++nPack).padStart(2, '0')}.bin`;
    await Disk.write(pk, new Blob(parts, { type: 'application/octet-stream' }));
    for (const b of batch) { b.pk = pk; added.push(b); }
    batch = []; parts = []; off = 0;
  };
  for (const f of files) {
    try {
      const blob = await Disk.blob(f.path);
      const r = await prepareOne(blob, f.path.slice(f.path.lastIndexOf('/') + 1));
      if (Cat.get(r.id)) { skipped.push(f.path); }
      else {
        const e = { id: r.id, path: f.path, t: r.t, w: r.w, h: r.h, size: r.size, so: off, sl: r.small.size, lo: 0, ll: 0 };
        parts.push(r.small); off += r.small.size;
        if (r.large) { e.lo = off; e.ll = r.large.size; parts.push(r.large); off += r.large.size; }
        batch.push(e);
        if (batch.length >= 30 || off > 24e6) await flush();
      }
    } catch (e) {
      if (e && e.name === 'DiskGone') { await flush().catch(() => {}); throw e; }
      skipped.push(f.path);   // a file the tablet cannot read stays where it is, untouched
    }
    onStep(++done);
  }
  await flush();
  return { added, skipped };
}

// ------------------------------------------------------------------ the page
export function render() {
  const el = h('div', { class: 'view' });
  let grid = null;
  const draw = async () => {
    const page = h('div', { class: 'page' });
    el.replaceChildren(topbar({ back: () => go('#/mehr'), title: 'Neue Bilder', sub: 'von der Kamera und vom Tablet' }), page);
    page.append(h('p', { class: 'muted', style: { marginTop: '14px' } }, 'Neue Fotos kommen am Computer in den Ordner „Neue Bilder“ auf der Festplatte. Hier erscheinen sie dann von selbst.'));
    try { await scan(); } catch (e) { if (e.name === 'DiskGone') { window.dispatchEvent(new CustomEvent('disk-gone')); return; } }
    if (pending && pending.length) {
      page.append(h('div', { class: 'card note-card' }, h('div', { style: { flex: 1 } }, h('h3', null, `${plural(pending.length, 'neues Bild', 'neue Bilder')} gefunden`),
        h('div', { class: 'muted small' }, 'Ich schaue sie mir einmal an und bereite sie vor. Das dauert etwa eine Sekunde pro Bild.')),
        btn('Ansehen', () => prepareNow(), { cls: 'primary big', icon: 'next' })));
    }
    const its = Cat.extraNew.slice().sort(byTime).reverse();
    if (its.length) {
      const unseen = its.filter(it => !Work.isSeen(it.id));
      page.append(h('div', { class: 'row', style: { marginTop: '16px' } },
        btn('Diashow daraus machen', () => showFrom(its), { cls: 'primary', icon: 'shows' }),
        unseen.length ? btn('Alle als angesehen markieren', () => { Work.markSeen(unseen.map(it => it.id)); draw(); }, { cls: 'quiet', icon: 'check' }) : null));
      page.append(albumBar(() => its.filter(it => !Work.isOut(it.id)).map(it => it.id), { lead: 'Alle neuen Bilder in ein Album legen:' }));
      if (grid) grid.dispose();
      grid = photoGrid(its, { mode: 'review', onHeart: it => { Work.setFav([it.id], !Work.isFav(it.id)); grid.update(it.id); },
        onOut: it => { const on = !Work.isOut(it.id); Work.setOut([it.id], on); toast(on ? 'Weggelegt' : 'Zurückgeholt'); grid.update(it.id); },
        onOpen: (it, list) => { Work.markSeen([it.id]); openBig(it, list, { onChange: () => grid.refresh() }); } });
      page.append(grid);
    } else if (!pending || !pending.length) {
      page.append(h('p', { class: 'muted', style: { marginTop: '16px' } }, 'Im Moment sind keine neuen Bilder da.'));
    }
    page.append(h('h2', { class: 'section-title' }, 'Ein paar Bilder vom Tablet'),
      h('p', { class: 'muted', style: { margin: '6px 0 12px' } }, 'Fotos, die auf dem Tablet selbst liegen, für eine schnelle Diashow mit Musik.'),
      btn('Bilder auswählen', pickFromTablet, { icon: 'newpic' }));
  };
  async function prepareNow() {
    const files = pending.slice();
    let n = 0;
    const line = h('p', { class: 'muted busy-line' }, `0 von ${files.length}`);
    const close = notice({ title: 'Ich bereite die neuen Bilder vor', text: 'Einen Moment bitte, gleich geht es weiter.', busy: true });
    document.querySelector('.notice:last-child .box').append(line);
    try {
      const r = await prepareAll(files, k => { n = k; line.textContent = `${k} von ${files.length}`; });
      Work.s.newpics = (Work.s.newpics || []).concat(r.added.map(e => ({ id: e.id, path: e.path, t: e.t, w: e.w, h: e.h, size: e.size, pk: e.pk, so: e.so, sl: e.sl, lo: e.lo, ll: e.ll })));
      Work.s.ui.newSkipped = (Work.s.ui.newSkipped || []).concat(r.skipped);
      Work.touch('newpics');
      Cat.setNew(Work.s.newpics.map(toItem));
      close();
      if (r.skipped.length && !r.added.length) await ask({ title: 'Schon alle da', text: 'Diese Bilder sind schon in deiner Sammlung.', yes: 'Gut', no: null });
    } catch (e) {
      close();
      if (e && e.name === 'DiskGone') window.dispatchEvent(new CustomEvent('disk-gone'));
    }
    draw();
  }
  draw();
  const off = onChange(w => { if (w === 'undo' || w === 'albums') draw(); });
  return { el, dispose: () => { off(); if (grid) grid.dispose(); } };
}

async function showFrom(its) {
  const { newShowFrom } = await import('./shows.js');
  newShowFrom({ pile: 'neu' }, its, 'Neue Bilder');
}

// a few pictures from the tablet itself: a quick show, nothing is copied unless she wants it
async function pickFromTablet() {
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
  document.body.append(input);
  const files = await new Promise(res => { input.onchange = () => res([...input.files]); input.click(); setTimeout(() => { if (!input.files || !input.files.length) { /* still waiting */ } }, 1000); });
  input.remove();
  if (!files.length) return;
  const close = notice({ title: 'Einen Moment …', text: 'Ich bereite die Bilder vor.', busy: true });
  for (const p of tabletPics) { URL.revokeObjectURL(p.su); if (p.lu !== p.su) URL.revokeObjectURL(p.lu); }
  tabletPics = [];
  for (const f of files.slice(0, 150)) {
    try {
      const r = await prepareOne(f, f.name);
      const su = URL.createObjectURL(r.small), lu = r.large ? URL.createObjectURL(r.large) : URL.createObjectURL(f);
      tabletPics.push({ id: 'mem-' + r.id, path: f.name, t: r.t, w: r.w, h: r.h, kind: 'p', s: -1, flags: 0, q: 50, src: 'mem', su, lu, file: f });
    } catch (e) { /* a picture the tablet cannot show is left out */ }
  }
  close();
  if (!tabletPics.length) return;
  const music = await defaultMusic();
  const picked = new Set(tabletPics.map(p => p.id));
  const go2 = await sheet((box, done) => {
    const g = photoGrid(tabletPics, { mode: 'pick', picked, stacks: false, target: 130, onOpen: it => { if (picked.has(it.id)) picked.delete(it.id); else picked.add(it.id); g.update(it.id); } });
    box.style.width = 'min(1000px, 100%)';
    box.append(h('h2', null, `${plural(tabletPics.length, 'Bild', 'Bilder')} vom Tablet`),
      h('p', { class: 'muted' }, 'Angetippte Bilder sind dabei. Die Diashow läuft mit Musik.'), g,
      h('div', { class: 'row end' }, btn('Abbrechen', () => done(null), { cls: 'quiet' }),
        Disk.mode !== 'http' ? btn('Auf die Festplatte übernehmen', () => done('copy'), { icon: 'disk' }) : null,
        btn('Diashow abspielen', () => done('play'), { cls: 'primary', icon: 'play' })));
  });
  const chosen = tabletPics.filter(p => picked.has(p.id));
  if (go2 === 'play' && chosen.length) play({ title: 'Meine Bilder', music, look: 'kenburns', speed: 'mittel' }, chosen, {});
  if (go2 === 'copy' && chosen.length) {
    const d = new Date();
    const folder = `${DIR}/Vom Tablet ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const close2 = notice({ title: 'Einen Moment …', text: 'Ich lege die Bilder auf die Festplatte.', busy: true });
    let ok = 0;
    for (const p of chosen) {
      try {
        let name = p.file.name, k = 2;
        while (await Disk.stat(`${folder}/${name}`)) { name = p.file.name.replace(/(\.[^.]+)?$/, ` (${k++})$1`); }
        await Disk.write(`${folder}/${name}`, p.file); ok++;
      } catch (e) { /* */ }
    }
    close2();
    toast(`${plural(ok, 'Bild', 'Bilder')} übernommen`, { undo: false });
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
}
