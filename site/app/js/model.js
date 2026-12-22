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

/** the next stage: whole moments in time order until about `limit` pictures; a single larger moment is cut into parts */
export function planStage(limit = 60) {
  const units = [];
  for (const m of Cat.moments) {
    const u = unitsOf(m);
    if (!u.length) continue;
    if (units.length && units.length + u.length > limit) break;
    units.push(...(units.length ? u : u.slice(0, limit)));
    if (units.length >= limit) break;
  }
  return units;
}

/** what a stage covers, in her words ("Mai 2015", "Mai bis Juli 2015", "Ohne festen Platz") */
export function stageLabel(units) {
  const ms = [...new Set(units.map(u => u.m))].map(i => Cat.moments[i]).filter(Boolean);
  if (!ms.length) return '';
  const dated = ms.filter(m => m.kind !== 'u');
  if (!dated.length) return 'Ohne festen Platz';
  const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const a = dated[0].items[0].t, b = dated[dated.length - 1].items[dated[dated.length - 1].items.length - 1].t;
  const ya = a.slice(0, 4), yb = b.slice(0, 4), ma = MON[+a.slice(5, 7) - 1], mb = MON[+b.slice(5, 7) - 1];
  let s;
  if (ya === yb && ma === mb) s = `${ma} ${ya}`;
  else if (ya === yb) s = `${ma} bis ${mb} ${ya}`;
  else s = `${ma} ${ya} bis ${mb} ${yb}`;
  return dated.length < ms.length ? s + ' und Bilder ohne festen Platz' : s;
}

/** about how long a stage takes (a calm swipe is about 12 seconds) */
export function stageMinutes(n) { return Math.max(3, Math.round(n * 12 / 60)); }
