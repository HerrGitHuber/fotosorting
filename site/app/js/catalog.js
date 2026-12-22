// Her collection as the preparation described it (Fotosorting-Daten/catalog/catalog-NNNN.json).
import { Disk, Missing } from './disk.js';

export const Cat = {
  ok: false,
  items: [], byId: new Map(), moments: [], series: [], packs: [], dayone: [], stats: {}, large: 0, made: '',
  extraNew: [],   // pictures from "Neue Bilder" prepared on the tablet

  diskId: '',
  async load() {
    try { this.diskId = (await Disk.text('Fotosorting-Daten/disk-id.txt')).trim().slice(0, 64); }
    catch (e) { if (e.name === 'DiskGone') throw e; this.diskId = ''; }
    let names = [];
    try {
      names = (await Disk.list('Fotosorting-Daten/catalog')).map(e => e.name).filter(n => /^catalog-\d{4}\.json$/.test(n)).sort().reverse();
    } catch (e) {
      if (e instanceof Missing) return false;
      throw e;
    }
    for (const n of names) {
      try {
        const c = await Disk.json('Fotosorting-Daten/catalog/' + n);
        if (c && c.format === 'fotosorting-catalog' && c.version === 1 && c.complete) {
          this.use(c); this.file = n;
          if (!this.diskId) this.diskId = 'cat-' + (c.made || '') + '-' + c.items.length;
          return true;
        }
      } catch (e) {
        if (e.name === 'DiskGone') throw e;
        /* a damaged file: try the one before */
      }
    }
    return false;
  },

  use(c) {
    this.packs = c.packs || [];
    this.large = (c.previews && c.previews.large) || 0;
    this.stats = c.stats || {};
    this.made = c.made || '';
    this.items = c.items.map((a, i) => ({
      i, id: a[0], path: a[1], t: a[2] || '', tq: a[3] || '', w: a[4] || 0, h: a[5] || 0, kind: a[6] || 'p',
      m: a[7], s: a[8], flags: a[9] || 0, q: a[10] || 0, pack: a[11], so: a[12], sl: a[13], lo: a[14], ll: a[15],
      size: a[16] || 0, extra: a[17] || null, src: 'cat',
    }));
    for (const it of this.items) {
      it.ts = it.t ? Date.parse(it.t + 'Z') : null;
      it.y = it.t ? +it.t.slice(0, 4) : 0;
      it.mo = it.t ? +it.t.slice(5, 7) : 0;
    }
    this.byId = new Map(this.items.map(it => [it.id, it]));
    this.moments = c.moments.map(([first, count, kind], i) => ({ i, first, count, kind, items: this.items.slice(first, first + count) }));
    this.series = c.series.map(([first, count, best], i) => ({ i, first, count, best: this.items[best], items: this.items.slice(first, first + count) }));
    this.dayone = (c.dayone || []).map(k => this.items[k]).filter(Boolean);
    this.ok = true;
  },

  /** pictures the app prepared from "Neue Bilder" (kept in her work) */
  setNew(list) {
    for (const it of this.extraNew) this.byId.delete(it.id);
    this.extraNew = list;
    for (const it of list) if (!this.byId.has(it.id)) this.byId.set(it.id, it);
  },

  get(id) { return this.byId.get(id); },
  all() { return this.extraNew.length ? this.items.concat(this.extraNew) : this.items; },
  photos() { return this.all().filter(it => it.kind === 'p'); },
};

// ------------------------------------------------------------------ words for dates
const DAY = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const DAY_SHORT = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

function partOfDay(h) {
  if (h < 5) return 'Nacht';
  if (h < 10) return 'Morgen';
  if (h < 12) return 'Vormittag';
  if (h < 14) return 'Mittag';
  if (h < 18) return 'Nachmittag';
  if (h < 22) return 'Abend';
  return 'Nacht';
}

export function monthLabel(ym) { return MONTH.format(Date.parse(ym + '-01T12:00:00Z')); }

/** "Sonntag, 14. Mai 2015 · Vormittag", "12. bis 14. Mai 2015", "Ohne festen Platz · Stapel 2 von 5" */
export function momentLabel(m) {
  if (!m || !m.items.length) return '';
  if (m.kind === 'u') {
    const undated = Cat.moments.filter(x => x.kind === 'u');
    const k = undated.indexOf(m) + 1;
    return undated.length > 1 ? `Ohne festen Platz · Stapel ${k} von ${undated.length}` : 'Ohne festen Platz';
  }
  const a = m.items[0], b = m.items[m.items.length - 1];
  const da = a.t.slice(0, 10), db = b.t.slice(0, 10);
  if (da !== db) {
    const sameMonth = da.slice(0, 7) === db.slice(0, 7);
    const ta = Date.parse(da + 'T12:00:00Z'), tb = Date.parse(db + 'T12:00:00Z');
    if (sameMonth) return `${+da.slice(8, 10)}. bis ${DAY_SHORT.format(tb)} ${da.slice(0, 4)}`;
    return `${DAY_SHORT.format(ta)} bis ${DAY_SHORT.format(tb)} ${db.slice(0, 4)}`;
  }
  const ha = +a.t.slice(11, 13), hb = +b.t.slice(11, 13);
  const pa = partOfDay(ha), pb = partOfDay(hb);
  const day = DAY.format(Date.parse(da + 'T12:00:00Z'));
  if (pa === pb) return `${day} · ${pa}`;
  if (hb - ha >= 8) return day;
  return `${day} · ${pa} bis ${pb}`;
}

export function photoDateLabel(it, guess) {
  if (it.t) {
    const d = it.t.slice(0, 10);
    return DAY.format(Date.parse(d + 'T12:00:00Z')) + (it.tq === 'c' || it.tq === 'v' ? ` · ${it.t.slice(11, 16)} Uhr` : '');
  }
  if (guess) {
    if (guess.length === 4) return `ungefähr ${guess}`;
    return `ungefähr ${MONTHS[+guess.slice(5, 7) - 1]} ${guess.slice(0, 4)}`;
  }
  return 'Ohne festen Platz';
}

export function plural(n, one, many) { return `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`; }
