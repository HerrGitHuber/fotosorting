// A stage (Etappe) of her journey, after prototype P1: one picture at a time, full screen, dark.
// Swipe right "Behalten", up "Lieblingsbild", left "Aussortieren"; the same as buttons below.
// About 60 pictures, then the end: today's treasures as a short show, and the stage lights up
// on the path of the home screen (concept v3, PHOTOS D-027).
// The first pass is one task only, the ABC of professional photo organizers: A Lieblingsbild,
// B Behalten, C Aussortieren (never deleted). Albums are a separate, later step (KNOW Research-First-Pass).
import { h, icon } from '../ui.js';
import { Cat, momentLabel } from '../catalog.js';
import { Work } from '../work.js';
import { planStage, unitRep, stageLabel } from '../model.js';
import { largeURL, smallURL } from '../img.js';
import { go } from '../layers.js';
import { openBig } from '../bigview.js';
import { play } from '../player.js';
import { defaultMusic } from './shows.js';

export const LIMIT = 60;
const DAY = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const seen = u => u.ids.every(id => Work.isSeen(id));

/** the stage in progress (without making one) */
export function stageInProgress() {
  const st = Work.s.ui.stage;
  if (!st || !Array.isArray(st.units)) return null;
  let pos = st.pos || 0;
  while (pos < st.units.length && seen(st.units[pos])) pos++;
  return pos < st.units.length ? st : null;
}

/** what the next stage would be, without keeping it (for the home screen) */
export function peekStage() {
  const st = stageInProgress();
  if (st) return st;
  const units = planStage(LIMIT);
  return units.length ? { n: (Work.s.ui.stages || []).length + 1, units, pos: 0 } : null;
}

function startStage() {
  const st = stageInProgress();
  if (st) return st;
  const units = planStage(LIMIT);
  if (!units.length) return null;
  const fresh = { n: (Work.s.ui.stages || []).length + 1, units, pos: 0, started: new Date().toISOString() };
  Work.setUI({ stage: fresh });
  return fresh;
}

function dateOf(it) {
  if (!it.t) return Work.guess(it.id) ? 'ungefähr ' + Work.guess(it.id) : 'ohne Datum';
  return DAY.format(Date.parse(it.t.slice(0, 10) + 'T12:00:00Z'));
}

