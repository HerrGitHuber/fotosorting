// "Mehr": what she can do with her pictures, kept apart from the sorting on the start page
// (Marc, 22.12.2026: sorting and the "Anwendungen" are two separate places; PHOTOS D-027).
import { h, icon, topbar } from '../ui.js';
import { Work } from '../work.js';
import { go } from '../layers.js';
import { newCount } from './newpics.js';

export function render() {
  const n = newCount();
  const row = (ic, title, sub, hash) => h('div', { class: 'card more-row', role: 'button', onclick: () => go(hash) },
    icon(ic), h('div', null, h('h3', null, title), h('div', { class: 'muted' }, sub)));
  const el = h('div', { class: 'view' },
    topbar({ back: () => go('#/'), title: 'Mehr', sub: 'Mit deinen Bildern etwas machen' }),
    h('div', { class: 'page' }, h('div', { class: 'more-list' },
      row('shows', 'Meine Diashows', Work.s.shows.length ? `${Work.s.shows.length} Diashows mit Musik` : 'Diashows mit Musik', '#/diashows'),
      row('shelf', 'Mein Regal', 'Alben und Lieblingsbilder', '#/regal'),
      row('river', 'Durch die Jahre', 'Deine Bilder nach Jahr und Monat', '#/jahre'),
      row('newpic', 'Neue Bilder', n ? `${n.toLocaleString('de-DE')} neue Bilder warten` : 'Bilder von der Kamera dazunehmen', '#/neu'),
      row('gear', 'Einstellungen', 'Deine Reise, dein Name, die Festplatte', '#/einstellungen'))));
  return { el };
}
