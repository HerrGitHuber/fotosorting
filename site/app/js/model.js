// Views on her collection: albums, piles, series, dates, progress.
import { Cat } from './catalog.js';
import { Work, FAV, OUT, SEEN } from './work.js';

/** the picture that stands for its series (her choice or the sharpest) */
export function repOf(it) {
  if (!it || it.s == null || it.s < 0 || it.src !== 'cat') return it;
  const s = Cat.series[it.s];
  if (!s) return it;
  const chosen = Work.s.ui.seriesPick && Work.s.ui.seriesPick[s.items[0].id];
  if (chosen) { const c = Cat.get(chosen); if (c) return c; }
  return s.best || it;
}
export function isRep(it) { return repOf(it) === it; }
export function seriesOf(it) { return it && it.s >= 0 && it.src === 'cat' ? Cat.series[it.s] : null; }

/** collapse series to the picture that stands for them, keeping the order */
export function visible(items) {
  const out = [];
  const done = new Set();
  for (const it of items) {
    const s = seriesOf(it);
    if (!s) { out.push(it); continue; }
    if (done.has(s.i)) continue;
    done.add(s.i);
    out.push(repOf(it));
  }
  return out;
}

export function byTime(a, b) {
  const ta = effTime(a), tb = effTime(b);
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
export function effTime(it) {
  if (it.t) return it.t;
  const g = Work.guess(it.id);
  if (g) return g.length === 4 ? g + '-07-01T12:00:00' : g + '-15T12:00:00';
  return '9999';
}
/** "YYYY-MM", "YYYY-00" (year only) or "" (no date) */
export function effYM(it) {
  if (it.t) return it.t.slice(0, 7);
  const g = Work.guess(it.id);
  if (!g) return '';
  return g.length === 4 ? g + '-00' : g;
}

function idsToItems(ids) {
  const out = [];
  for (const id of ids) { const it = Cat.get(id); if (it) out.push(it); }
  return out.sort(byTime);
}
export function albumItems(aid) {
  const ids = [];
  for (const [id, r] of Object.entries(Work.s.p)) if (r.a && r.a.includes(aid) && !(r.f & OUT)) ids.push(id);
  return idsToItems(ids);
}
export function favItems() {
  const ids = [];
  for (const [id, r] of Object.entries(Work.s.p)) if (r.f & FAV) ids.push(id);
  return idsToItems(ids);
}
export function outItems() {
  const ids = [];
  for (const [id, r] of Object.entries(Work.s.p)) if (r.f & OUT) ids.push(id);
  return idsToItems(ids);
}
/** looked at, kept, but in no album yet */
export function unsortedItems() {
  const ids = [];
  for (const [id, r] of Object.entries(Work.s.p)) if ((r.f & SEEN) && !(r.f & OUT) && !(r.a && r.a.length)) ids.push(id);
  return idsToItems(ids);
}
export function undatedItems() {
  return Cat.all().filter(it => !it.t && !Work.guess(it.id));
}
export function eventItems(ev) {
  const from = ev.from, to = ev.to;
  const out = new Set(ev.out || []);
  return Cat.all().filter(it => {
    if (out.has(it.id) || Work.isOut(it.id)) return false;
    const t = it.t ? it.t.slice(0, 10) : '';
    if (!t) return false;
    return t >= from && t <= to;
  }).sort(byTime);
}
export function albumCount(aid) { let n = 0; for (const r of Object.values(Work.s.p)) if (r.a && r.a.includes(aid) && !(r.f & OUT)) n++; return n; }

/** progress of the complete review: moments whose pictures were all looked at */
export function momentDone(m) {
  for (const it of m.items) if (!Work.isSeen(it.id)) return false;
  return true;
}
export function nextMoment(from = 0) {
  const ms = Cat.moments;
  for (let k = 0; k < ms.length; k++) {
    const m = ms[(from + k) % ms.length];
    if (!momentDone(m)) return m;
  }
  return null;
}
export function progress() {
  let done = 0;
  for (const m of Cat.moments) if (momentDone(m)) done++;
  return { done, total: Cat.moments.length };
}

/** album suggestion for a moment: the album(s) of the moment before, when it was close in time */
export function suggestFor(m) {
  const prev = Cat.moments[m.i - 1];
  if (!prev || m.kind !== 'd' || prev.kind !== 'd') return [];
  const a = prev.items[prev.items.length - 1], b = m.items[0];
  if (!a.ts || !b.ts || b.ts - a.ts > 3 * 86400000) return [];
  const count = new Map();
  for (const it of prev.items) for (const aid of Work.albumsOf(it.id)) count.set(aid, (count.get(aid) || 0) + 1);
  return [...count.entries()].filter(([, n]) => n >= prev.items.length / 2).map(([aid]) => aid).filter(aid => Work.album(aid));
}

/** pictures of a show, in its order, without set-aside ones */
export function showItems(sh) {
  return (sh.items || []).map(id => Cat.get(id)).filter(it => it && !Work.isOut(it.id));
}

/** a good set of pictures for a new show from a list: hearts first, then the best, at most n */
export function pickForShow(items, n = 60) {
  const vis = visible(items).filter(it => it.kind === 'p' && !Work.isOut(it.id) && !(it.flags & 32));
  if (vis.length <= n) return vis;
  const fav = vis.filter(it => Work.isFav(it.id));
  const rest = vis.filter(it => !Work.isFav(it.id)).sort((a, b) => b.q - a.q).slice(0, Math.max(0, n - fav.length));
  return fav.concat(rest).sort(byTime).slice(0, Math.max(n, fav.length));
}

// ------------------------------------------------------------------ the journey: stages (Etappen), concept v3
/** the pictures of a moment still to look at: one unit per picture, one per series (shown by its chosen or best picture) */
export function unitsOf(m) {
  const out = [], done = new Set();
  for (const it of m.items) {
    const s = seriesOf(it);
    if (s) {
      if (done.has(s.i)) continue;
      done.add(s.i);
      const ids = s.items.map(x => x.id);
      if (ids.every(id => Work.isSeen(id))) continue;
      out.push({ ids, m: m.i });
    } else {
      if (Work.isSeen(it.id)) continue;
      out.push({ ids: [it.id], m: m.i });
    }
  }
  return out;
}

/** the picture a unit shows now (her pick in a series counts) */
export function unitRep(u) {
  const first = Cat.get(u.ids[0]);
  return first ? repOf(first) : null;
}

// ---------------------------------------------------------------- her settings for the first pass (Marc, 22.12.2026; PHOTOS D-028)
export const STAGE_SIZES = [20, 40, 60, 80];
/** pictures per stage (a series counts as one): her setting in Einstellungen, 40 by default */
export function stageSize() { const n = +Work.s.ui.stageSize; return STAGE_SIZES.includes(n) ? n : 40; }

/** where she begins: 'new' (newest first), 'old' (oldest first), { year } (that year, onwards in time,
 *  then the years before it); null while she has not chosen (nothing is chosen for her) */
export function sortOrder() {
  const o = Work.s.ui.order;
  if (o === 'new' || o === 'old') return o;
  if (o && typeof o === 'object' && +o.year > 0) return { year: +o.year };
  return null;
}

/** the years that still have pictures to look at, oldest first */
export function openYears() {
  const ys = new Set();
  for (const m of Cat.moments) if (m.kind !== 'u' && unitsOf(m).length) for (const it of m.items) if (it.y) ys.add(it.y);
  return [...ys].sort((a, b) => a - b);
}

/** the moments in her order: a day keeps its own course from morning to evening (also when she goes
 *  backwards in time), pictures without a date come last */
export function momentsInOrder(order = sortOrder()) {
  const days = [], undated = [];
  for (const m of Cat.moments) {
    if (m.kind === 'u') { undated.push(m); continue; }
    const d = m.items[0].t.slice(0, 10);
    const last = days[days.length - 1];
    if (last && last.d === d) last.ms.push(m); else days.push({ d, y: +d.slice(0, 4), ms: [m] });
  }
  let seq = days;
  if (order === 'new') seq = days.slice().reverse();
  else if (order && order.year) {
    const k = days.findIndex(x => x.y >= order.year);
    if (k > 0) seq = days.slice(k).concat(days.slice(0, k));
  }
  return seq.flatMap(x => x.ms).concat(undated);
}

/** the next stage: `limit` units in her order; a day that does not fit goes on in the next stage */
export function planStage(limit = stageSize(), order = sortOrder()) {
  const units = [];
  for (const m of momentsInOrder(order)) {
    for (const u of unitsOf(m)) { units.push(u); if (units.length >= limit) return units; }
  }
  return units;
}

/** how far she is: pictures looked at, of all pictures of her collection */
export function sortProgress() {
  let seen = 0;
  for (const it of Cat.items) if (Work.isSeen(it.id)) seen++;
  const total = Cat.items.length;
  return { seen, total, pct: total ? Math.floor((100 * seen) / total) : 0 };
}

/** her years as a journey: per year all pictures and those she has seen (pictures without a date are not on it) */
export function yearsJourney() {
  const map = new Map();
  for (const it of Cat.items) {
    if (!it.y) continue;
    let r = map.get(it.y);
    if (!r) map.set(it.y, (r = { y: it.y, total: 0, seen: 0 }));
    r.total++;
    if (Work.isSeen(it.id)) r.seen++;
  }
  return [...map.values()].sort((a, b) => a.y - b.y);
}

/** the visited years in her words: "2022 bis 2024", "2019", "2005 bis 2007 und 2016 bis 2024"
 *  (years without pictures do not break a run: neighbours are neighbours in her collection) */
export function yearsText(visited, all) {
  const idx = new Map(all.map((y, i) => [y, i]));
  const runs = [];
  for (const y of [...visited].sort((a, b) => a - b)) {
    const r = runs[runs.length - 1];
    if (r && idx.get(y) === idx.get(r[1]) + 1) r[1] = y; else runs.push([y, y]);
  }
  const parts = runs.map(([a, b]) => (a === b ? String(a) : `${a} bis ${b}`));
  return parts.length > 2 ? parts.slice(0, 2).join(', ') + ' und weitere' : parts.join(' und ');
}

/** units still to look at, all moments together */
export function unitsLeft() { let n = 0; for (const m of Cat.moments) n += unitsOf(m).length; return n; }

/** what a stage covers, in her words ("Mai 2015", "Mai bis Juli 2015", "Ohne festen Platz") */
export function stageLabel(units) {
  const ms = [...new Set(units.map(u => u.m))].map(i => Cat.moments[i]).filter(Boolean);
  if (!ms.length) return '';
  const dated = ms.filter(m => m.kind !== 'u');
  if (!dated.length) return 'Ohne festen Platz';
  const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const ts = [];
  for (const u of units) { const m = Cat.moments[u.m]; if (m && m.kind !== 'u') { const it = Cat.get(u.ids[0]); if (it && it.t) ts.push(it.t); } }
  ts.sort();
  const a = ts[0], b = ts[ts.length - 1];
  const ya = a.slice(0, 4), yb = b.slice(0, 4), ma = MON[+a.slice(5, 7) - 1], mb = MON[+b.slice(5, 7) - 1];
  let s;
  if (ya === yb && ma === mb) s = `${ma} ${ya}`;
  else if (ya === yb) s = `${ma} bis ${mb} ${ya}`;
  else s = `${ma} ${ya} bis ${mb} ${yb}`;
  return dated.length < ms.length ? s + ' und Bilder ohne festen Platz' : s;
}

/** about how long a stage takes at her own pace (measured while she sorts); 0 while it is not known */
export function stageMinutes(n) {
  const p = Work.s.ui.pace;
  if (!p || !(p.n >= 30) || !(p.sec > 0)) return 0;
  return Math.max(1, Math.round((n * (p.sec / p.n)) / 60));
}
