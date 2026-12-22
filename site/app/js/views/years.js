// Durch die Jahre: a winding river of years, months, "Ohne festen Platz", and her Erlebnisse.
import { h, icon, btn, topbar, toast, ask, sheet, askText } from '../ui.js';
import { Cat, MONTHS, monthLabel, plural } from '../catalog.js';
import { Work, onChange } from '../work.js';
import { visible, effYM, undatedItems, eventItems, byTime } from '../model.js';
import { photoGrid } from '../grid.js';
import { openBig, askWhen } from '../bigview.js';
import { fill } from '../img.js';
import { go } from '../layers.js';
import { newShowFrom } from './shows.js';

function groups() {
  const byYear = new Map();
  for (const it of Cat.all()) {
    const ym = effYM(it);
    if (!ym) continue;
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    if (!byYear.has(y)) byYear.set(y, new Map());
    const months = byYear.get(y);
    if (!months.has(m)) months.set(m, []);
    months.get(m).push(it);
  }
  return byYear;
}
const yearCount = months => { let n = 0; for (const v of months.values()) n += v.length; return n; };

export function render() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const g = groups();
    const years = [...g.keys()].sort((a, b) => a - b);
    const page = h('div', { class: 'page' });
    page.append(h('p', { class: 'muted', style: { marginTop: '14px' } }, 'Jeder Punkt ist ein Jahr; je größer, desto mehr Bilder. Ein Fähnchen zeigt deine Erlebnisse.'));
    page.append(river(years, g));
    const und = undatedItems();
    page.append(h('div', { class: 'row', style: { marginTop: '18px' } },
      btn('Erlebnis eintragen', () => newEvent(years[years.length - 1]).then(draw), { icon: 'flag' }),
      und.length ? btn(`Ohne festen Platz (${und.length.toLocaleString('de-DE')})`, () => go('#/ohne-platz'), { icon: 'calendar' }) : null));
    if (Work.s.events.length) {
      page.append(h('h2', { class: 'section-title' }, 'Erlebnisse'));
      page.append(h('div', { class: 'event-list' }, [...Work.s.events].sort((a, b) => a.from.localeCompare(b.from)).map(e => eventRow(e))));
    }
    el.replaceChildren(topbar({ back: () => go('#/mehr'), title: 'Durch die Jahre', sub: years.length ? `${years[0]} bis ${years[years.length - 1]}` : '' }), page);
  };
  draw();
  const off = onChange(w => { if (w === 'events' || w === 'undo') draw(); });
  return { el, dispose: off };
}

function eventRow(e) {
  const its = eventItems(e);
  return h('div', { class: 'card event-row', onclick: () => go(`#/erlebnis/${encodeURIComponent(e.id)}`) },
    h('i', { class: 'dot', style: { background: e.color, width: '22px', height: '22px' } }),
    h('div', { style: { flex: 1 } }, h('h3', null, e.name), h('div', { class: 'muted small' }, `${rangeLabel(e.from, e.to)} · ${plural(its.length, 'Bild', 'Bilder')}`)),
    icon('next'));
}

