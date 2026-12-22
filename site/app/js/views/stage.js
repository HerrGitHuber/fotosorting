// A part of her journey (internally a "stage"), after prototype P1: one picture at a time, full screen, dark.
// Swipe right "Behalten", up "Lieblingsbild", left "Weglegen"; the same as buttons below.
// The first pass is one task only, the ABC of professional photo organizers: A Lieblingsbild,
// B Behalten, C Weglegen (never deleted); albums are a later step (KNOW Research-First-Pass, D-028).
// A part is her number of pictures (Einstellungen, 40 by default) in the order she chose. Its end is a
// milestone, never a stop: "Weiter" goes straight on, "Pause" at any time (Marc: the app never patronizes).
// Pleasure, not work (Marc, 22.12.2026; PHOTOS L-014): no word of work ("Etappe", "geschafft", "sortieren"),
// nothing that counts (no "noch 33", no percent); progress is her years lighting up (PLAN Journey §5, §6).
import { h, icon } from '../ui.js';
import { Cat, momentLabel } from '../catalog.js';
import { Work } from '../work.js';
import { planStage, unitRep, stageLabel, sortOrder, yearsJourney, yearsText, favItems } from '../model.js';
import { largeURL, smallURL } from '../img.js';
import { go } from '../layers.js';
import { openBig } from '../bigview.js';
import { play } from '../player.js';
import { defaultMusic } from './shows.js';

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

/** what the next stage would be, without keeping it (for the home screen); null before she chose where to begin */
export function peekStage() {
  const st = stageInProgress();
  if (st) return st;
  if (!sortOrder()) return null;
  const units = planStage();
  return units.length ? { n: (Work.s.ui.stages || []).length + 1, units, pos: 0 } : null;
}

