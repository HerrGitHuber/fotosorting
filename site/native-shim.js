// Fotosorting: File System Access API inside the Android app.
// The Android shell (android/.../MainActivity.java) offers window.FotosortingNative,
// a bridge to one folder through Android's Storage Access Framework. This file turns
// it into showDirectoryPicker() and folder/file handles, so the same pages run in
// Chrome and in the app. On the web (no bridge) it does nothing.
(function () {
  'use strict';
  const N = window.FotosortingNative;
  if (!N) return;

  const BASE = '/disk/';
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  const join = (a, b) => (a ? a + '/' + b : b);
  const dom = (name, msg) => new DOMException(msg, name);
  function call(fn, ...args) {
    const r = JSON.parse(N[fn](...args));
    if (r && r.error) throw dom(r.error.name || 'NotReadableError', r.error.message || fn);
    return r;
  }

  // picking a folder answers later, from the Android folder dialog
  let seq = 0;
  const waiting = {};
  window.__fsNativeDone = (id, r) => { const f = waiting[id]; delete waiting[id]; if (f) f(r); };
  const pick = () => new Promise(res => { const id = ++seq; waiting[id] = res; N.pickFolder(id); });
  const perm = async () => (N.hasAccess() ? 'granted' : 'prompt');
  async function requestAccess() {
    if (N.hasAccess()) return 'granted';
    const r = await pick();
    return r && r.ok ? 'granted' : 'denied';
  }

  class FileHandle {
    constructor(path, name) { this.kind = 'file'; this.name = name; this._p = path; }
    async getFile() {
      const resp = await fetch(BASE + enc(this._p), { cache: 'no-store' });
      if (!resp.ok) throw dom(resp.status === 404 ? 'NotFoundError' : 'NotReadableError', `${this.name}: ${resp.status} ${resp.statusText}`);
      const blob = await resp.blob();
      const st = call('stat', this._p);
      return new File([blob], this.name, { type: blob.type, lastModified: st.mtime || Date.now() });
    }
    async createWritable() { return new Writer(this._p); }
    async queryPermission() { return perm(); }
    async requestPermission() { return requestAccess(); }
    async isSameEntry(o) { return !!o && o._p === this._p && o.kind === this.kind; }
  }

  class DirectoryHandle {
    constructor(path, name) { this.kind = 'directory'; this.name = name; this._p = path; }
    async *values() {
      const r = call('list', this._p);
      for (const e of r.entries) {
        const p = join(this._p, e.name);
        yield e.dir ? new DirectoryHandle(p, e.name) : new FileHandle(p, e.name);
      }
    }
    async *keys() { for await (const h of this.values()) yield h.name; }
    async *entries() { for await (const h of this.values()) yield [h.name, h]; }
    [Symbol.asyncIterator]() { return this.entries(); }
    async getFileHandle(name, opts = {}) {
      const p = join(this._p, name);
      const st = call('stat', p);
      if (st.exists) { if (st.dir) throw dom('TypeMismatchError', `${name} is a folder`); }
      else if (opts.create) call('createFile', p);
      else throw dom('NotFoundError', `${name} not found`);
      return new FileHandle(p, name);
    }
    async getDirectoryHandle(name, opts = {}) {
      const p = join(this._p, name);
      const st = call('stat', p);
      if (st.exists) { if (!st.dir) throw dom('TypeMismatchError', `${name} is a file`); }
      else if (opts.create) call('mkdir', p);
      else throw dom('NotFoundError', `${name} not found`);
      return new DirectoryHandle(p, name);
    }
    async queryPermission() { return perm(); }
    async requestPermission() { return requestAccess(); }
    async isSameEntry(o) { return !!o && o._p === this._p && o.kind === this.kind; }
  }

  function toBase64(blob) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1] || '');
      r.onerror = () => rej(r.error);
      r.readAsDataURL(blob);
    });
  }
  class Writer {
    constructor(p) { this._p = p; this._parts = []; }
    async write(d) {
      if (d && typeof d === 'object' && d.type === 'write' && 'data' in d) d = d.data;
      this._parts.push(d);
    }
    async close() { call('write', this._p, await toBase64(new Blob(this._parts))); }
    async abort() { this._parts = []; }
  }

  window.showDirectoryPicker = async function () {
    const r = await pick();
    if (!r || !r.ok) throw dom('AbortError', 'The user aborted a request.');
    return new DirectoryHandle('', r.name || '');
  };

  // what the pages need besides files
  window.FotosortingApp = {
    root() { const r = JSON.parse(N.rootInfo()); return r.ok ? new DirectoryHandle('', r.name || '') : null; },
    info() { return JSON.parse(N.appInfo()); }
  };

  // screen stays on through the app (more reliable than the web wake lock here)
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: async () => {
        N.keepScreenOn(true);
        const t = new EventTarget();
        t.type = 'screen'; t.released = false;
        t.release = async () => { if (!t.released) { t.released = true; N.keepScreenOn(false); t.dispatchEvent(new Event('release')); } };
        return t;
      }
    }
  });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async data => { N.shareText(String((data && (data.text || data.url)) || '')); } });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { N.copyText(String(t)); }, readText: async () => '' } });

  // fullscreen = the app hides the system bars
  let immersive = false;
  Element.prototype.requestFullscreen = async function () { N.setImmersive(true); immersive = true; };
  Document.prototype.exitFullscreen = async function () { N.setImmersive(false); immersive = false; };
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => (immersive ? document.documentElement : null) });
})();
