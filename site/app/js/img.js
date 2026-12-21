// Pictures on screen: small previews for grids, large ones for the big view and the shows.
// Previews come from the packs on the disk (a byte range each); a few run at once; the
// newest few hundred stay in memory.
import { Disk } from './disk.js';
import { Cat } from './catalog.js';

const cache = new Map();     // key -> {url, revoke}
const MAX = 420;
let running = 0;
const queue = [];

function remember(key, v) {
  cache.set(key, v);
  while (cache.size > MAX) {
    const [k, old] = cache.entries().next().value;
    cache.delete(k);
    try { old.revoke(); } catch (e) { /* */ }
  }
}

function slot(job) {
  return new Promise((res, rej) => {
    queue.push(async () => {
      running++;
      try { res(await job()); } catch (e) { rej(e); } finally { running--; next(); }
    });
    next();
  });
}
function next() { while (running < 6 && queue.length) queue.shift()(); }

async function fromRange(path, start, len) {
  const b = await Disk.blob(path, start, len, 'image/jpeg');
  const url = URL.createObjectURL(b);
  return { url, revoke: () => URL.revokeObjectURL(url) };
}

/** small preview (about 640 px) */
export async function smallURL(it) {
  const key = 's' + it.id;
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v.url; }
  if (it.src === 'mem') return it.su;
  const v = await slot(async () => {
    if (it.src === 'new') return fromRange(it.pk, it.so, it.sl);
    if (it.pack >= 0) return fromRange(`Fotosorting-Daten/previews/${Cat.packs[it.pack]}.small.bin`, it.so, it.sl);
    return Disk.mediaURL(it.path);
  });
  remember(key, v);
  return v.url;
}

/** large preview (screen size) or the original when it is small enough */
export async function largeURL(it) {
  const key = 'l' + it.id;
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v.url; }
  if (it.src === 'mem') return it.lu;
  const v = await slot(async () => {
    if (it.src === 'new') return it.ll ? fromRange(it.pk, it.lo, it.ll) : Disk.mediaURL(it.path);
    if (it.pack >= 0 && it.ll > 0) return fromRange(`Fotosorting-Daten/previews/${Cat.packs[it.pack]}.large.bin`, it.lo, it.ll);
    return Disk.mediaURL(it.path);
  });
  remember(key, v);
  return v.url;
}

/** load into an <img>, fade in; errors stay quiet (a calm grey tile) */
export function fill(img, it, size = 'small') {
  img.decoding = 'async';
  const f = size === 'small' ? smallURL : largeURL;
  return f(it).then(url => {
    if (!img.isConnected && img.dataset.keep !== '1') return;
    img.onload = () => img.classList.add('on');
    img.src = url;
  }).catch(e => { if (e && e.name === 'DiskGone') window.dispatchEvent(new CustomEvent('disk-gone')); });
}

/** decode a large picture before it is shown (for shows and swiping) */
export async function ready(it) {
  const url = await largeURL(it);
  const im = new Image();
  im.decoding = 'async';
  im.src = url;
  try { await im.decode(); } catch (e) { /* shown anyway */ }
  return url;
}

let io = null;
export function lazy(img, it, size = 'small') {
  if (!io) {
    io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) {
          io.unobserve(e.target);
          const t = e.target._it;
          if (t) fill(e.target, t, e.target._size);
        }
      }
    }, { rootMargin: '600px 0px' });
  }
  img._it = it;
  img._size = size;
  io.observe(img);
}
