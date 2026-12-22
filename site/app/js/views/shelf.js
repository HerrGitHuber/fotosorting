// Mein Regal: her albums and the piles that are always there.
import { h, icon, btn, topbar, toast, ask, askText, sheet, choose } from '../ui.js';
import { Cat, plural } from '../catalog.js';
import { Work, COLORS, onChange } from '../work.js';
import { albumItems, favItems, outItems, unsortedItems, undatedItems, albumCount, visible, eventItems } from '../model.js';
import { photoGrid } from '../grid.js';
import { openBig } from '../bigview.js';
import { fill } from '../img.js';
import { go } from '../layers.js';
import { newShowFrom } from './shows.js';

const PILES = {
  lieblinge: { title: 'Lieblingsbilder', color: '#d6453d', icon: 'heart', items: favItems, sub: 'deine schönsten Bilder' },
  offen: { title: 'Noch in keinem Album', color: '#8a8378', icon: 'stack', items: unsortedItems, sub: 'angesehen und behalten' },
  aussortiert: { title: 'Weggelegt', color: '#5c574f', icon: 'x', items: outItems, sub: 'nichts davon ist gelöscht' },
};

function coverOf(items) {
  return items.find(it => Work.isFav(it.id) && !(it.flags & 32)) || items.find(it => !(it.flags & 32)) || null;
}

function card({ title, sub, color, items, onclick, pileIcon }) {
  const cov = coverOf(items);
  const im = cov ? h('img', { alt: '' }) : null;
  if (im) fill(im, cov, 'small');
  return h('div', { class: 'card album-card' + (pileIcon && !cov ? ' pile' : ''), style: { '--c': color }, onclick },
    h('div', { class: 'cover', style: { background: cov ? '#e7e1d4' : color } }, im || (pileIcon ? icon(pileIcon) : null)),
    h('div', { class: 'spine' }),
    h('div', { class: 'info' }, h('h3', null, title), h('div', { class: 'muted small' }, sub)));
}

export function render() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const page = h('div', { class: 'page' });
    const albums = [...Work.s.albums].sort((a, b) => a.name.localeCompare(b.name, 'de'));
    page.append(h('div', { class: 'shelf' },
      albums.map(a => { const its = albumItems(a.id); return card({ title: a.name, sub: plural(its.length, 'Bild', 'Bilder'), color: a.color, items: its, onclick: () => go(`#/album/${encodeURIComponent(a.id)}`) }); }),
      h('div', { class: 'card album-card', style: { borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', minHeight: '210px', color: 'var(--accent)' }, onclick: newAlbum },
        icon('plus'), h('div', { style: { fontWeight: 600, marginTop: '8px' } }, albums.length ? 'Neues Album' : 'Erstes Album anlegen'))));
    if (!albums.length) page.prepend(h('p', { class: 'muted', style: { marginTop: '16px' } }, 'Ein Album entsteht mit einem Tipp, wenn du ein Bild groß ansiehst. Ein Bild darf in mehreren Alben liegen; die farbigen Punkte zeigen, wo.'));
    page.append(h('h2', { class: 'section-title' }, 'Immer da'));
    const undated = undatedItems();
    page.append(h('div', { class: 'shelf' },
      Object.entries(PILES).map(([k, p]) => { const its = p.items(); return card({ title: p.title, sub: its.length ? plural(its.length, 'Bild', 'Bilder') : p.sub, color: p.color, items: its, pileIcon: p.icon, onclick: () => go(`#/stapel/${k}`) }); }),
      undated.length ? card({ title: 'Ohne festen Platz', sub: plural(undated.length, 'Bild', 'Bilder') + ' ohne Datum', color: '#9c8b6e', items: undated, pileIcon: 'calendar', onclick: () => go('#/ohne-platz') }) : null));
    if (Work.s.events.length) {
      page.append(h('h2', { class: 'section-title' }, 'Erlebnisse'));
      page.append(h('div', { class: 'shelf' }, Work.s.events.map(e => { const its = eventItems(e); return card({ title: e.name, sub: plural(its.length, 'Bild', 'Bilder'), color: e.color, items: its, pileIcon: 'flag', onclick: () => go(`#/erlebnis/${encodeURIComponent(e.id)}`) }); })));
    }
    el.replaceChildren(topbar({ back: () => go('#/mehr'), title: 'Mein Regal', sub: 'Alben, Lieblingsbilder und was beiseitegelegt ist' }), page);
  };
  async function newAlbum() {
    const name = await askText({ title: 'Neues Album', text: 'Wie soll das Album heißen?', placeholder: 'zum Beispiel: Vögel', ok: 'Album anlegen' });
    if (!name) return;
    const a = Work.newAlbum(name, []);
    toast(`Album „${a.name}“ angelegt`);
    draw();
  }
  draw();
  const off = onChange(w => { if (w === 'albums' || w === 'undo' || w === 'events') draw(); });
  return { el, dispose: off };
}