function rangeLabel(from, to) {
  const f = d => `${+d.slice(8, 10)}. ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  if (from === to) return f(from);
  const fm = from.slice(8, 10) === '01', tm = to.slice(8, 10) >= '28';
  if (fm && tm && from.slice(0, 7) === to.slice(0, 7)) return monthLabel(from.slice(0, 7));
  if (fm && tm) return `${MONTHS[+from.slice(5, 7) - 1]} ${from.slice(0, 4)} bis ${MONTHS[+to.slice(5, 7) - 1]} ${to.slice(0, 4)}`;
  return `${f(from)} bis ${f(to)}`;
}

function river(years, g) {
  const box = h('div', { class: 'river' });
  if (!years.length) { box.append(h('p', { class: 'muted' }, 'Noch keine Bilder mit Datum.')); return box; }
  const W = 1000, perRow = Math.max(4, Math.min(8, Math.ceil(years.length / Math.ceil(years.length / 8))));
  const rows = Math.ceil(years.length / perRow);
  const rowH = 190, H = rows * rowH + 40;
  const pts = [];
  years.forEach((y, i) => {
    const r = Math.floor(i / perRow), c = i % perRow;
    const t = (c + 0.5) / perRow;
    const x = 60 + (r % 2 ? 1 - t : t) * (W - 120);
    const yy = 70 + r * rowH + Math.sin(t * Math.PI * 2 + r) * 26;
    pts.push([x, yy, y]);
  });
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const cx = (x0 + x1) / 2;
    if (Math.abs(y1 - y0) > rowH / 2) {
      const side = x1 > W / 2 ? W - 10 : 10;
      d += ` C ${side} ${y0}, ${side} ${y1}, ${x1} ${y1}`;
    } else d += ` C ${cx} ${y0 - 30}, ${cx} ${y1 + 30}, ${x1} ${y1}`;
  }
  const max = Math.max(...years.map(y => yearCount(g.get(y))));
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="${d}" fill="none" stroke="#9fc5d8" stroke-width="22" stroke-linecap="round" opacity=".55"/><path d="${d}" fill="none" stroke="#1f6fb2" stroke-width="5" stroke-linecap="round" opacity=".65"/>`;
  for (const [x, y, yr] of pts) {
    const n = yearCount(g.get(yr));
    const r = 12 + 18 * Math.sqrt(n / max);
    const gEl = document.createElementNS(ns, 'g');
    gEl.setAttribute('class', 'station');
    gEl.innerHTML = `<circle cx="${x}" cy="${y}" r="${r + 10}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" stroke="#1d6b6f" stroke-width="4"/>` +
      `<text x="${x}" y="${y + r + 30}" text-anchor="middle" font-size="27" font-weight="600">${yr}</text>` +
      `<text x="${x}" y="${y + 7}" text-anchor="middle" font-size="17" fill="#1d6b6f" style="font-family:var(--body)">${n > 999 ? Math.round(n / 1000) + 'T' : n}</text>`;
    const evs = Work.s.events.filter(e => +e.from.slice(0, 4) <= yr && +e.to.slice(0, 4) >= yr);
    evs.slice(0, 3).forEach((e, k) => {
      gEl.innerHTML += `<g transform="translate(${x + r - 4 + k * 16}, ${y - r - 34})"><path d="M2 32V2h20l-5 7 5 7H2" fill="${e.color}" stroke="${e.color}" stroke-width="2" stroke-linejoin="round"/></g>`;
    });
    gEl.addEventListener('click', () => go(`#/jahr/${yr}`));
    svg.append(gEl);
  }
  box.append(svg);
  return box;
}

export function renderYear(y) {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const g = groups();
    const months = g.get(y) || new Map();
    const page = h('div', { class: 'page' });
    const all = [...months.values()].flat();
    page.append(h('div', { class: 'row', style: { marginTop: '14px' } },
      btn('Diashow aus diesem Jahr', () => newShowFrom({ year: String(y) }, all, `Mein Jahr ${y}`), { cls: 'primary', icon: 'shows', disabled: !all.length }),
      btn('Erlebnis eintragen', () => newEvent(y).then(draw), { icon: 'flag' })));
    const grid = h('div', { class: 'months' });
    for (let m = 1; m <= 12; m++) {
      const its = months.get(m) || [];
      grid.append(monthBox(MONTHS[m - 1], its, () => go(`#/monat/${y}-${String(m).padStart(2, '0')}`)));
    }
    if (months.get(0)) grid.append(monthBox('Monat unbekannt', months.get(0), () => go(`#/monat/${y}-00`)));
    page.append(grid);
    const evs = Work.s.events.filter(e => +e.from.slice(0, 4) <= y && +e.to.slice(0, 4) >= y);
    if (evs.length) page.append(h('h2', { class: 'section-title' }, 'Erlebnisse'), h('div', { class: 'event-list' }, evs.map(eventRow)));
    el.replaceChildren(topbar({ back: () => go('#/jahre'), title: String(y), sub: plural(all.length, 'Bild', 'Bilder') }), page);
  };
  draw();
  const off = onChange(w => { if (w === 'events' || w === 'undo') draw(); });
  return { el, dispose: off };
}

function monthBox(label, its, onclick) {
  const vis = its.filter(it => !(it.flags & 32) && !Work.isOut(it.id));
  const cov = vis.find(it => Work.isFav(it.id)) || vis.sort((a, b) => b.q - a.q)[0];
  const im = cov ? h('img', { alt: '' }) : null;
  if (im) fill(im, cov, 'small');
  return h('div', { class: 'card month' + (its.length ? '' : ' empty'), onclick: its.length ? onclick : null },
    h('div', { class: 'cover' }, im), h('div', { class: 'info' }, h('b', null, label), h('span', { class: 'muted small' }, its.length ? its.length.toLocaleString('de-DE') : '–')));
}

