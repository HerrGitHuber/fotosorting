// The photo disk: one folder (the disk's root) reached in one of three ways.
//  native: inside the Android app (window.FotosortingNative, files at /disk/<path>)
//  web:    Chrome's File System Access (a folder handle kept in IndexedDB)
//  http:   a test server (?disk=<url>), only for automatic tests
import { kvGet, kvSet } from './store.js';

const N = window.FotosortingNative || null;
const params = new URLSearchParams(location.search);

export class DiskGone extends Error { constructor(msg) { super(msg || 'disk gone'); this.name = 'DiskGone'; } }
export class Missing extends Error { constructor(msg) { super(msg || 'missing'); this.name = 'Missing'; } }

const encPath = p => p.split('/').map(encodeURIComponent).join('/');
const parentOf = p => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const nameOf = p => { const i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); };

function mimeOf(name) {
  const e = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    bmp: 'image/bmp', avif: 'image/avif', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
    wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp',
    json: 'application/json', txt: 'text/plain' })[e] || 'application/octet-stream';
}

function toBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

function nativeCall(fn, ...args) {
  const r = JSON.parse(N[fn](...args));
  if (r && r.error) {
    const n = r.error.name || '';
    if (n === 'NotFoundError') throw new Missing(r.error.message);
    throw new DiskGone(r.error.message || fn);
  }
  return r;
}

