// Einstellungen: her name, the disk, and a few facts for Marc.
import { h, btn, topbar, askText, ask, toast } from '../ui.js';
import { Disk } from '../disk.js';
import { Cat, plural } from '../catalog.js';
import { Work } from '../work.js';
import { go } from '../layers.js';

export const VERSION = '1.0.0';

export function render() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const page = h('div', { class: 'page' });
    page.append(h('div', { class: 'card', style: { padding: '20px', marginTop: '16px' } },
      h('h3', null, 'Dein Name'), h('p', { class: 'muted', style: { margin: '6px 0 12px' } }, Work.s.name || '–'),
      btn('Namen ändern', async () => { const n = await askText({ title: 'Wie heißt du?', value: Work.s.name, ok: 'Fertig', max: 40 }); if (n) { Work.setName(n); toast('Gespeichert', { undo: false }); draw(); } })));
    page.append(h('div', { class: 'card', style: { padding: '20px', marginTop: '16px' } },
      h('h3', null, 'Festplatte'), h('p', { class: 'muted', style: { margin: '6px 0 12px' } }, `${Disk.name || 'verbunden'} · ${plural(Cat.items.length, 'Bild', 'Bilder')}`),
      btn('Andere Festplatte wählen', async () => {
        if (!(await ask({ title: 'Andere Festplatte wählen?', text: 'Alles, was du gemacht hast, bleibt gespeichert.', yes: 'Weiter' }))) return;
        await Work.flush();
        if (await Disk.pick()) location.reload();
      })));
    const saved = Work.diskSeq >= Work.s.seq;
    page.append(h('div', { class: 'card', style: { padding: '20px', marginTop: '16px' } },
      h('h3', null, 'Für Marc'),
      h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, monospace', userSelect: 'text', margin: '10px 0 0' } },
        [`App ${VERSION} · ${Disk.mode}${window.FotosortingApp ? ' · ' + JSON.stringify(window.FotosortingApp.info()) : ''}`,
          `Catalog ${Cat.file || '?'} (${Cat.made}) · ${Cat.items.length} items · ${Cat.moments.length} moments · previews ${Cat.large || 'none'}`,
          `Work seq ${Work.s.seq}, on disk ${Work.diskSeq}${saved ? ' (saved)' : ' (not yet on the disk)'}${Work.lastDiskError ? ' · last disk problem: ' + Work.lastDiskError : ''}`,
          `Albums ${Work.s.albums.length} · shows ${Work.s.shows.length} · events ${Work.s.events.length} · new pictures ${(Work.s.newpics || []).length}`,
          `Reading ${Disk.mode === 'native' ? (Disk.viaBridge ? 'through the bridge (the file addresses failed: ' + Disk.fetchProblem + ')' : 'through file addresses') : Disk.mode}${Disk.lastError ? ' · last disk error: ' + Disk.lastError : ''}`,
          `Screen ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`].join('\n'))));
    el.replaceChildren(topbar({ back: () => go('#/'), title: 'Einstellungen' }), page);
  };
  draw();
  return { el };
}