function startStage() {
  const st = stageInProgress();
  if (st) return st;
  if (!sortOrder()) return null;
  const units = planStage();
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
  const el = h('div', { class: 'view' });
  let st = startStage();
  if (!st) { setTimeout(() => go('#/'), 0); return { el }; }
  let phase = 'swipe', busy = false, drag = null, ended = null, endedStage = null, disposed = false;
  let lastAt = performance.now(), endAt = 0;
  let hist = [];                   // positions decided in this stage, for "Zurück"

  const advance = () => { while (st.pos < st.units.length && seen(st.units[st.pos])) st.pos++; };
  advance();

  // ------------------------------------------------------------------ drawing
  function draw() {
    if (disposed) return;
    if (phase === 'end') return drawEnd();
    if (st.pos >= st.units.length) return finish();
    const u = st.units[st.pos], it = unitRep(u);
    if (!it) { st.pos++; return draw(); }
    const m = Cat.moments[u.m];
    const stage = h('div', { class: 'sw-stage' });
    const undo = h('button', { class: 'sw-undo', type: 'button', onclick: undoLast, disabled: hist.length && Work.lastIsStage() ? null : true }, '↶ Zurück');
    el.replaceChildren(h('div', { class: 'sw' },
      h('div', { class: 'sw-bar' }, undo,
        h('div', { class: 'sw-evt' }, h('b', null, momentLabel(m))),
        h('button', { class: 'sw-pause', type: 'button', onclick: () => go('#/') }, 'Pause')),
      h('div', { class: 'sw-prog' }, h('i', { style: { width: Math.round(100 * st.pos / st.units.length) + '%' } })),
      stage,
      h('div', { class: 'sw-acts' },
        h('button', { class: 'sw-b out', type: 'button', onclick: () => fly('out') }, '← Weglegen'),
        h('button', { class: 'sw-b fav', type: 'button', onclick: () => fly('fav') }, '♥ Lieblingsbild'),
        h('button', { class: 'sw-b keep', type: 'button', onclick: () => fly('keep') }, 'Behalten →')),
      // the hint helps in the first two stages; after that she knows it
      (Work.s.ui.stages || []).length < 2
        ? h('div', { class: 'sw-hint' }, 'Wischen geht auch: nach rechts behalten, nach oben Lieblingsbild, nach links weglegen. Gelöscht wird nichts.')
        : h('div', { class: 'sw-hint' })));
    const nu = st.units.slice(st.pos + 1).find(x => !seen(x));
    if (nu && unitRep(nu)) stage.append(card(unitRep(nu), nu, 'nxt'));
    stage.append(card(it, u, 'cur'));
    layout(stage);
    bindDrag(stage, it);
    for (const x of st.units.slice(st.pos + 1, st.pos + 3)) { const r = unitRep(x); if (r && r.kind === 'p' && !(r.flags & 32)) largeURL(r).catch(() => {}); }
  }

  function card(it, u, cls) {
    const c = h('div', { class: `sw-card ${cls}`, 'data-w': it.w || 4, 'data-h': it.h || 3, 'data-id': it.id });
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
    c.append(h('div', { class: 'sw-stamp st-keep' }, 'Behalten'), h('div', { class: 'sw-stamp st-out' }, 'Weglegen'), h('div', { class: 'sw-stamp st-fav' }, '♥ Lieblingsbild'));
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
    setTimeout(() => { busy = false; if (!disposed) decide(kind); }, 330);
  }

  function decide(kind) {
    if (st.pos >= st.units.length) return;
    const u = st.units[st.pos], it = unitRep(u);
    Work.decideUnit(u.ids, it ? it.id : u.ids[0], kind);
    hist.push(st.pos);
    st.pos++;
    advance();
    // her own pace, for "etwa N Minuten" on the start page (pauses longer than two minutes do not count)
    const now = performance.now(), patch = { stage: st };
    if (now - lastAt < 120000) {
      const p = Object.assign({ n: 0, sec: 0 }, Work.s.ui.pace);
      patch.pace = { n: p.n + 1, sec: Math.round((p.sec + Math.min(30, (now - lastAt) / 1000)) * 10) / 10 };
    }
    lastAt = now;
    Work.setUI(patch);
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

  // ------------------------------------------------------------------ the end of a stage: a milestone, never a stop
  function finish() {
    const reps = st.units.map(unitRep).filter(Boolean);
    const favs = reps.filter(it => Work.isFav(it.id));
    const entry = {
      n: st.n, label: stageLabel(st.units), units: st.units.length, favs: favs.length,
      out: st.units.filter(u => u.ids.some(id => Work.isOut(id))).length,
      cover: (favs[0] || reps.find(r => r.kind === 'p') || {}).id || null,
      favIds: favs.map(f => f.id).slice(0, 80), at: new Date().toISOString(),
    };
    endedStage = st;
    Work.setUI({ stage: null, stages: (Work.s.ui.stages || []).concat([entry]) });
    ended = entry;
    phase = 'end';
    endAt = performance.now();
    draw();
  }

  /** "Weiter": the next stage at once, in the same screen */
  function next() {
    const fresh = startStage();
    if (!fresh) { go('#/'); return; }
    st = fresh; hist = []; ended = null; endedStage = null; phase = 'swipe';
    lastAt = performance.now();
    advance();
    draw();
  }

  /** "Zurück" on the end screen: the last picture of the stage comes back */
  function undoFromEnd() {
    if (!hist.length || !Work.lastIsStage() || !endedStage) return;
    Work.undoLast();
    const stages = (Work.s.ui.stages || []).slice(0, -1);
    st = endedStage;
    st.pos = hist.pop();
    Work.setUI({ stage: st, stages });
    ended = null; endedStage = null; phase = 'swipe';
    draw();
  }

  function drawEnd() {
    const favs = (ended.favIds || []).map(id => Cat.get(id)).filter(it => it && Work.isFav(it.id));
    const nextUp = peekStage();
    const units = endedStage ? endedStage.units : [];
    // the end is always beautiful pictures: her new favourites, or else what she kept of this time
    const kept = units.map(unitRep).filter(it => it && it.kind === 'p' && !(it.flags & 32) && !Work.isOut(it.id));
    const shown = favs.length ? favs : kept.slice(0, 8);
    const mos = shown.length
      ? h('div', { class: 'j-mos' }, shown.slice(0, 24).map(it => { const im = h('img', { alt: '' }); smallURL(it).then(u => { im.src = u; }).catch(() => {}); return im; }))
      : null;
    const lit = [...new Set(units.map(u => (Cat.get(u.ids[0]) || {}).y).filter(Boolean))];
    let pre, title, facts = null;
    if (!nextUp) { pre = ended.label; title = 'Durch alle Jahre gereist'; facts = 'Was du mit deinen Bildern machen kannst, findest du unter „Mehr“.'; }
    else if (favs.length) { pre = ended.label; title = favs.length === 1 ? 'Ein neues Lieblingsbild' : `${favs.length} neue Lieblingsbilder`; }
    else { pre = 'Diesmal ohne neues Lieblingsbild.'; title = ended.label; }
    const undo = h('button', { class: 'sw-undo j-undo', type: 'button', onclick: undoFromEnd, disabled: hist.length && Work.lastIsStage() ? null : true }, '↶ Zurück');
    el.replaceChildren(h('div', { class: 'j-scr j-end' }, undo, h('div', { class: 'j-panel' },
      h('p', { class: 'j-hello' }, pre),
      h('h1', { class: 'j-big' }, title),
      facts ? h('p', { class: 'j-facts' }, facts) : null,
      mos,
      nextUp
        ? h('button', { class: 'j-go', type: 'button', onclick: next }, 'Weiter')
        : h('button', { class: 'j-go', type: 'button', onclick: () => go('#/') }, 'Zur Startseite'),
      h('div', { class: 'j-row' },
        favs.length ? h('button', { class: 'j-sec', type: 'button', onclick: () => playTreasures(favs) }, '▶ Als Diashow ansehen') : null,
        nextUp ? h('button', { class: 'j-sec', type: 'button', onclick: () => go('#/') }, 'Pause') : null),
      nextUp ? h('p', { class: 'j-small' }, `Als Nächstes: ${stageLabel(nextUp.units)}`) : null,
      h('div', { class: 'j-path' }, journeySVG(lit), h('p', { class: 'p-text' }, journeyText())))));
  }

  async function playTreasures(favs) {
    let music = [];
    try { music = await defaultMusic(); } catch (e) { /* the show runs without music */ }
    const sh = { id: 'etappe-' + ended.n, title: `${ended.label}: deine Lieblingsbilder`, look: 'kenburns', speed: 'mittel', music, items: favs.map(f => f.id) };
    play(sh, favs.filter(f => f.kind === 'p'), { onEnd: () => draw() });
  }

  // keys on a PC: arrows decide, Backspace takes back; on the end screen Enter or the right arrow goes on
  const onKey = e => {
    if (document.querySelector('#layer .veil, #layer .bigroot, #layer .player')) return;
    if (phase === 'end') {
      if (e.key === 'Backspace') { e.preventDefault(); undoFromEnd(); return; }
      if ((e.key === 'Enter' || e.key === 'ArrowRight') && !(e.target && e.target.closest && e.target.closest('button'))
        && performance.now() - endAt > 700 && peekStage()) { e.preventDefault(); next(); }
      return;
    }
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

const NS = 'http://www.w3.org/2000/svg';

/** the time river: her years from the oldest (left) to the newest (right); visited years light up, the year
 *  of the next picture glows; nothing counts down (PLAN Journey §5). `lit`: years that just lit up. */
export function journeySVG(lit = []) {
  const years = yearsJourney();
  const W = 1000, H = 150, n = years.length, r = n > 40 ? 5 : 7;
  const y = x => 66 + 24 * Math.sin((x / W) * Math.PI * 2.2 + 0.6);
  const pts = [];
  for (let x = 20; x <= W - 20; x += 10) pts.push(`${x},${y(x).toFixed(1)}`);
  const nx = peekStage();
  const nu = nx && nx.units[nx.pos || 0];
  const cur = nu ? (Cat.get(nu.ids[0]) || {}).y || 0 : 0;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Deine Jahre');
  let inner = `<polyline class="p-line" points="${pts.join(' ')}"/>`;
  years.forEach((Y, k) => {
    const x = n === 1 ? W / 2 : 50 + (k * (W - 100)) / (n - 1), cy = y(x);
    const cls = Y.seen >= Y.total ? 'p-done' : Y.seen > 0 ? 'p-part' : 'p-open';
    if (Y.y === cur) inner += `<circle class="p-glow" cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r * 2.6}"/>`;
    inner += `<circle class="${cls}${lit.includes(Y.y) ? ' p-new' : ''}" cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}"/>`;
    if (Y.y === cur) inner += `<text class="p-year cur" x="${x.toFixed(1)}" y="${(cy - r - 16).toFixed(1)}" text-anchor="middle">${Y.y}</text>`;
    else if (k === 0 || k === n - 1) inner += `<text class="p-year" x="${x.toFixed(1)}" y="${(cy + r + 30).toFixed(1)}" text-anchor="middle">${Y.y}</text>`;
  });
  svg.innerHTML = inner;
  return svg;
}

/** the line under the time river: where she has been and what she found */
export function journeyText() {
  const years = yearsJourney();
  const visited = years.filter(Y => Y.seen > 0).map(Y => Y.y);
  const nf = favItems().length;
  const found = nf ? ` · ${nf === 1 ? 'ein Lieblingsbild' : nf.toLocaleString('de-DE') + ' Lieblingsbilder'} gefunden` : '';
  if (!visited.length) return 'Hier beginnt deine Reise durch die Jahre.';
  if (years.every(Y => Y.seen >= Y.total)) return 'Alle Jahre besucht' + found;
  return 'Schon besucht: ' + yearsText(visited, years.map(Y => Y.y)) + found;
}
