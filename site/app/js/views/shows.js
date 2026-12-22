// Meine Diashows: the list, the editor on one page, and making a new show.
import { h, icon, btn, topbar, toast, ask, askText, sheet, choose } from '../ui.js';
import { Cat, plural } from '../catalog.js';
import { Work, onChange } from '../work.js';
import { albumItems, favItems, eventItems, showItems, pickForShow, visible, byTime } from '../model.js';
import { photoGrid } from '../grid.js';
import { openBig } from '../bigview.js';
import { fill } from '../img.js';
import { go } from '../layers.js';
import { listMusic, musicName, previewTrack, stopPreview } from '../audio.js';
import { play } from '../player.js';

export const LOOKS = [
  { id: 'fade', name: 'Ruhig überblenden', text: 'Ein Bild geht sanft ins nächste über.' },
  { id: 'kenburns', name: 'Langsame Kamerafahrt', text: 'Die Kamera gleitet langsam über jedes Bild.' },
  { id: 'projector', name: 'Wie früher am Projektor', text: 'Dias mit weißem Rahmen, ein leises Klacken.' },
];
export const SPEEDS = [{ id: 'kurz', name: 'Kurz', secs: 4 }, { id: 'mittel', name: 'Mittel', secs: 6 }, { id: 'lang', name: 'Lang', secs: 9 }];
export const lookName = id => (LOOKS.find(l => l.id === id) || LOOKS[1]).name;

let musicCache = null;
async function music() { if (!musicCache) { try { musicCache = await listMusic(); } catch (e) { musicCache = null; return []; } } return musicCache; }
export function forgetMusic() { musicCache = null; }

export async function defaultMusic() {
  const m = await music();
  const own = m.filter(t => !t.path.startsWith('builtin:'));
  return own.length ? [own[0].path] : (m[0] ? [m[0].path] : []);
}

export function dayOneShow() {
  let sh = Work.s.shows.find(s => s.src && s.src.dayone);
  if (!sh) {
    sh = Work.newShow({ title: 'Eine Reise durch deine Bilder', items: Cat.dayone.map(it => it.id), src: { dayone: true }, look: 'kenburns', speed: 'mittel', music: [] });
    defaultMusic().then(mu => Work.updateShow(sh.id, { music: mu }, 'Musik'));
  }
  return sh;
}

export async function newShowFrom(src, items, title) {
  const chosen = pickForShow(items, 80);
  if (!chosen.length) { await ask({ title: 'Noch keine Bilder', text: 'Hier sind noch keine Bilder, aus denen eine Diashow werden kann.', yes: 'Gut', no: null }); return; }
  const sh = Work.newShow({ title: title || 'Meine Diashow', items: chosen.map(it => it.id), src, music: await defaultMusic(), look: 'kenburns', speed: 'mittel' });
  toast(`Diashow „${sh.title}“ angelegt`);
  go(`#/diashow/${encodeURIComponent(sh.id)}`);
}

export function playShow(sid, opt = {}) {
  const sh = Work.show(sid);
  if (!sh) return;
  const its = showItems(sh);
  if (!its.length) return;
  if (sh.src && sh.src.dayone && !Work.s.ui.dayoneSeen) Work.setUI({ dayoneSeen: true });
  play(sh, its, {
    first: opt.first,
    onEnd: () => {
      if (sh.src && sh.src.dayone && !Work.s.ui.dayoneAsked) {
        Work.setUI({ dayoneAsked: true });
        ask({ title: 'Deine erste Diashow ist fertig', text: 'Gefällt sie dir so? Du kannst Bilder herausnehmen, eine andere Musik wählen oder das Aussehen ändern.', yes: 'Etwas ändern', no: 'So ist sie schön' })
          .then(yes => { if (yes) go(`#/diashow/${encodeURIComponent(sid)}`); else go('#/'); });
      }
    },
  });
}

// ------------------------------------------------------------------ the list
export function renderList() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const page = h('div', { class: 'page' });
    page.append(h('div', { class: 'row', style: { marginTop: '16px' } }, btn('Neue Diashow', newShow, { cls: 'primary big', icon: 'plus' })));
    if (!Work.s.shows.length) page.append(h('p', { class: 'muted', style: { marginTop: '20px' } }, 'Noch keine Diashow. Aus deinen Lieblingsbildern, einem Album oder einem Erlebnis wird mit einem Tipp eine.'));
    const list = h('div', { class: 'event-list', style: { marginTop: '18px' } });
    for (const sh of Work.s.shows) {
      const its = showItems(sh);
      const cov = its.find(it => Work.isFav(it.id)) || its[0];
      const im = h('img', { alt: '' });
      if (cov) fill(im, cov, 'small');
      list.append(h('div', { class: 'card show-card', onclick: () => go(`#/diashow/${encodeURIComponent(sh.id)}`) },
        h('div', { class: 'cover' }, cov ? im : null),
        h('div', { class: 'info' }, h('h3', null, sh.title), h('div', { class: 'muted small' }, `${plural(its.length, 'Bild', 'Bilder')} · ${lookName(sh.look)}${sh.music && sh.music.length ? ' · mit Musik' : ''}`)),
        h('button', { class: 'round', type: 'button', 'aria-label': 'Abspielen', onclick: e => { e.stopPropagation(); playShow(sh.id); } }, icon('play'))));
    }
    page.append(list);
    el.replaceChildren(topbar({ back: () => go('#/'), title: 'Meine Diashows' }), page);
  };
  draw();
  const off = onChange(w => { if (w === 'shows' || w === 'undo') draw(); });
  return { el, dispose: off };
}

