// Durchsehen: one moment at a time, on the light table or one picture after the other.
import { h, icon, btn, topbar, toast, sheet } from '../ui.js';
import { Cat, momentLabel, plural } from '../catalog.js';
import { Work } from '../work.js';
import { visible, nextMoment, progress, suggestFor, repOf } from '../model.js';
import { photoGrid } from '../grid.js';
import { albumBar } from '../albumbar.js';
import { openBig, seriesSheet, swipe } from '../bigview.js';
import { ready, fill } from '../img.js';
import { go } from '../layers.js';

let sessionStart = Date.now(), sessionMoments = 0, offeredBreak = false;

export function render(mi) {
  const el = h('div', { class: 'view' });
  if (mi == null || !Cat.moments[mi]) {
    const nm = nextMoment(Work.s.ui.lastMoment || 0);
    if (!nm) return allDone(el);
    mi = nm.i;
  }
  const m = Cat.moments[mi];
  Work.s.ui.lastMoment = mi;
  let mode = Work.s.ui.reviewMode || 'table';
  let single = 0;
  let items = visible(m.items);
  const ids = () => m.items.filter(it => !Work.isOut(it.id)).map(it => it.id);

  function draw() {
    items = visible(m.items);
    const p = progress();
    const seg = h('div', { class: 'seg' },
      h('button', { class: mode === 'table' ? 'on' : '', type: 'button', onclick: () => { mode = 'table'; Work.setUI({ reviewMode: mode }); draw(); } }, 'Alle auf einen Blick'),
      h('button', { class: mode === 'single' ? 'on' : '', type: 'button', onclick: () => { mode = 'single'; Work.setUI({ reviewMode: mode }); draw(); } }, 'Eins nach dem anderen'));
    const head = topbar({ back: () => go('#/'), title: momentLabel(m), sub: `Moment ${(mi + 1).toLocaleString('de-DE')} von ${Cat.moments.length.toLocaleString('de-DE')} · ${plural(items.length, 'Bild', 'Bilder')}`, right: seg });
    const body = mode === 'table' ? table() : one();
    el.className = 'view' + (mode === 'single' && single < items.length ? ' fill' : '');
    const foot = h('div', { class: 'foot' },
      mi > 0 ? btn('Voriger Moment', () => go(`#/durchsehen/${mi - 1}`), { cls: 'quiet', icon: 'back' }) : null,
      h('div', { class: 'spacer' }),
      h('span', { class: 'muted small' }, `${p.done.toLocaleString('de-DE')} von ${p.total.toLocaleString('de-DE')} angesehen`),
      btn('Weiter', next, { cls: 'primary big', icon: 'next' }));
    el.replaceChildren(head, body, foot);
  }

  function table() {
    const page = h('div', { class: 'page' });
    if (!Work.s.ui.tableHintSeen) {
      page.append(h('div', { class: 'card', style: { padding: '14px 18px', marginTop: '14px', display: 'flex', gap: '14px', alignItems: 'center' } },
        h('div', { style: { flex: 1 } }, 'Tippe auf das ', h('b', null, 'Herz'), ' bei deinen Lieblingsbildern und auf das ', h('b', null, '✕'), ' bei misslungenen. Alle anderen bleiben einfach erhalten. Ein Bild antippen zeigt es groß.'),
        btn('Verstanden', () => { Work.setUI({ tableHintSeen: true }); draw(); }, { cls: 'quiet' })));
    }
    const bar = albumBar(ids, { lead: 'In welches Album gehört dieser Moment? Ein Tipp legt alle Bilder hinein.', suggest: () => suggestFor(m), onChange: () => grid.refresh() });
    page.append(bar);
    const grid = photoGrid(items, {
      mode: 'review',
      onHeart: it => { const on = !Work.isFav(it.id); Work.setFav(groupIds(it), on); grid.update(it.id); bar.refresh(); },
      onOut: it => { const on = !Work.isOut(it.id); Work.setOut(groupIds(it), on); toast(on ? 'Aussortiert' : 'Zurückgeholt'); grid.update(it.id); bar.refresh(); },
      onStack: it => seriesSheet(it).then(ch => { if (ch) draw(); }),
      onOpen: (it, list) => openBig(it, list, { onChange: () => { grid.refresh(visible(m.items)); bar.refresh(); } }),
    });
    page.append(grid);
    return page;
  }

  // hearts and set-aside act on what the tile stands for; for a series only on the visible one
  function groupIds(it) { return [it.id]; }

  function one() {
    if (single >= items.length) return endOfMoment();
    const it = items[single];
    const wrap = h('div', { class: 'bigbody' });
    const stage = h('div', { class: 'stage' });
    const label = h('div', { class: 'label' });
    const img = h('img', { alt: '' });
    img.dataset.keep = '1';
    if (it.kind === 'v') stage.append(h('div', { class: 'tile', style: { width: '60%', height: '60%', position: 'absolute', inset: 0, margin: 'auto' } }, h('div', { class: 'film' }, h('span', null, icon('film')))));
    else { stage.append(img); fill(img, it, 'small').then(() => ready(it)).then(u => { if (img.isConnected) img.src = u; }).catch(() => {}); }
    stage.append(label);
    const nextIt = items[single + 1];
    if (nextIt && nextIt.kind === 'p') ready(nextIt).catch(() => {});
    const fav = Work.isFav(it.id), out = Work.isOut(it.id);
    const act = (kind) => {
      const colors = { out: '#5c574f', keep: '#1d6b6f', fav: '#d6453d' };
      label.textContent = kind === 'out' ? 'Aussortiert' : kind === 'fav' ? 'Lieblingsbild' : 'Behalten';
      label.style.background = colors[kind];
      label.style.opacity = '1';
      img.style.transform = kind === 'out' ? 'translateX(-60px) rotate(-3deg)' : kind === 'keep' ? 'translateX(60px) rotate(3deg)' : 'translateY(-40px)';
      img.style.opacity = '0.4';
      if (kind === 'out') { Work.setOut([it.id], true); toast('Aussortiert'); }
      else if (kind === 'fav') { if (!Work.isFav(it.id)) Work.setFav([it.id], true); }
      else if (Work.isOut(it.id)) Work.setOut([it.id], false);
      Work.markSeen([it.id]);
      setTimeout(() => { single++; draw(); }, 280);
    };
    swipe(stage, d => act(d === 1 ? 'out' : 'keep'), { up: () => act('fav') });
    const tools = h('div', { class: 'tools' },
      btn('Aussortieren', () => act('out'), { icon: 'x', cls: out ? 'out-on' : '' }),
      btn('Lieblingsbild', () => act('fav'), { icon: fav ? 'heart' : 'heartline', cls: fav ? 'fav-on' : '' }),
      btn('Behalten', () => act('keep'), { icon: 'check', cls: 'primary' }),
      btn('Groß ansehen', () => openBig(it, items, { onChange: () => draw() }), { cls: 'quiet' }));
    const bar = albumBar(() => [it.id], { lead: 'In welchem Album?', suggest: () => { const prev = items[single - 1]; return prev ? Work.albumsOf(prev.id) : suggestFor(m); } });
    wrap.append(stage, h('div', { class: 'side' },
      h('div', { class: 'muted hint-line' }, `Bild ${single + 1} von ${items.length}. Wischen geht auch: nach links aussortieren, nach rechts behalten, nach oben Lieblingsbild.`),
      tools, bar));
    return wrap;
  }

  function endOfMoment() {
    const page = h('div', { class: 'page' });
    page.append(h('div', { class: 'card', style: { padding: '22px', marginTop: '18px' } },
      h('h2', null, 'Alle Bilder dieses Moments gesehen'),
      h('p', { class: 'muted', style: { margin: '8px 0 6px' } }, 'Möchtest du die Bilder noch in ein Album legen? Sonst einfach „Weiter“.'),
      albumBar(ids, { suggest: () => suggestFor(m) }),
      h('div', { class: 'row', style: { marginTop: '12px' } }, btn('Noch einmal von vorn', () => { single = 0; draw(); }, { cls: 'quiet' }))));
    const g = photoGrid(items, { mode: 'browse', stacks: false, onOpen: (it, list) => openBig(it, list, { onChange: () => draw() }) });
    page.append(g);
    return page;
  }

  async function next() {
    Work.markSeen(m.items.map(it => it.id));
    sessionMoments++;
    const nm = nextMoment(mi + 1);
    if (!nm) { go('#/durchsehen'); return; }
    if (!offeredBreak && Date.now() - sessionStart > 20 * 60000 && sessionMoments >= 3) {
      offeredBreak = true;
      const stay = await sheet((box, close) => {
        box.append(h('h2', null, 'Schön für heute?'),
          h('p', { class: 'muted' }, `Heute hast du ${plural(sessionMoments, 'Moment', 'Momente')} durchgesehen. Alles ist gespeichert; beim nächsten Mal geht es genau hier weiter.`),
          h('div', { class: 'row end' }, btn('Für heute aufhören', () => close(false), { cls: 'quiet' }), btn('Noch ein bisschen', () => close(true), { cls: 'primary' })));
      });
      if (stay === false) { go('#/'); return; }
    }
    go(`#/durchsehen/${nm.i}`);
  }

  draw();
  return { el };
}

function allDone(el) {
  el.append(topbar({ back: () => go('#/'), title: 'Durchsehen' }),
    h('div', { class: 'page' }, h('div', { class: 'card', style: { padding: '28px', marginTop: '20px' } },
      h('h1', null, 'Alles durchgesehen!'),
      h('p', { class: 'muted', style: { margin: '10px 0 20px' } }, 'Jedes Bild hat seinen Platz. Zeit für eine Diashow?'),
      h('div', { class: 'row' }, btn('Zu meinen Diashows', () => go('#/diashows'), { cls: 'primary big', icon: 'shows' }), btn('Zum Regal', () => go('#/regal'), { icon: 'shelf' })))));
  return { el };
}

export function resetSession() { sessionStart = Date.now(); sessionMoments = 0; offeredBreak = false; }
export { repOf };
