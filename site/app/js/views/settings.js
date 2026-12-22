// Einstellungen: her journey (pictures in a row, where it begins), her name, the disk, a few facts for Marc.
import { h, btn, topbar, askText, ask, toast, choose } from '../ui.js';
import { STAGE_SIZES, stageSize, sortOrder, openYears } from '../model.js';
import { stageInProgress } from './stage.js';
import { Disk } from '../disk.js';
import { Cat, plural } from '../catalog.js';
import { Work } from '../work.js';
import { go } from '../layers.js';

export const VERSION = '1.1.0';
// Marc's sample disk (C:\_Claude\_PhotoSorting\sample-disk and its copy on the stick): only there can a trial start again
const SAMPLE_DISKS = ['91fe90b3-05c7-4516-94cb-886f9e3956dc'];

export function render() {
  const el = h('div', { class: 'view' });
  const draw = () => {
    const page = h('div', { class: 'page' });
    // sorting: her own settings for the first pass (Marc, 22.12.2026; PHOTOS D-028)
    const ord = sortOrder(), ys = openYears();
    const seg = (opts, cur, pick) => h('div', { class: 'seg' }, opts.map(([v, label]) => h('button', { type: 'button', class: v === cur ? 'on' : '', onclick: () => pick(v) }, label)));
    const starts = [['new', 'Bei den neuesten'], ['old', 'Bei den ältesten']];
    if (ys.length > 1 || (ord && ord.year)) starts.push(['year', ord && ord.year ? `Ab ${ord.year}` : 'In einem Jahr']);
    page.append(h('div', { class: 'card', style: { padding: '20px', marginTop: '16px' } },
      h('h3', null, 'Deine Reise'),
      h('p', { class: 'muted', style: { margin: '10px 0 8px' } }, 'Bilder hintereinander'),
      seg(STAGE_SIZES.map(n => [n, String(n)]), stageSize(), n => { Work.setUI({ stageSize: n }); draw(); }),
      h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Danach siehst du deine neuen Lieblingsbilder.'),
      h('p', { class: 'muted', style: { margin: '18px 0 8px' } }, 'Die Reise beginnt'),
      seg(starts, ord && ord.year ? 'year' : ord, async v => {
        if (v === 'year') {
          const y = await choose({ title: 'In welchem Jahr soll die Reise beginnen?', text: 'Danach geht es in der Zeit weiter, zum Schluss kommen die Jahre davor.', options: ys.map(x => ({ label: String(x), value: x })) });
          if (!y) return;
          Work.setUI({ order: { year: y } });
        } else Work.setUI({ order: v });
        draw();
      }),
      stageInProgress() ? h('p', { class: 'small muted', style: { margin: '12px 0 0' } }, 'Die Bilder, die gerade dran sind, kommen noch wie geplant.') : null));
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
          `Screen ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`].join('\n')),
      SAMPLE_DISKS.includes(Cat.diskId)
        ? h('div', { style: { marginTop: '14px' } }, btn('Probelauf von vorn beginnen', async () => {
          if (!(await ask({ title: 'Probelauf von vorn beginnen?', text: 'Nur auf der Probe-Festplatte: Name, Entscheidungen und Diashows werden zurückgesetzt. Die Bilder bleiben, wie sie sind.', yes: 'Von vorn beginnen' }))) return;
          Work.startOver();
          await Work.flush();
          location.reload();
        }))
        : null));
    el.replaceChildren(topbar({ back: () => go('#/mehr'), title: 'Einstellungen' }), page);
  };
  draw();
  return { el };
}