export function renderAlbum(aid) {
  const el = h('div', { class: 'view' });
  let grid = null;
  const draw = () => {
    const a = Work.album(aid);
    if (!a) { go('#/regal'); return; }
    const its = albumItems(aid);
    const vis = visible(its);
    if (grid) grid.dispose();
    grid = photoGrid(vis, { mode: 'browse', onOpen: (it, list) => openBig(it, list, { onChange: () => draw() }) });
    const tools = h('div', { class: 'row', style: { marginTop: '16px' } },
      btn('Diashow daraus machen', () => newShowFrom({ album: aid }, its, a.name), { cls: 'primary', icon: 'shows', disabled: !its.length }),
      btn('Umbenennen', async () => { const n = await askText({ title: 'Album umbenennen', value: a.name, ok: 'Fertig' }); if (n) { Work.renameAlbum(aid, n); toast('Umbenannt'); draw(); } }, { icon: 'title' }),
      btn('Farbe ändern', async () => { const c = await pickColor(a.color); if (c) { Work.colorAlbum(aid, c); draw(); } }),
      btn('Mehr …', async () => {
        const what = await choose({ title: a.name, options: [
          { label: 'Mit anderem Album zusammenlegen', value: 'merge', icon: 'stack' },
          { label: 'Album auflösen', value: 'dissolve', icon: 'x' }] });
        if (what === 'merge') {
          const others = Work.s.albums.filter(x => x.id !== aid);
          if (!others.length) { await ask({ title: 'Zusammenlegen', text: 'Es gibt noch kein zweites Album.', yes: 'Gut', no: null }); return; }
          const into = await choose({ title: `„${a.name}“ zusammenlegen mit …`, text: 'Alle Bilder kommen in das gewählte Album; dieses Album verschwindet danach aus dem Regal.', options: others.map(o => ({ label: o.name, value: o.id })) });
          if (!into) return;
          Work.mergeAlbums(aid, into);
          toast('Zusammengelegt');
          go(`#/album/${encodeURIComponent(into)}`);
        } else if (what === 'dissolve') {
          const n = its.length;
          const ok = await ask({ title: `Album „${a.name}“ auflösen?`, text: `Die ${plural(n, 'Bild', 'Bilder')} bleiben alle erhalten. Bilder, die in keinem anderen Album liegen, kommen zurück zu „Noch in keinem Album“.`, yes: 'Auflösen' });
          if (!ok) return;
          Work.dissolveAlbum(aid);
          toast('Album aufgelöst');
          go('#/regal');
        }
      }));
    el.replaceChildren(topbar({ back: () => go('#/regal'), title: a.name, sub: plural(its.length, 'Bild', 'Bilder'), right: h('i', { class: 'dot', style: { background: a.color, width: '26px', height: '26px' } }) }),
      h('div', { class: 'page' }, tools, its.length ? grid : h('p', { class: 'muted', style: { marginTop: '20px' } }, 'Noch leer. Ein Bild kommt hinein, wenn du es groß ansiehst und dieses Album antippst.')));
  };
  draw();
  const off = onChange(w => { if (w === 'albums' || w === 'undo') draw(); });
  return { el, dispose: () => { off(); if (grid) grid.dispose(); } };
}

export function renderPile(kind) {
  const p = PILES[kind];
  if (!p) { go('#/regal'); return { el: h('div') }; }
  const el = h('div', { class: 'view' });
  let grid = null;
  const draw = () => {
    const its = p.items();
    const vis = kind === 'aussortiert' ? its : visible(its);
    if (grid) grid.dispose();
    grid = photoGrid(vis, { mode: kind === 'aussortiert' ? 'review' : 'browse', stacks: kind !== 'aussortiert',
      onOut: it => { Work.setOut([it.id], !Work.isOut(it.id)); toast(Work.isOut(it.id) ? 'Weggelegt' : 'Zurückgeholt'); draw(); },
      onHeart: it => { Work.setFav([it.id], !Work.isFav(it.id)); draw(); },
      onOpen: (it, list) => openBig(it, list, { onChange: () => draw() }) });
    const tools = kind === 'lieblinge' && its.length ? h('div', { class: 'row', style: { marginTop: '16px' } },
      btn('Diashow daraus machen', () => newShowFrom({ pile: 'lieblinge' }, its, 'Meine schönsten Bilder'), { cls: 'primary', icon: 'shows' })) : null;
    const empty = { lieblinge: 'Noch keine Lieblingsbilder. Mit dem Herz kommt ein Bild hierher.', offen: 'Hier liegen Bilder, die du angesehen, aber noch in kein Album gelegt hast.', aussortiert: 'Nichts weggelegt. Weggelegte Bilder bleiben hier erhalten und lassen sich jederzeit zurückholen.' }[kind];
    el.replaceChildren(topbar({ back: () => go('#/regal'), title: p.title, sub: its.length ? plural(its.length, 'Bild', 'Bilder') : p.sub }),
      h('div', { class: 'page' }, kind === 'aussortiert' && its.length ? h('p', { class: 'muted', style: { marginTop: '14px' } }, 'Nichts davon ist gelöscht. Mit dem Pfeil oben links an einem Bild holst du es zurück.') : null,
        tools, its.length ? grid : h('p', { class: 'muted', style: { marginTop: '20px' } }, empty)));
  };
  draw();
  const off = onChange(w => { if (w === 'undo') draw(); });
  return { el, dispose: () => { off(); if (grid) grid.dispose(); } };
}

export function pickColor(current) {
  return sheet((box, close) => {
    box.append(h('h2', null, 'Farbe wählen'), h('div', { class: 'swatches' }, COLORS.map(c => h('button', { class: 'swatch' + (c === current ? ' on' : ''), type: 'button', style: { background: c }, onclick: () => close(c) }))),
      h('div', { class: 'row end' }, btn('Abbrechen', () => close(null), { cls: 'quiet' })));
  });
}
