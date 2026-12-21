// Pictures laid out like prints on a table: whole pictures in rows of equal height.
import { h, icon } from './ui.js';
import { lazy } from './img.js';
import { Work } from './work.js';
import { seriesOf } from './model.js';

export function rowsFor(items, width, target, gap = 8) {
  const rows = [];
  let row = [], sum = 0;
  const ar = it => (it.w && it.h ? Math.min(3, Math.max(0.4, it.w / it.h)) : 1.5);
  for (const it of items) {
    row.push(it);
    sum += ar(it);
    const hgt = (width - gap * (row.length - 1)) / sum;
    if (hgt <= target) { rows.push({ items: row, h: hgt, full: true }); row = []; sum = 0; }
  }
  if (row.length) rows.push({ items: row, h: Math.min(target, (width - gap * (row.length - 1)) / sum), full: false });
  for (const r of rows) r.ws = r.items.map(it => ar(it) * r.h);
  return rows;
}

/**
 * opts.mode: 'review' (heart and set-aside corners) | 'browse' | 'pick'
 * opts.onOpen(item, list), opts.onHeart(item), opts.onOut(item), opts.onStack(item), opts.picked (Set of ids)
 */
export function photoGrid(items, opts = {}) {
  const wrap = h('div', { class: 'jt' });
  let width = 0, rendered = 0, rows = [];
  const target = () => (opts.target || (window.innerWidth > window.innerHeight ? 190 : 170));
  const sentinel = h('div', { style: { height: '1px' } });
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '1200px 0px' });

  function tileFor(it, w, hh) {
    const fav = Work.isFav(it.id), out = Work.isOut(it.id);
    const s = seriesOf(it);
    const t = h('div', { class: 'tile' + (fav ? ' fav' : '') + (out ? ' out' : '') + (s && opts.stacks !== false ? ' stack' : '') + (it.flags & 32 && it.kind !== 'v' ? ' noimg' : ''),
      style: { width: Math.floor(w) + 'px', height: Math.floor(hh) + 'px' }, 'data-id': it.id });
    if (!(it.flags & 32)) { const im = h('img', { alt: '' }); t.append(im); lazy(im, it, 'small'); }
    else if (it.kind !== 'v') t.append(h('span', null, 'Bild'));
    if (it.kind === 'v') t.append(h('div', { class: 'film' }, h('span', null, icon('film'))));
    const al = Work.albumsOf(it.id).map(aid => Work.album(aid)).filter(Boolean);
    if (al.length) t.append(h('div', { class: 'dots' }, al.slice(0, 6).map(a => h('i', { class: 'dot', style: { background: a.color } }))));
    else if (opts.mode === 'review' && (it.flags & 1) && !out) t.append(h('span', { class: 'hint' }, 'wirkt unscharf'));
    if (s && opts.stacks !== false) t.append(h('button', { class: 'badge', type: 'button', onclick: e => { e.stopPropagation(); opts.onStack && opts.onStack(it); } }, `${s.count} ähnliche`));
    if (opts.mode === 'review' || opts.mode === 'browse') {
      if (opts.mode === 'review' || fav) {
        t.append(h('button', { class: 'corner c-heart', type: 'button', 'aria-label': 'Lieblingsbild', onclick: e => { e.stopPropagation(); if (opts.onHeart) opts.onHeart(it); } },
          h('span', null, icon('heart'))));
      }
      if (opts.mode === 'review') {
        t.append(h('button', { class: 'corner c-out', type: 'button', 'aria-label': out ? 'Zurückholen' : 'Aussortieren', onclick: e => { e.stopPropagation(); opts.onOut && opts.onOut(it); } },
          h('span', null, icon(out ? 'undo' : 'x'))));
      }
    }
    if (opts.mode === 'pick') {
      const on = opts.picked && opts.picked.has(it.id);
      t.append(h('span', { class: 'corner c-heart' }, h('span', { style: { background: on ? 'var(--accent)' : 'rgba(255,255,255,.86)', color: on ? '#fff' : '#999' } }, icon('check'))));
    }
    t.addEventListener('click', () => opts.onOpen && opts.onOpen(it, items));
    return t;
  }

  function more() {
    const stop = Math.min(rows.length, rendered + 40);
    const frag = document.createDocumentFragment();
    for (; rendered < stop; rendered++) {
      const r = rows[rendered];
      frag.append(h('div', { class: 'jt-row' }, r.items.map((it, k) => tileFor(it, r.ws[k], r.h))));
    }
    wrap.insertBefore(frag, sentinel);
    if (rendered >= rows.length) io.unobserve(sentinel);
  }

  function layout() {
    const w = wrap.clientWidth;
    if (!w || Math.abs(w - width) < 2) return;
    width = w;
    rows = rowsFor(items, w, target());
    wrap.replaceChildren(sentinel);
    rendered = 0;
    more();
    if (rendered < rows.length) io.observe(sentinel);
  }
  const ro = new ResizeObserver(() => layout());
  ro.observe(wrap);
  wrap.refresh = (newItems) => { if (newItems) items = newItems; width = 0; layout(); };
  wrap.update = (id) => {
    const old = wrap.querySelector(`.tile[data-id="${CSS.escape(id)}"]`);
    if (!old) return;
    const it = items.find(x => x.id === id);
    if (!it) return;
    const n = tileFor(it, parseFloat(old.style.width), parseFloat(old.style.height));
    const im = old.querySelector('img'), ni = n.querySelector('img');
    if (im && ni && im.src) { ni.src = im.src; ni.classList.add('on'); }
    old.replaceWith(n);
  };
  wrap.dispose = () => { ro.disconnect(); io.disconnect(); };
  return wrap;
}