async function newShow() {
  const opts = [{ label: 'Aus meinen Lieblingsbildern', value: 'fav', icon: 'heart' }];
  if (Work.s.albums.length) opts.push({ label: 'Aus einem Album', value: 'album', icon: 'shelf' });
  if (Work.s.events.length) opts.push({ label: 'Aus einem Erlebnis', value: 'event', icon: 'flag' });
  opts.push({ label: 'Aus einem Jahr', value: 'year', icon: 'calendar' });
  opts.push({ label: 'Aus neuen Bildern', value: 'new', icon: 'newpic' });
  const what = await choose({ title: 'Neue Diashow', text: 'Woraus soll sie werden?', options: opts });
  if (!what) return;
  if (what === 'fav') return newShowFrom({ pile: 'lieblinge' }, favItems(), 'Meine schönsten Bilder');
  if (what === 'album') {
    const aid = await choose({ title: 'Aus welchem Album?', options: Work.s.albums.map(a => ({ label: a.name, value: a.id })) });
    if (aid) return newShowFrom({ album: aid }, albumItems(aid), Work.album(aid).name);
  }
  if (what === 'event') {
    const eid = await choose({ title: 'Aus welchem Erlebnis?', options: Work.s.events.map(e => ({ label: e.name, value: e.id })) });
    if (eid) return newShowFrom({ event: eid }, eventItems(Work.event(eid)), Work.event(eid).name);
  }
  if (what === 'year') {
    const years = [...new Set(Cat.all().filter(it => it.t).map(it => it.t.slice(0, 4)))].sort().reverse();
    const y = await choose({ title: 'Aus welchem Jahr?', options: years.map(y => ({ label: y, value: y })) });
    if (y) return newShowFrom({ year: y }, Cat.all().filter(it => it.t && it.t.startsWith(y)), `Mein Jahr ${y}`);
  }
  if (what === 'new') go('#/neu');
}