export function renderMonth(ym) {
  const el = h('div', { class: 'view' });
  let grid = null;
  const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  const draw = () => {
    const its = Cat.all().filter(it => effYM(it) === ym).sort(byTime);
    if (grid) grid.dispose();
    grid = photoGrid(visible(its), { mode: 'browse', onOpen: (it, list) => openBig(it, list, { onChange: () => draw() }) });
    el.replaceChildren(topbar({ back: () => go(`#/jahr/${y}`), title: m ? monthLabel(ym) : `${y}, Monat unbekannt`, sub: plural(its.length, 'Bild', 'Bilder') }),
      h('div', { class: 'page' }, grid));
  };
  draw();
  return { el, dispose: () => grid && grid.dispose() };
}

export function renderUndated() {
  const el = h('div', { class: 'view' });
  let grid = null, picking = false;
  const picked = new Set();
  const draw = () => {
    const its = undatedItems();
    if (grid) grid.dispose();
    grid = photoGrid(its, { mode: picking ? 'pick' : 'browse', picked, stacks: false, onOpen: (it, list) => {
      if (picking) { if (picked.has(it.id)) picked.delete(it.id); else picked.add(it.id); grid.update(it.id); bar(); return; }
      openBig(it, list, { onChange: () => draw() });
    } });
    const actions = h('div', { class: 'row', style: { marginTop: '14px' } });
    const bar = () => {
      // replaceChildren() prints null as the word "null": pass only real buttons
      actions.replaceChildren(...[
        picking ? btn(picked.size ? `Wann war das? (${picked.size})` : 'Bilder antippen …', async () => {
          if (!picked.size) return;
          const w = await askWhen('');
          if (!w) return;
          Work.setGuess([...picked], w);
          toast(`${plural(picked.size, 'Bild', 'Bilder')} eingetragen`);
          picked.clear(); picking = false; draw();
        }, { cls: 'primary', icon: 'calendar', disabled: !picked.size }) : btn('Mehrere auf einmal', () => { picking = true; draw(); }, { icon: 'grid' }),
        picking ? btn('Fertig', () => { picking = false; picked.clear(); draw(); }, { cls: 'quiet' }) : null].filter(Boolean));
    };
    bar();
    el.replaceChildren(topbar({ back: () => history.length > 1 ? history.back() : go('#/jahre'), title: 'Ohne festen Platz', sub: plural(its.length, 'Bild', 'Bilder') + ' ohne sicheres Datum' }),
      h('div', { class: 'page' }, h('p', { class: 'muted', style: { marginTop: '14px' } }, 'Bei diesen Bildern ist nicht sicher, wann sie entstanden sind. Wenn du es ungefähr weißt: Bild antippen und „Wann war das?“. Sonst dürfen sie einfach hier bleiben.'),
        actions, its.length ? grid : h('p', { class: 'muted', style: { marginTop: '18px' } }, 'Alle Bilder haben ihren Platz gefunden.')));
  };
  draw();
  return { el, dispose: () => grid && grid.dispose() };
}

