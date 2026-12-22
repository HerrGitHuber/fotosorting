// The start page of her journey (concept v3, PHOTOS D-027): her name, ONE next step, the path so far.
// Sorting her pictures is the app; everything you do with them afterwards (shows, albums, years,
// new pictures) is a separate place behind "Mehr", so the two never mix on the first screen.
import { h, icon, greeting } from '../ui.js';
import { Cat } from '../catalog.js';
import { Work, onChange } from '../work.js';
import { unitRep, stageLabel, stageMinutes, favItems } from '../model.js';
import { smallURL } from '../img.js';
import { go } from '../layers.js';
import { peekStage, stageInProgress, pathSVG } from './stage.js';
import { playShow, dayOneShow } from './shows.js';

const nf = n => n.toLocaleString('de-DE');

export function render() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const stages = Work.s.ui.stages || [];
    const inProg = stageInProgress();
    const next = inProg || peekStage();
    const dayOne = !Work.s.ui.dayoneSeen && Cat.dayone.length >= 3 && !stages.length && !inProg;
    const hello = h('p', { class: 'j-hello' }, greeting(Work.s.name) + '.');
    const kids = [];
    let previewItems = [];

    if (dayOne) {
      previewItems = Cat.dayone.slice(0, 4);
      kids.push(hello,
        h('h1', { class: 'j-big' }, 'Eine Reise durch deine Bilder'),
        h('p', { class: 'j-facts' }, 'Zum Ankommen: eine kleine Diashow, schon vorbereitet.'),
        thumbs(previewItems),
        h('button', { class: 'j-go', type: 'button', onclick: () => { const sh = dayOneShow(); playShow(sh.id, { first: true }); } }, '▶ Ansehen'), h('br'),
        h('button', { class: 'j-sec', type: 'button', onclick: () => { Work.setUI({ dayoneSeen: true }); go('#/etappe'); } }, 'Gleich mit dem Sortieren beginnen'));
    } else if (next) {
      const left = next.units.slice(next.pos || 0);
      previewItems = left.map(unitRep).filter(it => it && it.kind === 'p' && !(it.flags & 32)).slice(0, 4);
      kids.push(hello,
        h('h1', { class: 'j-big' }, inProg ? 'Weiter mit deiner Etappe' : 'Deine nächste Etappe'),
        h('p', { class: 'j-facts' }, `${stageLabel(next.units)} · etwa ${stageMinutes(left.length)} Minuten`),
        thumbs(previewItems),
        h('button', { class: 'j-go', type: 'button', onclick: () => go('#/etappe') }, inProg ? 'Weiter' : 'Los geht’s'));
      if (!stages.length && !inProg) kids.push(h('p', { class: 'j-small' }, headStart()));
    } else if (Cat.moments.length) {
      const favs = favItems().filter(it => it.kind === 'p');
      previewItems = favs.slice(0, 4);
      kids.push(hello,
        h('h1', { class: 'j-big' }, 'Alles durchgesehen'),
        h('p', { class: 'j-facts' }, 'Jedes Bild hat seinen Platz gefunden. Mit deinen Bildern etwas machen kannst du unter „Mehr“.'),
        thumbs(previewItems),
        h('button', { class: 'j-go', type: 'button', onclick: () => go('#/mehr') }, 'Mehr'));
    }

    const favCount = favItems().length;
    const pathText = stages.length
      ? `${stages.length === 1 ? 'Eine Etappe' : nf(stages.length) + ' Etappen'} geschafft · ${favCount === 1 ? 'ein Lieblingsbild' : nf(favCount) + ' Lieblingsbilder'}`
      : 'Hier beginnt dein Weg. Jede fertige Etappe wird ein Licht.';
    const bg = h('img', { class: 'j-bg', alt: '' });
    const cover = previewItems[0];
    if (cover) smallURL(cover).then(u => { bg.src = u; }).catch(() => {});

    el.replaceChildren(h('div', { class: 'j-home' }, bg,
      h('div', { class: 'j-top' }, h('button', { class: 'j-more', type: 'button', onclick: () => go('#/mehr') }, icon('grid'), 'Mehr')),
      h('div', { class: 'j-main' }, ...kids),
      h('div', { class: 'j-path' }, pathSVG(stages.length, !!next), h('p', { class: 'p-text' }, pathText))));
  };

  function thumbs(items) {
    return h('div', { class: 'j-prev' }, items.map(it => {
      const im = h('img', { alt: '' });
      im.onload = () => im.classList.add('on');
      smallURL(it).then(u => { im.src = u; }).catch(() => {});
      return im;
    }));
  }

  /** the machine's pre-work, told once at the start (progress starts above zero; nothing was deleted) */
  function headStart() {
    const st = Cat.stats || {};
    const parts = [];
    if (st.identical_not_copied) parts.push(`${nf(st.identical_not_copied)} doppelte ${st.identical_not_copied === 1 ? 'Bild liegt' : 'Bilder liegen'} schon beiseite`);
    if (st.series) parts.push(`${nf(st.series)} ${st.series === 1 ? 'Reihe ähnlicher Aufnahmen ist' : 'Reihen ähnlicher Aufnahmen sind'} zusammengefasst`);
    const pre = parts.length ? 'Die Vorarbeit ist erledigt: ' + parts.join(', ') + '. ' : '';
    return pre + 'Nichts wurde gelöscht. Eine Etappe sind etwa 60 Bilder, danach ist für heute Schluss, wenn du magst.';
  }

  draw();
  const off = onChange(w => { if (w === 'name' || w === 'ui' || w === 'undo') draw(); });
  return { el, dispose: off };
}