export function render() {
  const st = startStage();
  const el = h('div', { class: 'view' });
  if (!st) { setTimeout(() => go('#/'), 0); return { el }; }
  let phase = 'swipe', busy = false, drag = null, ended = null, disposed = false;
  const hist = [];                 // positions decided in this sitting, for "Zurück"

  const advance = () => { while (st.pos < st.units.length && seen(st.units[st.pos])) st.pos++; };
  advance();

  // ------------------------------------------------------------------ drawing
  function draw() {
    if (disposed) return;
    if (phase === 'end') return drawEnd();
    if (phase === 'bye') return drawBye();
    if (st.pos >= st.units.length) return finish();
    const u = st.units[st.pos], it = unitRep(u);
    if (!it) { st.pos++; return draw(); }
    const m = Cat.moments[u.m];
    const stage = h('div', { class: 'sw-stage' });
    const undo = h('button', { class: 'sw-undo', type: 'button', onclick: undoLast, disabled: hist.length && Work.lastIsStage() ? null : true }, '↶ Zurück');
    el.replaceChildren(h('div', { class: 'sw' },
      h('div', { class: 'sw-bar' }, undo,
        h('div', { class: 'sw-evt' }, h('b', null, momentLabel(m)), h('span', null, `Etappe ${st.n} · noch ${st.units.length - st.pos} ${st.units.length - st.pos === 1 ? 'Bild' : 'Bilder'}`)),
        h('button', { class: 'sw-pause', type: 'button', onclick: () => go('#/') }, 'Pause')),
      h('div', { class: 'sw-prog' }, h('i', { style: { width: Math.round(100 * st.pos / st.units.length) + '%' } })),
      stage,
      h('div', { class: 'sw-acts' },
        h('button', { class: 'sw-b out', type: 'button', onclick: () => fly('out') }, '← Aussortieren'),
        h('button', { class: 'sw-b fav', type: 'button', onclick: () => fly('fav') }, '♥ Lieblingsbild'),
        h('button', { class: 'sw-b keep', type: 'button', onclick: () => fly('keep') }, 'Behalten →')),
      h('div', { class: 'sw-hint' }, 'Wischen geht auch: nach rechts behalten, nach oben Lieblingsbild, nach links aussortieren. Nichts wird gelöscht.')));
    const nu = st.units.slice(st.pos + 1).find(x => !seen(x));
    if (nu && unitRep(nu)) stage.append(card(unitRep(nu), nu, 'nxt'));
    stage.append(card(it, u, 'cur'));
    layout(stage);
    bindDrag(stage, it);
    for (const x of st.units.slice(st.pos + 1, st.pos + 3)) { const r = unitRep(x); if (r && r.kind === 'p' && !(r.flags & 32)) largeURL(r).catch(() => {}); }
  }

  function card(it, u, cls) {
    const c = h('div', { class: `sw-card ${cls}`, 'data-w': it.w || 4, 'data-h': it.h || 3 });
    if (it.kind === 'v' || (it.flags & 32)) {
      c.append(h('div', { class: 'film' }, icon(it.kind === 'v' ? 'film' : 'one'), h('div', null, it.kind === 'v' ? 'Ein Film · antippen zum Abspielen' : 'Antippen zum Ansehen')));
    } else {
      const img = h('img', { class: 'ph', alt: '', draggable: 'false' });
      (cls === 'cur' ? largeURL(it) : smallURL(it)).then(url => { img.src = url; })
        .catch(e => { if (e && e.name === 'DiskGone') window.dispatchEvent(new CustomEvent('disk-gone')); });
      c.append(img);
    }
    if (cls !== 'cur') return c;
    c.append(h('div', { class: 'sw-meta' }, dateOf(it)));
    if (it.flags & 1) c.append(h('div', { class: 'sw-badge' }, 'Wirkt unscharf'));
    else if (it.flags & 2) c.append(h('div', { class: 'sw-badge' }, 'Sehr dunkel'));
    c.append(h('div', { class: 'sw-stamp st-keep' }, 'Behalten'), h('div', { class: 'sw-stamp st-out' }, 'Aussortieren'), h('div', { class: 'sw-stamp st-fav' }, '♥ Lieblingsbild'));
    if (u.ids.length > 1) {
      const ths = h('div', { class: 'sw-ths' });
      for (const id of u.ids.slice(0, 8)) {
        const x = Cat.get(id); if (!x) continue;
        const im = h('img', { alt: '' });
        smallURL(x).then(url => { im.src = url; }).catch(() => {});
        ths.append(h('button', { type: 'button', class: id === it.id ? 'on' : '', 'aria-label': 'Diese Aufnahme nehmen', onclick: e => { e.stopPropagation(); pickInSeries(u, id); } }, im));
      }
      c.append(h('div', { class: 'sw-strip' }, h('p', null, `${u.ids.length} ähnliche Aufnahmen · die schönste antippen`), ths));
    }
    return c;
  }

  function pickInSeries(u, id) {
    const first = u.ids[0];
    Work.setUI({ seriesPick: Object.assign({}, Work.s.ui.seriesPick || {}, { [first]: id }) });
    draw();
  }

  function layout(stage) {
    const box = stage.getBoundingClientRect();
    for (const c of stage.querySelectorAll('.sw-card')) {
      const a = (+c.dataset.w || 4) / (+c.dataset.h || 3);
      const mw = Math.max(120, box.width - 28), mh = Math.max(120, box.height - 20);
      let w = Math.min(mw, mh * a), hh = w / a;
      if (hh > mh) { hh = mh; w = hh * a; }
      c.style.width = Math.round(w) + 'px';
      c.style.height = Math.round(hh) + 'px';
      c.style.transform = c.classList.contains('nxt') ? 'translate(-50%,-50%) scale(.94) translateY(16px)' : 'translate(-50%,-50%)';
    }
  }

  // ------------------------------------------------------------------ swiping
  function setStamps(c, dx, dy) {
    const cl = v => Math.max(0, Math.min(1, v));
    const up = Math.abs(dy) > Math.abs(dx);
    c.querySelector('.st-keep').style.opacity = up ? 0 : cl(dx / 110);
    c.querySelector('.st-out').style.opacity = up ? 0 : cl(-dx / 110);
    c.querySelector('.st-fav').style.opacity = up ? cl(-dy / 100) : 0;
  }

  function bindDrag(stage, it) {
    stage.onpointerdown = e => {
      const c = e.target.closest('.sw-card.cur');
      if (!c || busy || e.target.closest('.sw-ths') || (e.button !== undefined && e.button > 0)) return;
      drag = { x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, dy: 0, c, id: e.pointerId, moved: false };
      try { c.setPointerCapture(e.pointerId); } catch (_) { /* */ }
      c.style.transition = 'none';
    };
    stage.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.dx = e.clientX - drag.x; drag.dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(drag.dx, drag.dy) < 8) return;
      drag.moved = true;
      drag.c.style.transform = `translate(calc(-50% + ${drag.dx}px), calc(-50% + ${drag.dy}px)) rotate(${drag.dx * 0.045}deg)`;
      setStamps(drag.c, drag.dx, drag.dy);
    };
    const up = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      if (!d.moved) { if (e.type === 'pointerup' && (it.kind === 'v' || (it.flags & 32))) openDetail(it); return; }
      const dt = Math.max(1, performance.now() - d.t), vx = d.dx / dt, vy = d.dy / dt;
      let kind = null;
      if (Math.abs(d.dy) > Math.abs(d.dx)) { if (d.dy < -100 || (vy < -0.7 && d.dy < -40)) kind = 'fav'; }
      else if (d.dx > 110 || (vx > 0.7 && d.dx > 40)) kind = 'keep';
      else if (d.dx < -110 || (vx < -0.7 && d.dx < -40)) kind = 'out';
      if (kind) fly(kind, d);
      else { d.c.style.transition = 'transform .25s ease'; d.c.style.transform = 'translate(-50%,-50%)'; setStamps(d.c, 0, 0); }
    };
    stage.onpointerup = up;
    stage.onpointercancel = up;
  }

  function openDetail(it) {
    openBig(it, [it], { onChange: () => draw() });
  }

  function fly(kind, d) {
    if (busy || phase !== 'swipe') return;
    const c = el.querySelector('.sw-card.cur');
    if (!c) return;
    busy = true;
    const dx = d ? d.dx : 0, dy = d ? d.dy : 0;
    setStamps(c, kind === 'keep' ? 200 : kind === 'out' ? -200 : 0, kind === 'fav' ? -200 : 0);
    c.style.transition = 'transform .32s ease-in, opacity .32s ease-in';
    const t = kind === 'keep' ? `translate(calc(-50% + 75vw), calc(-50% + ${dy}px)) rotate(16deg)`
      : kind === 'out' ? `translate(calc(-50% - 75vw), calc(-50% + ${dy}px)) rotate(-16deg)`
        : `translate(calc(-50% + ${dx}px), calc(-50% - 85vh))`;
    requestAnimationFrame(() => { c.style.transform = t; c.style.opacity = '0'; });
    const nx = el.querySelector('.sw-card.nxt');
    if (nx) { nx.style.transition = 'transform .3s ease, opacity .3s ease'; nx.style.opacity = '1'; nx.style.transform = 'translate(-50%,-50%) scale(1)'; }
    try { if (kind === 'fav' && navigator.vibrate) navigator.vibrate(12); } catch (_) { /* */ }
    setTimeout(() => { busy = false; decide(kind); }, 330);
  }

  function decide(kind) {
    if (st.pos >= st.units.length) return;
    const u = st.units[st.pos], it = unitRep(u);
    Work.decideUnit(u.ids, it ? it.id : u.ids[0], kind);
    hist.push(st.pos);
    st.pos++;
    advance();
    Work.setUI({ stage: st });
    draw();
  }

  function undoLast() {
    if (!hist.length || !Work.lastIsStage()) return;
    Work.undoLast();
    st.pos = hist.pop();
    Work.setUI({ stage: st });
    phase = 'swipe';
    draw();
  }

  // ------------------------------------------------------------------ the end of the stage
  function finish() {
    const reps = st.units.map(unitRep).filter(Boolean);
    const favs = reps.filter(it => Work.isFav(it.id));
    const entry = {
      n: st.n, label: stageLabel(st.units), units: st.units.length, favs: favs.length,
      out: st.units.filter(u => u.ids.some(id => Work.isOut(id))).length,
      cover: (favs[0] || reps.find(r => r.kind === 'p') || {}).id || null,
      favIds: favs.map(f => f.id).slice(0, 80), at: new Date().toISOString(),
    };
    Work.setUI({ stage: null, stages: (Work.s.ui.stages || []).concat([entry]) });
    ended = entry;
    phase = 'end';
    draw();
  }

  function drawEnd() {
    const favs = (ended.favIds || []).map(id => Cat.get(id)).filter(Boolean);
    const mos = h('div', { class: 'j-mos' }, favs.slice(0, 24).map(it => { const im = h('img', { alt: '' }); smallURL(it).then(u => { im.src = u; }).catch(() => {}); return im; }));
    const panel = favs.length
      ? h('div', { class: 'j-panel' }, h('p', { class: 'j-hello' }, 'Geschafft.'),
        h('h1', { class: 'j-big' }, favs.length === 1 ? 'Ein Lieblingsbild aus dieser Etappe' : `${favs.length} Lieblingsbilder aus dieser Etappe`),
        h('p', { class: 'j-facts' }, ended.label),
        mos,
        h('button', { class: 'j-go', type: 'button', onclick: () => playTreasures(favs) }, '▶ Deine Schätze von heute'), h('br'),
        h('button', { class: 'j-sec', type: 'button', onclick: () => { phase = 'bye'; draw(); } }, 'Ohne Diashow weiter'))
      : h('div', { class: 'j-panel' }, h('p', { class: 'j-hello' }, 'Geschafft.'),
        h('h1', { class: 'j-big' }, 'Diesmal war kein Lieblingsbild dabei'),
        h('p', { class: 'j-facts' }, 'Auch das ist eine Entscheidung. Alle Bilder bleiben in deiner Sammlung.'),
        h('button', { class: 'j-go', type: 'button', onclick: () => { phase = 'bye'; draw(); } }, 'Weiter'));
    el.replaceChildren(h('div', { class: 'j-scr' }, panel));
  }

  async function playTreasures(favs) {
    let music = [];
    try { music = await defaultMusic(); } catch (e) { /* the show runs without music */ }
    const sh = { id: 'etappe-' + ended.n, title: 'Deine Schätze von heute', look: 'kenburns', speed: 'mittel', music, items: favs.map(f => f.id) };
    play(sh, favs.filter(f => f.kind === 'p'), { onEnd: () => { phase = 'bye'; draw(); } });
  }

  function drawBye() {
    const next = peekStage();
    const done = (Work.s.ui.stages || []).length;
    const path = h('div', { class: 'j-path' }, pathSVG(done, !!next));
    el.replaceChildren(h('div', { class: 'j-scr' }, h('div', { class: 'j-panel' },
      h('p', { class: 'j-hello' }, 'Für heute geschafft.'),
      h('h1', { class: 'j-big', style: { fontSize: 'clamp(30px,4.4vw,44px)' } }, next ? 'Nächstes Mal: ' + stageLabel(next.units) : 'Alles durchgesehen'),
      h('p', { class: 'j-facts' }, next ? 'Es geht genau dort weiter.' : 'Jedes Bild hat seinen Platz gefunden.'),
      path,
      h('button', { class: 'j-go', type: 'button', onclick: () => go('#/') }, 'Zur Startseite'), h('br'),
      next ? h('button', { class: 'j-sec', type: 'button', onclick: () => { location.hash = '#/etappe/' + Date.now(); } }, 'Noch eine Etappe') : null)));
  }

  // keys on a PC: arrows decide, Backspace takes back
  const onKey = e => {
    if (phase !== 'swipe' || document.querySelector('#layer .veil, #layer .bigroot, #layer .player')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); fly('keep'); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); fly('out'); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); fly('fav'); }
    else if (e.key === 'Backspace') { e.preventDefault(); undoLast(); }
  };
  const onResize = () => { const s = el.querySelector('.sw-stage'); if (s) layout(s); };
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  requestAnimationFrame(draw);
  return { el, dispose: () => { disposed = true; document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); } };
}

