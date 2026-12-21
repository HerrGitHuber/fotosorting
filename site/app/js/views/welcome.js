// First start: her name. The rest she learns by using it.
import { h, btn } from '../ui.js';
import { Work } from '../work.js';

export function welcome() {
  return new Promise(resolve => {
    const input = h('input', { type: 'text', placeholder: 'Vorname', maxlength: 40, autocomplete: 'off', enterkeyhint: 'done' });
    const go = () => {
      const n = input.value.trim();
      if (!n) { input.focus(); return; }
      Work.setName(n);
      box.remove();
      resolve();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    const box = h('div', { class: 'notice welcome' }, h('div', { class: 'box' },
      h('h1', null, 'Willkommen bei deinen Bildern'),
      h('p', null, 'Hier kannst du in aller Ruhe durch deine Fotos gehen, die schönsten in Alben sammeln und Diashows mit Musik machen. Wie heißt du?'),
      input,
      h('div', { class: 'row' }, btn('Los geht’s', go, { cls: 'primary big' }))));
    document.getElementById('layer').append(box);
    setTimeout(() => input.focus(), 200);
  });
}