// ------------------------------------------------------------------ Erlebnisse
function dateSelects(defY, defM, defD) {
  const now = new Date().getFullYear();
  const ys = h('select', { class: 'btn', style: { minWidth: '120px' } });
  for (let y = now; y >= 1950; y--) ys.append(h('option', { value: y, selected: y === defY ? true : null }, y));
  const ms = h('select', { class: 'btn' });
  MONTHS.forEach((n, i) => ms.append(h('option', { value: i + 1, selected: i + 1 === defM ? true : null }, n)));
  const ds = h('select', { class: 'btn' });
  ds.append(h('option', { value: 0 }, 'ganzer Monat'));
  for (let d = 1; d <= 31; d++) ds.append(h('option', { value: d, selected: d === defD ? true : null }, `${d}.`));
  return { el: h('div', { class: 'row' }, ds, ms, ys), get: () => ({ y: +ys.value, m: +ms.value, d: +ds.value }) };
}
const pad = n => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export async function newEvent(year, ev) {
  const y = year || new Date().getFullYear();
  const res = await sheet((box, close) => {
    const name = h('input', { type: 'text', placeholder: 'zum Beispiel: Urlaub in Italien', maxlength: 60, value: ev ? ev.name : '' });
    const fy = ev ? +ev.from.slice(0, 4) : y, fm = ev ? +ev.from.slice(5, 7) : 1, fd = ev && ev.from.slice(8, 10) !== '01' ? +ev.from.slice(8, 10) : 0;
    const ty = ev ? +ev.to.slice(0, 4) : y, tm = ev ? +ev.to.slice(5, 7) : 1;
    const td = ev && +ev.to.slice(8, 10) < lastDay(ty, tm) ? +ev.to.slice(8, 10) : 0;
    const from = dateSelects(fy, fm, fd), to = dateSelects(ty, tm, td);
    box.append(h('h2', null, ev ? 'Erlebnis ändern' : 'Erlebnis eintragen'),
      h('p', { class: 'muted' }, 'Ein Urlaub, ein Fest, ein besonderer Tag: Die Bilder aus dieser Zeit sammeln sich dann von selbst.'),
      name, h('div', { class: 'muted', style: { margin: '16px 0 6px' } }, 'Von'), from.el, h('div', { class: 'muted', style: { margin: '14px 0 6px' } }, 'Bis'), to.el,
      h('div', { class: 'row end' }, btn('Abbrechen', () => close(null), { cls: 'quiet' }), btn(ev ? 'Fertig' : 'Eintragen', () => {
        const n = name.value.trim();
        if (!n) { name.focus(); return; }
        const a = from.get(), b = to.get();
        let f = `${a.y}-${pad(a.m)}-${pad(a.d || 1)}`;
        let t = `${b.y}-${pad(b.m)}-${pad(b.d || lastDay(b.y, b.m))}`;
        if (t < f) [f, t] = [`${b.y}-${pad(b.m)}-${pad(b.d || 1)}`, `${a.y}-${pad(a.m)}-${pad(a.d || lastDay(a.y, a.m))}`];
        close({ n, f, t });
      }, { cls: 'primary' })));
  });
  if (!res) return null;
  if (ev) { Work.updateEvent(ev.id, { name: res.n, from: res.f, to: res.t }); toast('Erlebnis geändert'); return ev; }
  const e = Work.newEvent(res.n, res.f, res.t);
  toast(`„${e.name}“ eingetragen: ${plural(eventItems(e).length, 'Bild', 'Bilder')}`);
  return e;
}

export function renderEvent(eid) {
  const el = h('div', { class: 'view' });
  let grid = null, picking = false;
  const picked = new Set();
  const draw = () => {
    const e = Work.event(eid);
    if (!e) { go('#/jahre'); return; }
    const its = eventItems(e);
    if (grid) grid.dispose();
    grid = photoGrid(visible(its), { mode: picking ? 'pick' : 'browse', picked, onOpen: (it, list) => {
      if (picking) { if (picked.has(it.id)) picked.delete(it.id); else picked.add(it.id); grid.update(it.id); return; }
      openBig(it, list, { onChange: () => draw() });
    } });
    const tools = h('div', { class: 'row', style: { marginTop: '14px' } },
      picking ? btn('Herausnehmen', () => {
        if (!picked.size) return;
        Work.updateEvent(eid, { out: (e.out || []).concat([...picked]) });
        toast(`${plural(picked.size, 'Bild', 'Bilder')} herausgenommen`);
        picked.clear(); picking = false; draw();
      }, { cls: 'primary', icon: 'x' }) : btn('Diashow daraus machen', () => newShowFrom({ event: eid }, its, e.name), { cls: 'primary', icon: 'shows', disabled: !its.length }),
      picking ? btn('Fertig', () => { picking = false; picked.clear(); draw(); }, { cls: 'quiet' }) : btn('Bilder herausnehmen', () => { picking = true; draw(); }, { icon: 'grid' }),
      picking ? null : btn('Ändern', () => newEvent(null, e).then(draw), { icon: 'title' }),
      picking ? null : btn('Entfernen', async () => {
        if (await ask({ title: `„${e.name}“ entfernen?`, text: 'Die Bilder bleiben alle erhalten; nur das Erlebnis verschwindet.', yes: 'Entfernen' })) { Work.removeEvent(eid); toast('Erlebnis entfernt'); go('#/jahre'); }
      }, { cls: 'quiet' }));
    el.replaceChildren(topbar({ back: () => go('#/jahre'), title: e.name, sub: `${rangeLabel(e.from, e.to)} · ${plural(its.length, 'Bild', 'Bilder')}` }),
      h('div', { class: 'page' }, tools, its.length ? grid : h('p', { class: 'muted', style: { marginTop: '18px' } }, 'Aus dieser Zeit gibt es noch keine Bilder.')));
  };
  draw();
  const off = onChange(w => { if (w === 'undo') draw(); });
  return { el, dispose: () => { off(); if (grid) grid.dispose(); } };
}