/** the path of finished stages: a gentle wave, one light per stage, the next one glowing (never what is left) */
export function pathSVG(done, hasNext) {
  const W = 1000, H = 130, show = Math.min(done, 28), n = show + (hasNext ? 1 : 0);
  const y = x => 66 + 26 * Math.sin((x / W) * Math.PI * 2.2 + 0.6);
  const pts = [];
  for (let x = 20; x <= W - 20; x += 10) pts.push(`${x},${y(x).toFixed(1)}`);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', done ? `${done} Etappen geschafft` : 'Der Weg beginnt hier');
  let inner = `<polyline class="p-line" points="${pts.join(' ')}"/>`;
  for (let k = 0; k < n; k++) {
    const x = n === 1 ? W / 2 : 50 + (k * (W - 100)) / Math.max(1, n - 1);
    const cy = y(x).toFixed(1);
    const isNext = hasNext && k === n - 1;
    inner += isNext
      ? `<circle class="p-glow" cx="${x.toFixed(1)}" cy="${cy}" r="18"/><circle class="p-next" cx="${x.toFixed(1)}" cy="${cy}" r="10"/>`
      : `<circle class="p-done" cx="${x.toFixed(1)}" cy="${cy}" r="10"/>`;
  }
  svg.innerHTML = inner;
  return svg;
}
