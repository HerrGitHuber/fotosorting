// The start page of her journey (concept v3, PHOTOS D-027, D-028): her name, the next time of her life to
// look at, the time river of her years. What she does with her pictures afterwards (shows, albums, years,
// new pictures) is a separate place behind "Mehr", so the two never mix on the first screen.
// Where she begins is her choice (newest, oldest or a year): nothing is chosen for her.
// Pleasure, not work (Marc, 22.12.2026; PHOTOS L-014): no word of work, nothing that counts.
import { h, icon, greeting } from '../ui.js';
import { Cat, MONTHS } from '../catalog.js';
import { Work, onChange } from '../work.js';
import { unitRep, stageLabel, favItems, planStage, sortOrder, unitsLeft, openYears } from '../model.js';
import { smallURL } from '../img.js';
import { go } from '../layers.js';
import { peekStage, stageInProgress, journeySVG, journeyText } from './stage.js';
import { playShow, dayOneShow } from './shows.js';

const showable = it => it && it.kind === 'p' && !(it.flags & 32);

export function render() {
  const el = h('div', { class: 'view' });
  let yearsOpen = false;

  const draw = () => {
    const stages = Work.s.ui.stages || [];
    const inProg = stageInProgress();
    const order = sortOrder();
    const next = inProg || peekStage();
    const left = unitsLeft();
    const dayOne = !Work.s.ui.dayoneSeen && Cat.dayone.length >= 3 && !stages.length && !inProg;
    const hello = h('p', { class: 'j-hello' }, greeting(Work.s.name) + '.');
    const kids = [];
    let cover = null;

    if (dayOne) {
      // the welcome: a small show of her pictures, ready made; her pictures are one tap away instead
      const items = Cat.dayone.slice(0, 4);
      cover = items[0];
      kids.push(hello,
        h('h1', { class: 'j-big' }, 'Eine Reise durch deine Bilder'),
        h('p', { class: 'j-facts' }, 'Zum Ankommen: eine kleine Diashow, schon vorbereitet.'),
        thumbs(items),
        h('button', { class: 'j-go', type: 'button', onclick: () => { const sh = dayOneShow(); playShow(sh.id, { first: true }); } }, '▶ Ansehen'),
        h('div', { class: 'j-row' }, h('button', { class: 'j-sec', type: 'button', onclick: () => Work.setUI({ dayoneSeen: true }) }, 'Gleich zu deinen Bildern')));
    } else if (!order && !inProg && left) {
      // where her journey begins: her decision (Marc, 22.12.2026, D-028)
      const ys = openYears();
      const nu = planStage(1, 'new')[0], ou = planStage(1, 'old')[0];
      cover = nu && unitRep(nu);
      kids.push(hello,
        h('h1', { class: 'j-big' }, 'Wo soll die Reise beginnen?'),
        h('p', { class: 'j-facts' }, 'Immer ein Bild nach dem anderen, ganz in Ruhe.'),
        h('div', { class: 'j-choice' }, tile('new', nu, 'Bei den neuesten Bildern'), tile('old', ou, 'Bei den ältesten Bildern')),
        ys.length > 1
          ? (yearsOpen
            ? h('div', { class: 'j-years' }, ys.map(y => h('button', { type: 'button', onclick: () => begin({ year: y }) }, String(y))))
            : h('button', { class: 'j-link', type: 'button', onclick: () => { yearsOpen = true; draw(); } }, 'In einem bestimmten Jahr beginnen'))
          : null);
    } else if (next) {
      // the next time of her life: its name, a glimpse of its pictures, one button
      const rest = next.units.slice(next.pos || 0);
      const items = rest.map(unitRep).filter(showable).slice(0, 4);
      cover = items[0];
      kids.push(hello,
        h('h1', { class: 'j-big' }, stageLabel(rest)),
        inProg ? h('p', { class: 'j-facts' }, 'Hier geht deine Reise weiter.') : null,
        thumbs(items),
        h('button', { class: 'j-go', type: 'button', onclick: () => go('#/etappe') }, inProg ? 'Weiter ansehen' : 'Ansehen'));
    } else if (Cat.moments.length) {
      const favs = favItems().filter(showable);
      cover = favs[0];
      kids.push(hello,
        h('h1', { class: 'j-big' }, 'Durch alle Jahre gereist'),
        h('p', { class: 'j-facts' }, 'Was du mit deinen Bildern machen kannst, findest du unter „Mehr“.'),
        thumbs(favs.slice(0, 4)),
        h('button', { class: 'j-go', type: 'button', onclick: () => go('#/mehr') }, 'Mehr'));
    }

    const bg = h('img', { class: 'j-bg', alt: '' });
    if (showable(cover)) smallURL(cover).then(u => { bg.src = u; }).catch(() => {});

    el.replaceChildren(h('div', { class: 'j-home' }, bg,
      h('div', { class: 'j-top' }, h('button', { class: 'j-more', type: 'button', onclick: () => go('#/mehr') }, icon('grid'), 'Mehr')),
      h('div', { class: 'j-main' }, ...kids),
      h('div', { class: 'j-path' }, journeySVG(), h('p', { class: 'p-text' }, journeyText()))));
  };

  function begin(order) { Work.setUI({ order }); go('#/etappe'); }

  function tile(order, u, label) {
    const it = u && unitRep(u);
    const im = h('img', { alt: '' });
    im.onload = () => im.classList.add('on');
    if (showable(it)) smallURL(it).then(x => { im.src = x; }).catch(() => {});
    const when = it && it.t ? `${MONTHS[+it.t.slice(5, 7) - 1]} ${it.t.slice(0, 4)}` : '';
    return h('button', { class: 'j-tile', type: 'button', onclick: () => begin(order) }, im, h('b', null, label), h('span', null, when || ' '));
  }

  function thumbs(items) {
    return h('div', { class: 'j-prev' }, items.map(it => {
      const im = h('img', { alt: '' });
      im.onload = () => im.classList.add('on');
      smallURL(it).then(u => { im.src = u; }).catch(() => {});
      return im;
    }));
  }

  draw();
  const off = onChange(w => { if (w === 'name' || w === 'ui' || w === 'undo') draw(); });
  return { el, dispose: off };
}