// ------------------------------------------------------------------ the editor: everything on one page
export function renderEditor(sid) {
  const el = h('div', { class: 'view' });
  let tracks = null;
  const draw = async () => {
    const sh = Work.show(sid);
    if (!sh) { go('#/diashows'); return; }
    const its = showItems(sh);
    const voices = its.filter(it => Work.voices(it.id).length).length;
    const page = h('div', { class: 'page' });

    page.append(h('div', { class: 'ed-sec row' }, h('div', { style: { flex: 1 } }, h('div', { class: 'muted small' }, 'Titel'), h('h2', null, sh.title)),
      btn('Titel ändern', async () => { const t = await askText({ title: 'Titel der Diashow', value: sh.title, ok: 'Fertig', placeholder: 'zum Beispiel: Augenblicke' }); if (t) { Work.updateShow(sid, { title: t }, 'Titel'); draw(); } }, { icon: 'title' })));

    // pictures
    const tray = h('div', { class: 'tray' });
    its.forEach((it, k) => {
      const im = h('img', { alt: '' });
      fill(im, it, 'small');
      tray.append(h('div', { class: 'tile', onclick: () => pictureMenu(sh, it, k, its) }, im, h('span', { class: 'num' }, k + 1),
        Work.voices(it.id).length ? h('span', { class: 'mic' }, icon('mic')) : null));
    });
    page.append(h('div', { class: 'ed-sec' }, h('h3', null, `Bilder (${its.length})`),
      h('p', { class: 'muted small', style: { marginBottom: '10px' } }, 'Ein Bild antippen, um es zu verschieben oder herauszunehmen.'),
      tray, h('div', { class: 'row', style: { marginTop: '12px' } }, btn('Bilder hinzufügen', () => addPictures(sh).then(draw), { icon: 'plus' }))));

    // music
    const mbox = h('div', { class: 'tracks' }, h('div', { class: 'muted' }, 'Musik wird gesucht …'));
    page.append(h('div', { class: 'ed-sec' }, h('h3', null, 'Musik'), mbox));
    // look
    page.append(h('div', { class: 'ed-sec' }, h('h3', null, 'So soll es aussehen'), h('div', { class: 'looks' }, LOOKS.map(l => lookCard(l, sh, its)))));
    // speed
    page.append(h('div', { class: 'ed-sec' }, h('h3', null, 'Wie lange pro Bild'),
      h('div', { class: 'seg' }, SPEEDS.map(s => h('button', { class: sh.speed === s.id ? 'on' : '', type: 'button', onclick: () => { Work.updateShow(sid, { speed: s.id }, 'Tempo'); draw(); } }, `${s.name} (${s.secs} Sekunden)`)))));
    // voice
    if (voices) {
      page.append(h('div', { class: 'ed-sec card', style: { padding: '16px 18px', display: 'flex', gap: '16px', alignItems: 'center', cursor: 'pointer' },
        onclick: () => { Work.updateShow(sid, { voice: !sh.voice }, 'Diavortrag'); draw(); } },
        h('span', { class: 'check' + (sh.voice ? ' on' : '') }, sh.voice ? icon('check') : null),
        h('div', null, h('h3', null, 'Als Diavortrag mit deiner Stimme'), h('div', { class: 'muted small' }, `${plural(voices, 'Bild hat', 'Bilder haben')} eine Erzählung. Dort hörst du deine Stimme, die Musik wird dabei leiser, und das Bild bleibt so lange stehen, wie du erzählst.`))));
    }
    page.append(h('div', { class: 'row', style: { marginTop: '34px' } }, btn('Diashow entfernen', async () => {
      if (await ask({ title: 'Diashow entfernen?', text: 'Die Bilder selbst bleiben alle erhalten; nur diese Zusammenstellung verschwindet.', yes: 'Entfernen' })) { Work.removeShow(sid); toast('Diashow entfernt'); go('#/diashows'); }
    }, { cls: 'quiet danger' })));

    el.replaceChildren(topbar({ back: () => { stopPreview(); go('#/diashows'); }, title: sh.title, sub: `${plural(its.length, 'Bild', 'Bilder')} · ${lookName(sh.look)}`,
      right: btn('Abspielen', () => { stopPreview(); playShow(sid); }, { cls: 'primary big', icon: 'play', disabled: !its.length }) }), page);

    tracks = await music();
    drawTracks(mbox, sh);
  };
  function drawTracks(mbox, sh) {
    const sel = new Set(sh.music || []);
    const rows = tracks.map(t => {
      const on = sel.has(t.path);
      const play = h('button', { class: 'round', type: 'button', 'aria-label': 'Anhören' }, icon('play'));
      play.onclick = e => {
        e.stopPropagation();
        if (play._on) { stopPreview(); play._on = false; play.replaceChildren(icon('play')); return; }
        for (const b of mbox.querySelectorAll('.round')) { b._on = false; b.replaceChildren(icon('play')); }
        play._on = true; play.replaceChildren(icon('pause'));
        previewTrack(t.path, () => { play._on = false; play.replaceChildren(icon('play')); });
      };
      return h('div', { class: 'card track', onclick: () => {
        const cur = new Set(Work.show(sid).music || []);
        if (cur.has(t.path)) cur.delete(t.path); else cur.add(t.path);
        Work.updateShow(sid, { music: tracks.map(x => x.path).filter(p => cur.has(p)) }, 'Musik');
        drawTracks(mbox, Work.show(sid));
      } }, h('span', { class: 'check' + (on ? ' on' : '') }, on ? icon('check') : null), h('span', { class: 'name' }, t.name), play);
    });
    const own = tracks.filter(t => !t.path.startsWith('builtin:')).length;
    mbox.replaceChildren(h('p', { class: 'muted small' }, sel.size > 1 ? 'Die gewählten Stücke laufen nacheinander und beginnen dann von vorn.' : sel.size ? 'Das Stück läuft so lange wie die Diashow und beginnt bei Bedarf von vorn.' : 'Ohne Musik. Tippe ein Stück an, um es auszuwählen.'), ...rows,
      ...(own ? [] : [h('p', { class: 'muted small' }, 'Eigene Musik: MP3-Dateien in den Ordner „Musik für Diashows“ auf der Festplatte kopieren.')]));
  }
  function lookCard(l, sh, its) {
    const a = its[0], b = its[1] || its[0];
    const pv = h('div', { class: 'pv' });
    if (a) {
      const i1 = h('img', { alt: '' }), i2 = h('img', { alt: '' });
      fill(i1, a, 'small'); fill(i2, b, 'small');
      pv.append(i1, i2);
      i1.animate(previewFrames(l.id, 0), { duration: 6000, iterations: Infinity });
      i2.animate(previewFrames(l.id, 1), { duration: 6000, iterations: Infinity });
    }
    return h('div', { class: 'card look' + (sh.look === l.id ? ' on' : ''), onclick: () => { Work.updateShow(sid, { look: l.id }, 'Aussehen'); draw(); } },
      pv, h('div', { class: 'info' }, l.name, h('div', { class: 'muted small', style: { fontWeight: 400 } }, l.text)));
  }
  draw();
  const off = onChange(w => { if (w === 'undo') draw(); });
  return { el, dispose: () => { off(); stopPreview(); } };
}

