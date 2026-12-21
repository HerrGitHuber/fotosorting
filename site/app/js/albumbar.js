// Album buttons: one tap puts the pictures into an album, a second tap takes them out.
import { h, icon, askText, toast } from './ui.js';
import { Work } from './work.js';

/**
 * getIds(): the pictures the buttons act on (for a moment: all that are not set aside)
 * opt.suggest: album ids to mark as "Vorschlag"; opt.lead: text above
 */
export function albumBar(getIds, opt = {}) {
  const box = h('div', { class: 'albumbar' });
  function render() {
    const ids = getIds();
    const chips = [];
    const sug = new Set(opt.suggest ? opt.suggest() : []);
    const albums = [...Work.s.albums].sort((a, b) => (sug.has(b.id) - sug.has(a.id)) || a.name.localeCompare(b.name, 'de'));
    for (const a of albums) {
      let n = 0;
      for (const id of ids) if (Work.albumsOf(id).includes(a.id)) n++;
      const state = !ids.length ? '' : n === ids.length ? ' on' : n ? ' part' : '';
      chips.push(h('button', { class: 'chip' + state, type: 'button', style: { '--c': a.color },
        onclick: () => {
          const ids2 = getIds();
          if (!ids2.length) return;
          const all = ids2.every(id => Work.albumsOf(id).includes(a.id));
          Work.putIn(a.id, ids2, !all);
          toast(all ? `Aus „${a.name}“ genommen` : (ids2.length > 1 ? `${ids2.length} Bilder in „${a.name}“` : `In „${a.name}“`));
          render(); opt.onChange && opt.onChange();
        } },
        h('i', { class: 'dot', style: { background: a.color } }), a.name,
        sug.has(a.id) && n < ids.length ? h('span', { class: 'tag' }, 'Vorschlag') : null,
        state === ' on' ? icon('check') : null));
    }
    chips.push(h('button', { class: 'chip add', type: 'button', onclick: async () => {
      const name = await askText({ title: 'Neues Album', text: 'Wie soll das Album heißen?', placeholder: 'zum Beispiel: Vögel', ok: 'Album anlegen' });
      if (!name) return;
      const existing = Work.s.albums.find(a => a.name.toLowerCase() === name.toLowerCase());
      const ids2 = getIds();
      if (existing) { Work.putIn(existing.id, ids2, true); toast(`In „${existing.name}“`); }
      else { const a = Work.newAlbum(name, ids2); toast(`Album „${a.name}“ angelegt`); }
      render(); opt.onChange && opt.onChange();
    } }, icon('plus'), Work.s.albums.length ? 'Neues Album' : 'Erstes Album anlegen'));
    box.replaceChildren(opt.lead ? h('div', { class: 'lead muted' }, opt.lead) : '', h('div', { class: 'chips' }, chips));
  }
  render();
  box.refresh = render;
  return box;
}
