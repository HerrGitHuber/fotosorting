// One picture, big: heart, set aside, albums, title, her voice, "Wann war das?".
import { h, icon, btn, sheet, askText, toast } from './ui.js';
import { openLayer } from './layers.js';
import { ready, fill } from './img.js';
import { Disk } from './disk.js';
import { kvGet, kvSet } from './store.js';
import { Cat, photoDateLabel, MONTHS } from './catalog.js';
import { Work } from './work.js';
import { albumBar } from './albumbar.js';
import { seriesOf, repOf } from './model.js';
import { Recorder, playVoice } from './audio.js';

const layerEl = () => document.getElementById('layer');

export function openBig(item, list, opt = {}) {
  list = list && list.length ? list : [item];
  let k = Math.max(0, list.findIndex(x => x.id === item.id));
  const root = h('div', { class: 'notice', style: { display: 'block', padding: 0, overflow: 'hidden' } });
  const view = h('div', { class: 'view fill' });
  root.append(view);
  layerEl().append(root);
  let closed = false;
  const finish = () => { if (closed) return; closed = true; root.remove(); opt.onClose && opt.onClose(); };
  const closeLayer = openLayer(finish);
  const close = () => { closeLayer(); finish(); };

  function render() {
    const it = list[k];
    const fav = Work.isFav(it.id), out = Work.isOut(it.id);
    const s = seriesOf(it);
    const title = Work.title(it.id);
    const voices = Work.voices(it.id);
    const top = h('header', { class: 'top' },
      btn('Fertig', close, { cls: 'quiet back', icon: 'back' }),
      h('div', { class: 'title' }, h('h2', null, title || photoDateLabel(it, Work.guess(it.id))),
        h('div', { class: 'muted' }, title ? photoDateLabel(it, Work.guess(it.id)) : (list.length > 1 ? `Bild ${k + 1} von ${list.length}` : ''))),
      s ? btn(`${s.count} ähnliche`, () => seriesSheet(it).then(changed => { if (changed) { list[k] = repOf(it); render(); opt.onChange && opt.onChange(); } }), { icon: 'stack' }) : null);
    const stage = h('div', { class: 'stage' });
    let media;
    if (it.kind === 'v') {
      media = h('video', { controls: true, playsinline: true, preload: 'metadata' });
      Disk.mediaURL(it.path).then(hd => { media.src = hd.url; media._revoke = hd.revoke; }).catch(() => {});
    } else {
      media = h('img', { alt: '' });
      media.dataset.keep = '1';
      fill(media, it, 'small').then(() => ready(it)).then(url => { if (media.isConnected) media.src = url; }).catch(() => {});
    }
    stage.append(media);
    if (list.length > 1) {
      if (k > 0) stage.append(h('button', { class: 'nav prev', type: 'button', 'aria-label': 'Voriges Bild', onclick: () => go(-1) }, icon('back')));
      if (k < list.length - 1) stage.append(h('button', { class: 'nav next', type: 'button', 'aria-label': 'Nächstes Bild', onclick: () => go(1) }, icon('next')));
      swipe(stage, dir => go(dir));
    }
    const tools = h('div', { class: 'tools' },
      btn(fav ? 'Lieblingsbild' : 'Lieblingsbild', () => { Work.setFav([it.id], !fav); render(); opt.onChange && opt.onChange(it); }, { icon: fav ? 'heart' : 'heartline', cls: fav ? 'fav-on' : '' }),
      btn(out ? 'Zurückholen' : 'Aussortieren', () => { Work.setOut([it.id], !out); toast(out ? 'Zurückgeholt' : 'Aussortiert'); render(); opt.onChange && opt.onChange(it); }, { icon: out ? 'undo' : 'x', cls: out ? 'out-on' : '' }),
      btn(title ? 'Titel ändern' : 'Titel', async () => {
        const t = await askText({ title: 'Titel', text: 'Ein paar Worte zu diesem Bild, wie auf der Rückseite eines Abzugs.', value: title, placeholder: 'zum Beispiel: Abendlicht am See', ok: 'Fertig', max: 120 });
        if (t === null) return;
        Work.setTitle(it.id, t); render(); opt.onChange && opt.onChange(it);
      }, { icon: 'title' }),
      it.kind === 'p' ? btn(voices.length ? 'Erzählung' : 'Erzählen', async () => { await voiceSheet(it); render(); opt.onChange && opt.onChange(it); }, { icon: 'mic' }) : null,
      !it.t ? btn(Work.guess(it.id) ? 'Zeit ändern' : 'Wann war das?', async () => {
        const w = await askWhen(Work.guess(it.id));
        if (w === null) return;
        Work.setGuess([it.id], w || ''); toast(w ? 'Eingetragen' : 'Zeit entfernt'); render(); opt.onChange && opt.onChange(it);
      }, { icon: 'calendar' }) : null);
    const bar = albumBar(() => [it.id], { lead: 'In welchem Album?', onChange: () => opt.onChange && opt.onChange(it) });
    view.replaceChildren(top, h('div', { class: 'bigbody' }, stage,
      h('div', { class: 'side' }, title ? h('div', { class: 'caption', style: { textAlign: 'left' } }, title) : null, tools, bar)));
  }
  function go(d) {
    const n = k + d;
    if (n < 0 || n >= list.length) return;
    k = n;
    render();
    const pre = list[k + d];
    if (pre && pre.kind === 'p') ready(pre).catch(() => {});
  }
  render();
  return close;
}

