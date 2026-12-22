// Her work: hearts, set-aside pictures, albums, titles, date guesses, voices, events, shows.
// Saved on the tablet after every tap (IndexedDB) and on the disk a few seconds later,
// alternating between two slots so that a pulled plug never destroys the last good copy.
import { Disk } from './disk.js';
import { kvGet, kvSet } from './store.js';
import { Cat } from './catalog.js';

export const FAV = 1, OUT = 2, SEEN = 4;
export const COLORS = ['#c8553d', '#e0a13a', '#2a8c82', '#3c6e9f', '#7a5c99', '#6a994e', '#d07a3a', '#b55d8a', '#4a7c7a', '#8a6a4f'];

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(what) { for (const fn of [...listeners]) { try { fn(what); } catch (e) { console.error(e); } } }

function blank() {
  return { seq: 0, name: '', created: new Date().toISOString(), albums: [], p: {}, events: [], shows: [], newpics: [], ui: {} };
}
const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
async function sha1(text) {
  const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const Work = {
  s: blank(),
  undo: [],
  diskSeq: 0,          // highest seq known to be on the disk
  pendingDisk: false,
  lastDiskError: null,
  daySaved: null,
  loaded: false,       // nothing is saved before her work was read (a blank start must never overwrite it)

  key() { return 'work:' + (Cat.diskId || 'unknown'); },   // her work belongs to one disk
  async load() {
    const local = await kvGet(this.key());
    let best = local && local.seq != null ? local : null;
    const disk = await this.readDisk();
    if (disk && (!best || disk.seq > best.seq)) best = disk;
    this.s = Object.assign(blank(), best || {});
    this.diskSeq = disk ? disk.seq : 0;
    this.loaded = true;
    if (best && (!disk || best.seq > disk.seq)) this.scheduleDisk(500);
    return !!best;
  },

  async readDisk() {
    let best = null, bestSlot = null;
    for (const slot of ['a', 'b']) {
      try {
        const f = await Disk.json(`Fotosorting-Daten/work/slot-${slot}.json`);
        if (!f || f.format !== 'fotosorting-work') continue;
        const body = JSON.stringify(f.body);
        if (f.sum && f.sum !== await sha1(body)) continue;
        f.body.seq = f.seq;
        if (!best || f.seq > best.seq) { best = f.body; bestSlot = slot; }
      } catch (e) { if (e.name === 'DiskGone') throw e; }
    }
    if (bestSlot) this._slot = bestSlot;  // the next save goes to the other slot
    return best;
  },

  // ---------------------------------------------------------------- saving
  _localTimer: null,
  _diskTimer: null,
  touch(what) {
    if (!this.loaded) return;
    this.s.seq++;
    clearTimeout(this._localTimer);
    this._localTimer = setTimeout(() => this.saveLocal(), 150);
    this.scheduleDisk(3500);
    emit(what || 'work');
  },
  async saveLocal() {
    if (!this.loaded) return;
    try { await kvSet(this.key(), this.s); } catch (e) { console.error('local save', e); }
  },
  scheduleDisk(ms) {
    this.pendingDisk = true;
    clearTimeout(this._diskTimer);
    this._diskTimer = setTimeout(() => this.saveDisk(), ms);
  },
  _saving: null,
  async saveDisk() {
    if (!this.loaded) return false;
    if (this._saving) { await this._saving; }
    if (this.s.seq <= this.diskSeq) { this.pendingDisk = false; return true; }
    const run = (async () => {
      const seq = this.s.seq;
      const body = JSON.stringify(this.s);
      const sum = await sha1(body);
      const text = `{"format":"fotosorting-work","version":1,"seq":${seq},"saved":"${new Date().toISOString()}","sum":"${sum}","body":${body}}`;
      // the slot that does not hold the newest copy gets the new one
      this._slot = this._slot === 'a' ? 'b' : (this._slot === 'b' ? 'a' : ((seq % 2) ? 'a' : 'b'));
      try {
        await Disk.write(`Fotosorting-Daten/work/slot-${this._slot}.json`, new Blob([text], { type: 'application/json' }));
        this.diskSeq = seq;
        this.lastDiskError = null;
        const d = today();
        if (this.daySaved !== d) {
          const name = `Fotosorting-Daten/work/days/${d}.json`;
          const st = await Disk.stat(name).catch(() => null);
          if (!st) await Disk.write(name, new Blob([text], { type: 'application/json' }));
          this.daySaved = d;
        }
        this.pendingDisk = this.s.seq > seq;
        if (this.pendingDisk) this.scheduleDisk(1500);
        return true;
      } catch (e) {
        this.lastDiskError = String(e && e.message || e);
        this.pendingDisk = true;
        this.scheduleDisk(15000);
        return false;
      }
    })();
    this._saving = run;
    const ok = await run;
    this._saving = null;
    return ok;
  },
  async flush() { if (!this.loaded) return; clearTimeout(this._localTimer); await this.saveLocal(); if (this.s.seq > this.diskSeq) await this.saveDisk(); },

  // ---------------------------------------------------------------- undo
  /** run a change that touches the given pictures (and, if asked, the album/event/show lists) */
  tx(label, ids, fn, opt = {}) {
    const snap = { p: ids.map(id => [id, clone(this.s.p[id])]) };
    if (opt.albums) snap.albums = clone(this.s.albums);
    if (opt.events) snap.events = clone(this.s.events);
    if (opt.shows) snap.shows = clone(this.s.shows);
    if (opt.ui) snap.ui = clone(this.s.ui);
    fn();
    this.undo.push({ label, snap, tag: opt.tag || null });
    if (this.undo.length > 60) this.undo.shift();
    this.touch(opt.what || 'work');
    return label;
  },
  undoLast() {
    const u = this.undo.pop();
    if (!u) return null;
    for (const [id, v] of u.snap.p) { if (v === undefined) delete this.s.p[id]; else this.s.p[id] = v; }
    for (const k of ['albums', 'events', 'shows', 'ui']) if (u.snap[k]) this.s[k] = u.snap[k];
    this.touch('undo');
    return u.label;
  },

  // ---------------------------------------------------------------- per picture
  rec(id) { return this.s.p[id] || null; },
  _rec(id) { return this.s.p[id] || (this.s.p[id] = { f: 0 }); },
  _tidy(id) { const r = this.s.p[id]; if (r && !r.f && !(r.a && r.a.length) && !r.t && !r.d && !(r.v && r.v.length)) delete this.s.p[id]; },
  flags(id) { const r = this.s.p[id]; return r ? r.f : 0; },
  isFav(id) { return !!(this.flags(id) & FAV); },
  isOut(id) { return !!(this.flags(id) & OUT); },
  isSeen(id) { return !!(this.flags(id) & SEEN); },
  albumsOf(id) { const r = this.s.p[id]; return (r && r.a) || []; },
  title(id) { const r = this.s.p[id]; return (r && r.t) || ''; },
  guess(id) { const r = this.s.p[id]; return (r && r.d) || ''; },
  voices(id) { const r = this.s.p[id]; return (r && r.v) || []; },

  setFav(ids, on) {
    return this.tx(on ? 'Lieblingsbild' : 'Herz entfernt', ids, () => {
      for (const id of ids) { const r = this._rec(id); r.f = on ? (r.f | FAV) & ~OUT : r.f & ~FAV; this._tidy(id); }
    });
  },
  setOut(ids, on) {
    return this.tx(on ? 'Weggelegt' : 'Zurückgeholt', ids, () => {
      for (const id of ids) { const r = this._rec(id); r.f = on ? (r.f | OUT) & ~FAV : r.f & ~OUT; this._tidy(id); }
    });
  },
  /** one decision of a stage (Etappe): the picture, or its whole series, was looked at.
   *  kind 'keep' (stays, a heart given earlier stays too), 'fav' (Lieblingsbild), 'out' (aussortiert, the whole series);
   *  albums go to the picture itself. One step for "Zurück". */
  decideUnit(ids, rep, kind, albums = []) {
    return this.tx(kind === 'fav' ? 'Lieblingsbild' : kind === 'out' ? 'Weggelegt' : 'Behalten', ids, () => {
      for (const id of ids) {
        const r = this._rec(id);
        r.f |= SEEN;
        if (kind === 'out') r.f = (r.f | OUT) & ~FAV;
        else {
          r.f &= ~OUT;
          if (id === rep && kind === 'fav') r.f |= FAV;
          if (id === rep && albums.length) r.a = [...new Set([...(r.a || []), ...albums])];
        }
        this._tidy(id);
      }
    }, { what: 'decide', tag: 'stage' });
  },
  /** the newest step can be taken back from the stage only when it was a stage decision */
  lastIsStage() { const u = this.undo[this.undo.length - 1]; return !!(u && u.tag === 'stage'); },
  markSeen(ids) {
    let changed = false;
    for (const id of ids) { const r = this._rec(id); if (!(r.f & SEEN)) { r.f |= SEEN; changed = true; } }
    if (changed) this.touch('seen');
  },
  setTitle(id, text) {
    const t = (text || '').trim().slice(0, 200);
    return this.tx('Titel', [id], () => { const r = this._rec(id); if (t) r.t = t; else delete r.t; this._tidy(id); });
  },
  setGuess(ids, when) {
    return this.tx('Zeit eingetragen', ids, () => { for (const id of ids) { const r = this._rec(id); if (when) r.d = when; else delete r.d; this._tidy(id); } });
  },
  addVoice(id, file, secs) {
    const r = this._rec(id);
    r.v = (r.v || []).concat([{ file, secs: Math.round(secs * 10) / 10, at: new Date().toISOString() }]);
    this.touch('voice');
  },

  // ---------------------------------------------------------------- albums
  album(aid) { return this.s.albums.find(a => a.id === aid) || null; },
  newAlbum(name, ids = []) {
    const used = new Set(this.s.albums.map(a => a.color));
    const color = COLORS.find(c => !used.has(c)) || COLORS[this.s.albums.length % COLORS.length];
    const a = { id: 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: name.trim().slice(0, 60), color, made: new Date().toISOString() };
    this.tx('Neues Album', ids, () => {
      this.s.albums.push(a);
      for (const id of ids) { const r = this._rec(id); r.a = (r.a || []).filter(x => x !== a.id).concat([a.id]); }
    }, { albums: true, what: 'albums' });
    return a;
  },
  putIn(aid, ids, on) {
    const a = this.album(aid);
    return this.tx(on ? `In „${a ? a.name : ''}“` : `Aus „${a ? a.name : ''}“ genommen`, ids, () => {
      for (const id of ids) {
        const r = this._rec(id);
        const set = new Set(r.a || []);
        if (on) set.add(aid); else set.delete(aid);
        r.a = [...set];
        if (!r.a.length) delete r.a;
        this._tidy(id);
      }
    });
  },
  renameAlbum(aid, name) { return this.tx('Umbenannt', [], () => { const a = this.album(aid); if (a) a.name = name.trim().slice(0, 60); }, { albums: true, what: 'albums' }); },
  colorAlbum(aid, color) { return this.tx('Farbe geändert', [], () => { const a = this.album(aid); if (a) a.color = color; }, { albums: true, what: 'albums' }); },
  idsIn(aid) { const out = []; for (const [id, r] of Object.entries(this.s.p)) if (r.a && r.a.includes(aid)) out.push(id); return out; },
  mergeAlbums(fromId, intoId) {
    const ids = this.idsIn(fromId);
    return this.tx('Zusammengelegt', ids, () => {
      for (const id of ids) { const r = this._rec(id); r.a = [...new Set(r.a.map(x => (x === fromId ? intoId : x)))]; }
      this.s.albums = this.s.albums.filter(a => a.id !== fromId);
      for (const sh of this.s.shows) if (sh.src && sh.src.album === fromId) sh.src.album = intoId;
    }, { albums: true, shows: true, what: 'albums' });
  },
  dissolveAlbum(aid) {
    const ids = this.idsIn(aid);
    return this.tx('Album aufgelöst', ids, () => {
      for (const id of ids) { const r = this._rec(id); r.a = r.a.filter(x => x !== aid); if (!r.a.length) delete r.a; this._tidy(id); }
      this.s.albums = this.s.albums.filter(a => a.id !== aid);
    }, { albums: true, what: 'albums' });
  },

  // ---------------------------------------------------------------- events (Erlebnisse)
  newEvent(name, from, to) {
    const e = { id: 'e' + Date.now().toString(36), name: name.trim().slice(0, 60), from, to, out: [], color: COLORS[(this.s.events.length + 3) % COLORS.length] };
    this.tx('Erlebnis eingetragen', [], () => { this.s.events.push(e); }, { events: true, what: 'events' });
    return e;
  },
  event(eid) { return this.s.events.find(e => e.id === eid) || null; },
  updateEvent(eid, patch) { return this.tx('Erlebnis geändert', [], () => { Object.assign(this.event(eid) || {}, patch); }, { events: true, what: 'events' }); },
  removeEvent(eid) { return this.tx('Erlebnis entfernt', [], () => { this.s.events = this.s.events.filter(e => e.id !== eid); }, { events: true, what: 'events' }); },

  // ---------------------------------------------------------------- shows
  show(sid) { return this.s.shows.find(s => s.id === sid) || null; },
  newShow(fields) {
    const sh = Object.assign({ id: 's' + Date.now().toString(36), title: 'Meine Diashow', items: [], music: [], look: 'kenburns', speed: 'mittel', voice: false, made: new Date().toISOString() }, fields);
    this.tx('Neue Diashow', [], () => { this.s.shows.unshift(sh); }, { shows: true, what: 'shows' });
    return sh;
  },
  updateShow(sid, patch, label = 'Diashow geändert') { return this.tx(label, [], () => { Object.assign(this.show(sid) || {}, patch); }, { shows: true, what: 'shows' }); },
  removeShow(sid) { return this.tx('Diashow entfernt', [], () => { this.s.shows = this.s.shows.filter(s => s.id !== sid); }, { shows: true, what: 'shows' }); },

  setUI(patch) { Object.assign(this.s.ui, patch); this.touch('ui'); },
  /** the sample disk starts again from nothing (Einstellungen, Für Marc; never offered on her disk). The new state
   *  gets a higher number than the old one, so neither the tablet's copy nor the disk's copy comes back. */
  startOver() { const seq = this.s.seq; this.s = Object.assign(blank(), { seq }); this.undo = []; this.touch('reset'); },
  setName(name) { this.s.name = name.trim().slice(0, 40); this.touch('name'); },
};

// save when the app goes to the background or closes
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Work.flush(); });
window.addEventListener('pagehide', () => { Work.flush(); });
