// Music for the shows and her voice.
import { Disk } from './disk.js';

export const MUSIC_DIR = 'Musik für Diashows';
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;
export const BUILTIN = [{ path: 'builtin:sanft', name: 'Sanfte Klänge', url: 'music/sanfte-klaenge.mp3' }];

export async function listMusic() {
  let list = [];
  try {
    list = (await Disk.list(MUSIC_DIR)).filter(e => !e.dir && AUDIO_EXT.test(e.name) && !e.name.startsWith('.'))
      .map(e => ({ path: `${MUSIC_DIR}/${e.name}`, name: e.name.replace(AUDIO_EXT, '').replace(/[_]+/g, ' ') }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  } catch (e) { if (e.name === 'DiskGone') throw e; }
  return list.concat(BUILTIN);
}
export function musicName(path) {
  const b = BUILTIN.find(x => x.path === path);
  if (b) return b.name;
  return path.slice(path.lastIndexOf('/') + 1).replace(AUDIO_EXT, '').replace(/[_]+/g, ' ');
}
async function trackURL(path) {
  const b = BUILTIN.find(x => x.path === path);
  if (b) return { url: b.url, revoke: () => {} };
  return Disk.mediaURL(path);
}

function ramp(el, to, ms) {
  return new Promise(res => {
    if (!el) return res();
    cancelAnimationFrame(el._ramp);
    const from = el.volume, t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k < 1) el._ramp = requestAnimationFrame(step); else res();
    };
    el._ramp = requestAnimationFrame(step);
  });
}

/** Plays one or several pieces in a loop; level() lowers it under her voice. */
export class Music {
  constructor(paths) { this.paths = (paths || []).slice(); this.k = 0; this.el = null; this.base = 0.85; this.duck = 1; this.stopped = false; this.handles = []; }
  async start() {
    if (!this.paths.length) return;
    await this._play(0, true);
  }
  async _play(k, fadeIn) {
    if (this.stopped) return;
    this.k = k % this.paths.length;
    const el = new Audio();
    el.preload = 'auto';
    let hnd;
    try { hnd = await trackURL(this.paths[this.k]); } catch (e) { return; }
    this.handles.push(hnd);
    el.src = hnd.url;
    el.volume = fadeIn ? 0 : this.base * this.duck;
    el.addEventListener('ended', () => { if (this.el === el) this._play(this.k + 1, false); });
    el.addEventListener('error', () => { if (this.el === el && this.paths.length > 1) setTimeout(() => this._play(this.k + 1, false), 300); });
    const old = this.el;
    this.el = el;
    try { await el.play(); } catch (e) { /* autoplay refused: the show still runs */ }
    if (old) { old.pause(); }
    if (fadeIn) ramp(el, this.base * this.duck, 2500);
  }
  async lower(on) {           // under her voice: about a fifth
    this.duck = on ? 0.2 : 1;
    await ramp(this.el, this.base * this.duck, on ? 450 : 900);
  }
  pause() { if (this.el) this.el.pause(); }
  resume() { if (this.el && !this.stopped) this.el.play().catch(() => {}); }
  async stop(fade = 1500) {
    this.stopped = true;
    const el = this.el;
    if (el) { await ramp(el, 0, fade); el.pause(); el.removeAttribute('src'); el.load(); }
    for (const hnd of this.handles) try { hnd.revoke(); } catch (e) { /* */ }
    this.handles = [];
  }
}

/** a short preview of a piece (in the show editor) */
let previewEl = null, previewH = null;
export async function previewTrack(path, onEnd) {
  stopPreview();
  previewH = await trackURL(path);
  previewEl = new Audio(previewH.url);
  previewEl.volume = 0.9;
  previewEl.addEventListener('ended', () => { stopPreview(); onEnd && onEnd(); });
  await previewEl.play().catch(() => {});
  const el = previewEl;
  setTimeout(() => { if (previewEl === el) { ramp(el, 0, 1200).then(() => { if (previewEl === el) { stopPreview(); onEnd && onEnd(); } }); } }, 20000);
}
export function stopPreview() {
  if (previewEl) { previewEl.pause(); previewEl = null; }
  if (previewH) { try { previewH.revoke(); } catch (e) { /* */ } previewH = null; }
}

// ------------------------------------------------------------------ her voice (D-021: no call filters, her tap starts and stops)
const sleep = ms => new Promise(r => setTimeout(r, ms));
function bestMime() {
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
export class Recorder {
  async start(onLevel) {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || !window.MediaRecorder) throw new Error('nomic');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const an = this.ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const tick = () => {
      if (!this.rec) return;
      an.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      onLevel && onLevel(Math.min(1, peak * 1.6));
      this._raf = requestAnimationFrame(tick);
    };
    await sleep(300);  // let the microphone settle
    this.chunks = [];
    const mime = bestMime();
    const opts = { audioBitsPerSecond: 128000 };
    if (mime) opts.mimeType = mime;
    this.rec = new MediaRecorder(this.stream, opts);
    this.rec.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.t0 = performance.now();
    this.rec.start(500);
    tick();
  }
  seconds() { return this.t0 ? (performance.now() - this.t0) / 1000 : 0; }
  async stop() {
    const rec = this.rec;
    if (!rec) return null;
    const secs = this.seconds();
    await new Promise(res => { rec.onstop = res; rec.stop(); });
    this.rec = null;
    cancelAnimationFrame(this._raf);
    for (const t of this.stream.getTracks()) t.stop();
    const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' });
    let playable = null;
    try { playable = (await this.ctx.decodeAudioData(await blob.arrayBuffer())).duration; } catch (e) { playable = null; }
    try { await this.ctx.close(); } catch (e) { /* */ }
    return { blob, secs, playable, ext: (rec.mimeType || '').includes('mp4') ? 'm4a' : 'webm' };
  }
  cancel() {
    try { if (this.rec) this.rec.stop(); } catch (e) { /* */ }
    this.rec = null;
    cancelAnimationFrame(this._raf);
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    if (this.ctx) this.ctx.close().catch(() => {});
  }
}

/** play one of her recordings; resolves when it has ended */
export async function playVoice(file, signal) {
  const hnd = await Disk.mediaURL(file);
  const el = new Audio(hnd.url);
  el.volume = 1;
  return new Promise(res => {
    const done = () => { el.pause(); hnd.revoke(); res(); };
    el.addEventListener('ended', done);
    el.addEventListener('error', done);
    if (signal) signal.addEventListener('abort', done);
    el.play().catch(done);
  });
}