function previewFrames(look, k) {
  // two pictures taking turns, three seconds each
  const on = k === 0 ? [1, 1, 0, 0, 1] : [0, 0, 1, 1, 0];
  const offs = [0, 0.42, 0.5, 0.92, 1];
  if (look === 'fade') return offs.map((o, i) => ({ offset: o, opacity: on[i] }));
  if (look === 'kenburns') return offs.map((o, i) => ({ offset: o, opacity: on[i], transform: `scale(${1 + 0.12 * ((k === 0 ? o : (o + 0.5) % 1))})` }));
  return offs.map((o, i) => ({ offset: o, opacity: on[i], transform: on[i] ? 'scale(.84)' : 'scale(.84) translateX(8%)', filter: 'sepia(.15)', boxShadow: '0 0 0 6px #f3efe6' }));
}

async function pictureMenu(sh, it, k, its) {
  const what = await choose({ title: `Bild ${k + 1}`, options: [
    k > 0 ? { label: 'Nach vorne', value: 'up', icon: 'back' } : null,
    k < its.length - 1 ? { label: 'Nach hinten', value: 'down', icon: 'next' } : null,
    k > 0 ? { label: 'An den Anfang', value: 'first', icon: 'up' } : null,
    { label: 'Groß ansehen', value: 'big', icon: 'one' },
    { label: 'Aus der Diashow herausnehmen', value: 'out', icon: 'x' }].filter(Boolean) });
  if (!what) return;
  const ids = sh.items.filter(id => its.some(x => x.id === id));
  const i = ids.indexOf(it.id);
  if (what === 'big') { openBig(it, its); return; }
  if (what === 'out') { ids.splice(i, 1); Work.updateShow(sh.id, { items: ids }, 'Herausgenommen'); toast('Aus der Diashow genommen'); }
  if (what === 'up' && i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; Work.updateShow(sh.id, { items: ids }, 'Verschoben'); }
  if (what === 'down' && i < ids.length - 1) { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; Work.updateShow(sh.id, { items: ids }, 'Verschoben'); }
  if (what === 'first') { ids.splice(i, 1); ids.unshift(it.id); Work.updateShow(sh.id, { items: ids }, 'Verschoben'); }
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

async function addPictures(sh) {
  const opts = [{ label: 'Aus meinen Lieblingsbildern', value: 'fav', icon: 'heart' }];
  for (const a of Work.s.albums) opts.push({ label: `Aus „${a.name}“`, value: 'a:' + a.id, icon: 'shelf' });
  const src = await choose({ title: 'Bilder hinzufügen', text: 'Woher?', options: opts });
  if (!src) return;
  const pool = visible(src === 'fav' ? favItems() : albumItems(src.slice(2))).filter(it => it.kind === 'p' && !sh.items.includes(it.id));
  if (!pool.length) { await ask({ title: 'Schon alle dabei', text: 'Alle Bilder von dort sind schon in der Diashow.', yes: 'Gut', no: null }); return; }
  const picked = new Set();
  const ok = await sheet((box, close) => {
    const count = h('span', { class: 'muted' }, 'Tippe die Bilder an, die dazukommen sollen.');
    const g = photoGrid(pool, { mode: 'pick', picked, stacks: false, target: 120, onOpen: it => {
      if (picked.has(it.id)) picked.delete(it.id); else picked.add(it.id);
      g.update(it.id);
      count.textContent = picked.size ? `${plural(picked.size, 'Bild', 'Bilder')} gewählt` : 'Tippe die Bilder an, die dazukommen sollen.';
    } });
    box.style.width = 'min(1000px, 100%)';
    box.append(h('h2', null, 'Bilder hinzufügen'), count, g,
      h('div', { class: 'row end' }, btn('Abbrechen', () => close(false), { cls: 'quiet' }), btn('Hinzufügen', () => close(true), { cls: 'primary' })));
  });
  if (!ok || !picked.size) return;
  const add = pool.filter(it => picked.has(it.id));
  Work.updateShow(sh.id, { items: sh.items.concat(add.map(it => it.id)) }, 'Bilder hinzugefügt');
  toast(`${plural(add.length, 'Bild', 'Bilder')} hinzugefügt`);
}