/** horizontal swipe on an element: cb(-1) for "back", cb(1) for "next" */
export function swipe(el, cb, opt = {}) {
  let x0 = null, y0 = 0, t0 = 0;
  el.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); });
  el.addEventListener('pointerup', e => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    x0 = null;
    if (opt.up && dy < -80 && Math.abs(dy) > Math.abs(dx) * 1.3) { opt.up(); return; }
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.3 && performance.now() - t0 < 900) cb(dx < 0 ? 1 : -1);
  });
  el.addEventListener('pointercancel', () => { x0 = null; });
}

// ------------------------------------------------------------------ similar pictures
export function seriesSheet(it) {
  const s = seriesOf(it);
  if (!s) return Promise.resolve(false);
  const cur = repOf(it);
  return sheet((box, close) => {
    box.append(h('h2', null, 'Ähnliche Bilder'),
      h('p', { class: 'muted' }, 'Tippe das schönste an. Es steht dann für alle; die anderen bleiben dahinter erhalten.'));
    const g = h('div', { class: 'tray', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' } });
    for (const x of s.items) {
      const im = h('img', { alt: '' });
      const t = h('div', { class: 'tile', style: { height: '120px', outline: x === cur ? '4px solid var(--accent)' : 'none' }, onclick: () => {
        Work.s.ui.seriesPick = Object.assign({}, Work.s.ui.seriesPick, { [s.items[0].id]: x.id });
        Work.touch('series');
        close(true);
      } }, im, x === cur ? h('span', { class: 'badge' }, 'gewählt') : null);
      fill(im, x, 'small');
      g.append(t);
    }
    box.append(g, h('div', { class: 'row end' }, btn('Schließen', () => close(false), { cls: 'quiet' })));
  });
}

// ------------------------------------------------------------------ "Wann war das ungefähr?"
export function askWhen(current) {
  return sheet((box, close) => {
    let year = current ? +current.slice(0, 4) : null;
    const now = new Date().getFullYear();
    const render = () => {
      box.replaceChildren();
      if (!year) {
        box.append(h('h2', null, 'Wann war das ungefähr?'), h('p', { class: 'muted' }, 'Zuerst das Jahrzehnt, dann das Jahr. Ungefähr reicht.'));
        const decades = [];
        for (let d = Math.floor(now / 10) * 10; d >= 1950; d -= 10) decades.push(d);
        box.append(h('div', { class: 'grid-buttons' }, decades.map(d => btn(`${d}er`, () => pickYear(d)))));
        box.append(h('div', { class: 'row end' }, current ? btn('Zeit entfernen', () => close(''), { cls: 'quiet' }) : null, btn('Abbrechen', () => close(null), { cls: 'quiet' })));
      } else {
        box.append(h('h2', null, `${year} – und der Monat?`), h('p', { class: 'muted' }, 'Wenn du den Monat nicht weißt, einfach „Nur das Jahr“.'));
        box.append(h('div', { class: 'grid-buttons' }, MONTHS.map((m, i) => btn(m, () => close(`${year}-${String(i + 1).padStart(2, '0')}`)))));
        box.append(h('div', { class: 'row end' }, btn('Anderes Jahr', () => { year = null; render(); }, { cls: 'quiet' }), btn('Nur das Jahr', () => close(String(year)), { cls: 'primary' })));
      }
    };
    const pickYear = d => {
      box.replaceChildren(h('h2', null, `Die ${d}er Jahre`), h('p', { class: 'muted' }, 'Welches Jahr?'));
      const ys = [];
      for (let y = d; y < d + 10 && y <= now; y++) ys.push(y);
      box.append(h('div', { class: 'grid-buttons' }, ys.map(y => btn(String(y), () => { year = y; render(); }))));
      box.append(h('div', { class: 'row end' }, btn('Zurück', () => { year = null; render(); }, { cls: 'quiet' })));
    };
    render();
  });
}

// ------------------------------------------------------------------ "Erzählen": her voice for one picture
export function voiceSheet(it) {
  return sheet((box, close) => {
    let rec = null, timer = null, result = null;
    const level = h('i');
    const clock = h('div', { class: 'clock' }, '0:00');
    const recBtn = h('button', { class: 'recbtn', type: 'button', 'aria-label': 'Aufnehmen' }, icon('mic'));
    const status = h('p', { class: 'muted', style: { textAlign: 'center' } }, 'Tippe auf den roten Knopf und erzähl, was du zu diesem Bild weißt. Tippe noch einmal, wenn du fertig bist.');
    const after = h('div', { class: 'row', style: { justifyContent: 'center' } });
    const existing = Work.voices(it.id);
    const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    if (existing.length) {
      const last = existing[existing.length - 1];
      after.append(btn('Anhören', async () => { try { await playVoice(last.file); } catch (e) { /* */ } }, { icon: 'play' }));
      status.textContent = `Zu diesem Bild gibt es schon eine Erzählung (${fmt(last.secs || 0)}). Eine neue Aufnahme ersetzt sie in der Diashow; die alte bleibt erhalten.`;
    }
    recBtn.onclick = async () => {
      if (!rec) {
        rec = new Recorder();
        try {
          recBtn.classList.add('on');
          status.textContent = 'Einen Moment …';
          await rec.start(v => { level.style.width = Math.round(v * 100) + '%'; });
          status.textContent = 'Ich höre zu. Tippe noch einmal, wenn du fertig bist.';
          timer = setInterval(() => { clock.textContent = fmt(rec ? rec.seconds() : 0); }, 250);
          recBtn.replaceChildren(icon('stop'));
        } catch (e) {
          rec = null; recBtn.classList.remove('on');
          status.textContent = 'Das Mikrofon ist gerade nicht bereit. Bitte erlaube der App das Mikrofon, dann noch einmal tippen.';
        }
        return;
      }
      clearInterval(timer);
      recBtn.classList.remove('on');
      recBtn.replaceChildren(icon('mic'));
      const r = await rec.stop();
      rec = null;
      level.style.width = '0';
      if (!r || r.secs < 0.8) { status.textContent = 'Das war sehr kurz. Noch einmal?'; return; }
      result = r;
      status.textContent = `Aufgenommen: ${fmt(r.secs)}. So klingt es:`;
      const url = URL.createObjectURL(r.blob);
      const au = new Audio(url);
      au.play().catch(() => {});
      after.replaceChildren(
        btn('Noch einmal anhören', () => { au.currentTime = 0; au.play().catch(() => {}); }, { icon: 'play' }),
        btn('Behalten', async () => { au.pause(); await keep(r); URL.revokeObjectURL(url); close(true); }, { cls: 'primary', icon: 'check' }));
    };
    async function keep(r) {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
      const file = `Fotosorting-Daten/voice/${it.id}-${stamp}.${r.ext}`;
      try { await Disk.write(file, r.blob); }
      catch (e) {
        const pend = (await kvGet('voice-pending')) || [];
        pend.push({ file, blob: r.blob });
        await kvSet('voice-pending', pend);
      }
      Work.addVoice(it.id, file, r.playable && isFinite(r.playable) ? r.playable : r.secs);
      toast('Erzählung gespeichert', { undo: false, ms: 2500 });
    }
    box.append(h('h2', null, 'Erzählen'), h('div', { class: 'rec' }, recBtn, h('div', { class: 'level' }, level), clock, status, after),
      h('div', { class: 'row end' }, btn('Schließen', () => { if (rec) rec.cancel(); clearInterval(timer); close(false); }, { cls: 'quiet' })));
  }, { modal: true });
}

/** write recordings that could not reach the disk earlier */
export async function flushPendingVoices() {
  const pend = (await kvGet('voice-pending')) || [];
  if (!pend.length) return;
  const left = [];
  for (const p of pend) { try { await Disk.write(p.file, p.blob); } catch (e) { left.push(p); } }
  await kvSet('voice-pending', left);
}

export { Cat };