export const Disk = {
  mode: N ? 'native' : (params.get('disk') ? 'http' : 'web'),
  base: N ? '/disk/' : (params.get('disk') || ''),
  root: null,          // web: FileSystemDirectoryHandle
  name: '',
  _files: new Map(),   // web: path -> File (packs and originals; their content never changes)
  _dirs: new Map(),

  /** 'ready' | 'pick' (no disk chosen yet) | 'allow' (web: one tap needed) | 'gone' (chosen but not reachable) */
  async init() {
    if (this.mode === 'native') {
      const r = JSON.parse(N.rootInfo());
      if (!r.ok) return 'pick';
      if (!r.access) return 'pick';
      this.name = r.name || '';
      return (await this.reachable()) ? 'ready' : 'gone';
    }
    if (this.mode === 'http') return (await this.reachable()) ? 'ready' : 'gone';
    const h = await kvGet('disk-handle');
    if (!h) return 'pick';
    this.root = h;
    this.name = h.name;
    let p = 'prompt';
    try { p = await h.queryPermission({ mode: 'readwrite' }); } catch (e) { p = 'prompt'; }
    if (p !== 'granted') return 'allow';
    return (await this.reachable()) ? 'ready' : 'gone';
  },

  /** Ask for the folder (needs a tap). Returns true when a folder was chosen. */
  async pick() {
    if (this.mode === 'native') {
      const r = await new Promise(res => {
        const id = Math.floor(Math.random() * 1e9);
        const prev = window.__fsNativeDone;
        window.__fsNativeDone = (cid, result) => { window.__fsNativeDone = prev; res(cid === id ? result : result); };
        N.pickFolder(id);
      });
      if (!r || !r.ok) return false;
      this.name = r.name || '';
      this._dirs.clear(); this._files.clear();
      return true;
    }
    if (this.mode === 'http') return true;
    if (!window.showDirectoryPicker) throw new Error('no picker');
    let h;
    try { h = await window.showDirectoryPicker({ id: 'fotosorting-disk', mode: 'readwrite' }); }
    catch (e) { return false; }
    this.root = h; this.name = h.name;
    this._dirs.clear(); this._files.clear();
    await kvSet('disk-handle', h);
    return true;
  },

  /** Web only: one tap gives the access back after Chrome was closed. */
  async allow() {
    if (this.mode !== 'web' || !this.root) return true;
    try { return (await this.root.requestPermission({ mode: 'readwrite' })) === 'granted'; }
    catch (e) { return false; }
  },

  /** true when the chosen folder answers (a missing folder inside it still counts as reachable) */
  async reachable() {
    try { await this.stat('Fotosorting-Daten'); return true; }
    catch (e) { return false; }
  },

  /** Does this folder look like her prepared disk? 'yes' | 'no' | 'gone' */
  async looksRight() {
    try { const st = await this.stat('Fotosorting-Daten/catalog'); return st && st.dir ? 'yes' : 'no'; }
    catch (e) { return 'gone'; }
  },

  // ---------------------------------------------------------------- reading
  url(path) {
    if (this.mode === 'native') return this.base + encPath(path);
    if (this.mode === 'http') return this.base + encPath(path);
    return null;
  },

  async _dir(path, create = false) {
    if (!path) return this.root;
    const key = path + (create ? '|c' : '');
    if (this._dirs.has(path)) return this._dirs.get(path);
    let d = this.root;
    for (const seg of path.split('/')) {
      try { d = await d.getDirectoryHandle(seg, { create }); }
      catch (e) { throw this._webErr(e); }
    }
    this._dirs.set(path, d);
    return d;
  },
  _webErr(e) {
    if (e && e.name === 'NotFoundError') {
      return new Missing(e.message);
    }
    if (e instanceof Missing || e instanceof DiskGone) return e;
    return new DiskGone(e && e.message);
  },
  async _file(path, fresh = false) {
    if (!fresh && this._files.has(path)) return this._files.get(path);
    const d = await this._dir(parentOf(path));
    let f;
    try { f = await (await d.getFileHandle(nameOf(path))).getFile(); }
    catch (e) { throw this._webErr(e); }
    if (!fresh) this._files.set(path, f);
    return f;
  },

  async _fetch(path, start, len) {
    const headers = {};
    if (start != null) headers.Range = `bytes=${start}-${start + len - 1}`;
    let r;
    try { r = await fetch(this.url(path), { headers, cache: 'no-store' }); }
    catch (e) { throw new DiskGone(e.message); }
    if (r.status === 404) throw new Missing(path);
    if (!r.ok) throw new DiskGone(`${r.status} ${path}`);
    let b = await r.blob();
    if (start != null && r.status === 200 && b.size > len) b = b.slice(start, start + len);
    return b;
  },

  /** A blob with the whole file or a byte range of it. */
  async blob(path, start = null, len = null, type = null) {
    let b;
    if (this.mode === 'web') {
      const f = await this._file(path, start == null);
      try { b = start == null ? f : f.slice(start, start + len); }
      catch (e) { this._files.delete(path); throw this._webErr(e); }
      // a File from a removed disk fails only when read: read it now
      try { b = new Blob([await b.arrayBuffer()], { type: type || mimeOf(path) }); }
      catch (e) { this._files.delete(path); throw this._webErr(e); }
      return b;
    }
    b = await this._fetch(path, start, len);
    if (type && b.type !== type) b = new Blob([b], { type });
    return b;
  },

  async text(path) { return (await this.blob(path, null, null, 'text/plain')).text(); },
  async json(path) { return JSON.parse(await this.text(path)); },

  /** URL to show or play a file. native/http: a plain URL; web: an object URL (caller revokes). */
  async mediaURL(path) {
    const u = this.url(path);
    if (u) return { url: u, revoke: () => {} };
    const f = await this._file(path, true);
    const url = URL.createObjectURL(f);
    return { url, revoke: () => URL.revokeObjectURL(url) };
  },

  async stat(path) {
    if (this.mode === 'native') {
      const r = nativeCall('stat', path);
      return r.exists ? { dir: !!r.dir, size: r.size || 0, mtime: r.mtime || 0 } : null;
    }
    if (this.mode === 'http') {
      const r = await fetch(this.base + encPath(path) + '?stat=1', { cache: 'no-store' });
      if (r.status === 404) return null;
      if (!r.ok) throw new DiskGone(String(r.status));
      return r.json();
    }
    const parent = parentOf(path), name = nameOf(path);
    let d;
    try { d = await this._dir(parent); } catch (e) { if (e instanceof Missing) return null; throw e; }
    try { await d.getDirectoryHandle(name); return { dir: true, size: 0, mtime: 0 }; } catch (e) { if (e.name !== 'TypeMismatchError' && e.name !== 'NotFoundError') throw this._webErr(e); }
    try { const f = await (await d.getFileHandle(name)).getFile(); return { dir: false, size: f.size, mtime: f.lastModified }; }
    catch (e) { if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') return null; throw this._webErr(e); }
  },

  /** Entries of a folder: [{name, dir, size, mtime}] */
  async list(path) {
    if (this.mode === 'native') return nativeCall('list', path).entries || [];
    if (this.mode === 'http') {
      const r = await fetch(this.base + encPath(path) + (path ? '/' : '') + '?list=1', { cache: 'no-store' });
      if (r.status === 404) throw new Missing(path);
      if (!r.ok) throw new DiskGone(String(r.status));
      return r.json();
    }
    const d = await this._dir(path);
    const out = [];
    try {
      for await (const h of d.values()) {
        if (h.kind === 'directory') out.push({ name: h.name, dir: true, size: 0, mtime: 0 });
        else out.push({ name: h.name, dir: false, size: 0, mtime: 0 });
      }
    } catch (e) { throw this._webErr(e); }
    return out;
  },

  // ---------------------------------------------------------------- writing (new files, or the two work slots)
  async mkdirs(path) {
    if (!path) return;
    if (this.mode === 'native') {
      let cur = '';
      for (const seg of path.split('/')) {
        cur = cur ? cur + '/' + seg : seg;
        const st = nativeCall('stat', cur);
        if (!st.exists) nativeCall('mkdir', cur);
      }
      return;
    }
    if (this.mode === 'http') { await fetch(this.base + encPath(path) + '/?mkdir=1', { method: 'POST' }); return; }
    await this._dir(path, true);
  },

  async write(path, data) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mimeOf(path) });
    await this.mkdirs(parentOf(path));
    if (this.mode === 'native') {
      nativeCall('write', path, await toBase64(blob));
      return;
    }
    if (this.mode === 'http') {
      const r = await fetch(this.base + encPath(path), { method: 'PUT', body: blob });
      if (!r.ok) throw new DiskGone(String(r.status));
      return;
    }
    const d = await this._dir(parentOf(path), true);
    try {
      const fh = await d.getFileHandle(nameOf(path), { create: true });
      const w = await fh.createWritable();
      await w.write(blob);
      await w.close();
    } catch (e) { throw this._webErr(e); }
    this._files.delete(path);
  },
};

export { parentOf, nameOf, mimeOf };
