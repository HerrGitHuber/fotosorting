// Small building blocks: elements, icons, sheets, the undo message.
import { Work } from './work.js';
import { openLayer } from './layers.js';

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

const P = {
  back: '<path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  next: '<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  heart: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="currentColor"/>',
  heartline: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="none" stroke="currentColor" stroke-width="2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  shelf: '<path d="M3 20h18M5 20V6h4v14M10 20V4h4v16M15 20l3-13 3.5.8-3 12.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  shows: '<rect x="3" y="5" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 9v5l4.5-2.5z" fill="currentColor"/>',
  river: '<path d="M3 17c3-4 5 1 8-3s5-1 7-5 2-3 3-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="6" cy="15" r="2" fill="currentColor"/><circle cx="12" cy="13" r="2" fill="currentColor"/><circle cx="18" cy="9" r="2" fill="currentColor"/>',
  newpic: '<rect x="3" y="6" width="14" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 17l4-4 3 3 2-2 3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M19 2v6M16 5h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  title: '<path d="M4 7V5h16v2M12 5v14M9 19h6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  disk: '<rect x="4" y="3" width="16" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="11" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16.5" cy="17.5" r="1.2" fill="currentColor"/>',
  film: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  undo: '<path d="M9 14L4 9l5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 9h10a6 6 0 0 1 0 12h-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  gear: '<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.2 5.2l2.1 2.1M16.7 16.7l2.1 2.1M5.2 18.8l2.1-2.1M16.7 7.3l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  stack: '<rect x="3" y="7" width="13" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 4h12a2 2 0 0 1 2 2v12" fill="none" stroke="currentColor" stroke-width="2"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5" fill="currentColor"/><rect x="13" y="4" width="7" height="7" rx="1.5" fill="currentColor"/><rect x="4" y="13" width="7" height="7" rx="1.5" fill="currentColor"/><rect x="13" y="13" width="7" height="7" rx="1.5" fill="currentColor"/>',
  one: '<rect x="5" y="4" width="14" height="16" rx="2" fill="currentColor"/>',
  music: '<path d="M9 18V6l11-2v12" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="17.5" cy="16" r="2.5" fill="currentColor"/>',
  flag: '<path d="M6 21V4M6 4h11l-2 4 2 4H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  home: '<path d="M4 11l8-7 8 7M6 10v10h12V10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
};
export function icon(name, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = P[name] || '';
  return s;
}

export function btn(label, onclick, opt = {}) {
  return h('button', { class: 'btn ' + (opt.cls || ''), onclick, type: 'button', 'aria-label': opt.aria || null, disabled: opt.disabled || null },
    opt.icon ? icon(opt.icon) : null, label);
}

export function topbar({ back, title, sub, right }) {
  return h('header', { class: 'top' },
    back ? btn('', back, { cls: 'quiet back', icon: 'back', aria: 'Zurück' }) : null,
    h('div', { class: 'title' }, h('h2', null, title), sub ? h('div', { class: 'muted' }, sub) : null),
    right || null);
}

// ------------------------------------------------------------------ sheets
const layer = () => document.getElementById('layer');
export function sheet(build, opt = {}) {
  return new Promise(resolve => {
    const veil = h('div', { class: 'veil' + (opt.center ? ' center' : '') });
    const box = h('div', { class: 'sheet', role: 'dialog' });
    hideToast();
    let done = false;
    const finish = v => { if (done) return; done = true; veil.remove(); resolve(v); };
    const closeLayer = openLayer(() => finish(undefined));
    const close = v => { closeLayer(); finish(v); };
    veil.addEventListener('click', e => { if (e.target === veil && !opt.modal) close(undefined); });
    build(box, close);
    veil.append(box);
    layer().append(veil);
    const f = box.querySelector('input');
    if (f) setTimeout(() => f.focus(), 80);
  });
}

export function ask({ title, text, yes, no = 'Abbrechen', danger = false }) {
  return sheet((box, close) => {
    box.append(h('h2', null, title));
    if (text) box.append(h('p', { class: 'muted' }, text));
    box.append(h('div', { class: 'row end' }, no ? btn(no, () => close(false), { cls: 'quiet' }) : null, btn(yes, () => close(true), { cls: danger ? 'primary' : 'primary' })));
  });
}

export function askText({ title, text, value = '', placeholder = '', ok = 'Fertig', max = 60, multiline = false }) {
  return sheet((box, close) => {
    box.append(h('h2', null, title));
    if (text) box.append(h('p', { class: 'muted' }, text));
    const input = multiline ? h('textarea', { rows: 3, placeholder, maxlength: max }) : h('input', { type: 'text', placeholder, maxlength: max, enterkeyhint: 'done', autocomplete: 'off' });
    input.value = value;
    const submit = () => close(input.value.trim());
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); submit(); } });
    box.append(input, h('div', { class: 'row end' }, btn('Abbrechen', () => close(null), { cls: 'quiet' }), btn(ok, submit, { cls: 'primary' })));
  });
}

export function choose({ title, text, options }) {
  return sheet((box, close) => {
    box.append(h('h2', null, title));
    if (text) box.append(h('p', { class: 'muted' }, text));
    box.append(h('div', { class: 'pick-list' }, options.map(o => btn(o.label, () => close(o.value), { icon: o.icon, cls: o.cls }))));
    box.append(h('div', { class: 'row end' }, btn('Abbrechen', () => close(null), { cls: 'quiet' })));
  });
}

// ------------------------------------------------------------------ message with "Rückgängig"
let toastEl = null, toastTimer = null;
export function toast(text, { undo = true, ms = 6000 } = {}) {
  if (toastEl) toastEl.remove();
  clearTimeout(toastTimer);
  toastEl = h('div', { class: 'toast', role: 'status' }, h('span', null, text),
    undo ? btn('Rückgängig', () => { const l = Work.undoLast(); hideToast(); if (l) toast(`„${l}“ rückgängig gemacht`, { undo: false, ms: 2500 }); }, { icon: 'undo' }) : null);
  layer().append(toastEl);
  toastTimer = setTimeout(hideToast, ms);
}
export function hideToast() { if (toastEl) { toastEl.remove(); toastEl = null; } }

// ------------------------------------------------------------------ calm full-screen notices
export function notice({ title, text, icon: ic = 'disk', action, actionLabel, busy = false, second, detail = null }) {
  const box = h('div', { class: 'notice' }, h('div', { class: 'box' },
    busy ? h('div', { class: 'spin' }) : icon(ic, 'big'),
    h('h1', null, title), text ? h('p', null, text) : null,
    action ? h('div', { class: 'row', style: { justifyContent: 'center' } }, second || null, btn(actionLabel, action, { cls: 'primary big' })) : null,
    detail));
  layer().append(box);
  return () => box.remove();
}

export function greeting(name) {
  const hr = new Date().getHours();
  const g = hr < 11 ? 'Guten Morgen' : hr < 17 ? 'Guten Tag' : 'Guten Abend';
  return name ? `${g}, ${name}` : g;
}
