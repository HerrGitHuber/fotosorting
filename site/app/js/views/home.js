// The start page: a greeting, one main card, four doors.
import { h, icon, btn, greeting } from '../ui.js';
import { Cat, momentLabel, plural } from '../catalog.js';
import { Work, onChange } from '../work.js';
import { nextMoment, progress, visible } from '../model.js';
import { fill } from '../img.js';
import { go } from '../layers.js';
import { playShow, dayOneShow } from './shows.js';
import { newCount } from './newpics.js';

export function render() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const p = progress();
    const nm = nextMoment(Work.s.ui.lastMoment || 0);
    const kids = [];
    kids.push(h('div', { class: 'home-head' }, h('h1', null, greeting(Work.s.name)),
      h('p', { class: 'muted' }, p.done === 0 ? 'Schön, dass du da bist. Wo möchtest du heute anfangen?' : 'Schön, dass du wieder da bist.')));
    if (!Work.s.ui.dayoneSeen && Cat.dayone.length >= 3) {
      kids.push(h('div', { class: 'card note-card' },
        h('div', { style: { flex: 1 } }, h('h3', null, 'Eine Diashow wartet auf dich'),
          h('p', { class: 'muted small' }, 'Ich habe deine Bilder schon einmal durchgesehen und eine kleine Diashow vorbereitet: „Eine Reise durch deine Bilder“.')),
        btn('Ansehen', () => { const sh = dayOneShow(); playShow(sh.id, { first: true }); }, { cls: 'primary big', icon: 'play' })));
    }
    if (nm) {
      const vis = visible(nm.items).filter(it => !(it.flags & 32)).slice(0, 8);
      const peek = h('div', { class: 'peek' }, vis.map(it => { const im = h('img', { alt: '' }); fill(im, it, 'small'); return im; }));
      kids.push(h('div', { class: 'card main-card', onclick: () => go(`#/durchsehen/${nm.i}`) },
        h('div', null, h('h2', null, p.done ? 'Weiter durchsehen' : 'Mit dem Durchsehen beginnen'),
          h('div', { class: 'muted' }, `${momentLabel(nm)} · ${plural(visible(nm.items).length, 'Bild', 'Bilder')}`)),
        btn(p.done ? 'Weiter' : 'Anfangen', () => go(`#/durchsehen/${nm.i}`), { cls: 'primary big', icon: 'next' }),
        peek,
        h('div', { style: { gridColumn: '1 / -1' } },
          h('div', { class: 'progress' }, h('i', { style: { width: Math.max(1, Math.round(100 * p.done / Math.max(1, p.total))) + '%' } })),
          h('div', { class: 'muted small', style: { marginTop: '6px' } }, `${p.done.toLocaleString('de-DE')} von ${plural(p.total, 'Moment', 'Momenten')} angesehen. Jeder Moment sind die Bilder eines Ausflugs oder eines Tages.`))));
    } else if (Cat.moments.length) {
      kids.push(h('div', { class: 'card main-card' }, h('div', null, h('h2', null, 'Alles durchgesehen!'),
        h('div', { class: 'muted' }, 'Jedes Bild hat seinen Platz gefunden. Neue Bilder findest du unter „Neue Bilder“.'))));
    }
    const years = Cat.items.filter(it => it.t);
    const span = years.length ? `${years[0].t.slice(0, 4)} bis ${years[years.length - 1].t.slice(0, 4)}` : '';
    const nNew = newCount();
    kids.push(h('div', { class: 'doors' },
      door('shelf', 'Mein Regal', Work.s.albums.length ? plural(Work.s.albums.length, 'Album', 'Alben') : 'Alben und Lieblingsbilder', '#/regal'),
      door('shows', 'Meine Diashows', Work.s.shows.length ? plural(Work.s.shows.length, 'Diashow', 'Diashows') : 'mit Musik', '#/diashows'),
      door('river', 'Durch die Jahre', span || 'Jahre und Monate', '#/jahre'),
      door('newpic', 'Neue Bilder', nNew ? `${nNew.toLocaleString('de-DE')} neu` : 'von der Kamera', '#/neu')));
    kids.push(h('div', { class: 'row', style: { padding: '26px var(--pad) 30px', justifyContent: 'flex-end' } },
      btn('Einstellungen', () => go('#/einstellungen'), { cls: 'quiet', icon: 'gear' })));
    el.replaceChildren(...kids);
  };
  function door(ic, title, sub, hash) {
    return h('div', { class: 'card door', role: 'button', onclick: () => go(hash) }, icon(ic), h('div', null, h('h3', null, title), h('div', { class: 'muted' }, sub)));
  }
  draw();
  const off = onChange(w => { if (w === 'name' || w === 'shows' || w === 'albums' || w === 'ui' || w === 'newpics') draw(); });
  return { el, dispose: off };
}
