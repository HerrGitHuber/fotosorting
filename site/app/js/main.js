// Meine Bilder: start, pages, and the calm handling of a missing disk.
import { Disk } from './disk.js';
import { Cat } from './catalog.js';
import { Work } from './work.js';
import { h, notice, btn, icon } from './ui.js';
import { go, layersOpen, dropAll } from './layers.js';
import { flushPendingVoices } from './bigview.js';
import * as Home from './views/home.js';
import * as Review from './views/review.js';
import * as Shelf from './views/shelf.js';
import * as Shows from './views/shows.js';
import * as Years from './views/years.js';
import * as NewPics from './views/newpics.js';
import * as Stage from './views/stage.js';
import * as More from './views/more.js';
import * as Settings from './views/settings.js';
import { welcome } from './views/welcome.js';

const app = document.getElementById('app');
let current = null;

const routes = [
  [/^$/, () => Home.render()],
  [/^etappe(?:\/\d+)?$/, () => Stage.render()],
  [/^mehr$/, () => More.render()],
  [/^durchsehen(?:\/(\d+))?$/, m => Review.render(m[1] != null ? +m[1] : null)],
  [/^regal$/, () => Shelf.render()],
  [/^album\/(.+)$/, m => Shelf.renderAlbum(decodeURIComponent(m[1]))],
  [/^stapel\/(\w+)$/, m => Shelf.renderPile(m[1])],
  [/^erlebnis\/(.+)$/, m => Years.renderEvent(decodeURIComponent(m[1]))],
  [/^diashows$/, () => Shows.renderList()],
  [/^diashow\/(.+)$/, m => Shows.renderEditor(decodeURIComponent(m[1]))],
  [/^jahre$/, () => Years.render()],
  [/^jahr\/(\d{4})$/, m => Years.renderYear(+m[1])],
  [/^monat\/(\d{4}-\d{2})$/, m => Years.renderMonth(m[1])],
  [/^ohne-platz$/, () => Years.renderUndated()],
  [/^neu$/, () => NewPics.render()],
  [/^einstellungen$/, () => Settings.render()],
];

function route() {
  if (!Cat.ok) return;
  dropAll();
  const path = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  let made = null;
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) { made = fn(m); break; }
  }
  if (!made) { location.replace('#/'); return; }
  if (current && current.dispose) { try { current.dispose(); } catch (e) { /* */ } }
  current = made;
  app.replaceChildren(made.el);
  window.scrollTo(0, made.scroll || 0);
}
window.addEventListener('hashchange', route);
export function refresh() { route(); }

// ------------------------------------------------------------------ the disk, step by step
function screen(build) {
  return new Promise(resolve => {
    const box = h('div', { class: 'notice' });
    const done = v => { box.remove(); resolve(v); };
    build(box, done);
    document.getElementById('layer').append(box);
  });
}
const pickText = Disk.mode === 'native'
  ? 'Bitte die Festplatte anstecken und auf „Festplatte auswählen“ tippen. Im nächsten Fenster die Festplatte antippen, dann unten „Diesen Ordner verwenden“ und „Zulassen“.'
  : 'Bitte die Festplatte anstecken und auf „Festplatte auswählen“ tippen. Dann die Festplatte auswählen und „Zulassen“ tippen.';

async function askDisk(again) {
  return screen((box, done) => {
    box.append(h('div', { class: 'box' },
      icon('disk', 'big'), h('h1', null, again ? 'Das war nicht die richtige Stelle' : 'Wo sind deine Bilder?'),
      h('p', null, again ? 'Auf diesem Speicher habe ich deine Bilder nicht gefunden. Bitte die Festplatte selbst auswählen, nicht einen Ordner darauf.' : pickText),
      h('div', { class: 'row', style: { justifyContent: 'center' } }, btn('Festplatte auswählen', async () => { if (await Disk.pick()) done(true); }, { cls: 'primary big', icon: 'disk' }))));
  });
}
async function askAllow() {
  return screen((box, done) => {
    box.append(h('div', { class: 'box' }, h('h1', null, 'Schön, dass du da bist'),
      h('p', null, 'Ein Tipp, und es geht weiter. Falls gefragt wird: „Zulassen“.'),
      h('div', { class: 'row', style: { justifyContent: 'center' } }, btn('Weiter', async () => { if (await Disk.allow()) done(true); }, { cls: 'primary big' }))));
  });
}
let goneOpen = null;
export async function waitForDisk() {
  if (goneOpen) return goneOpen;
  goneOpen = new Promise(resolve => {
    // small grey line for Marc: the device's own reason, so a problem can be named from a photo of the screen
    const detail = h('p', { class: 'detail' });
    const showReason = () => { detail.textContent = Disk.lastError ? 'Für Marc: ' + Disk.lastError : ''; };
    showReason();
    const close = notice({ title: 'Die Festplatte ist nicht eingesteckt', text: 'Bitte einstecken, dann geht es genau hier weiter.', icon: 'disk',
      action: async () => { if (await check()) finish(); }, actionLabel: 'Weiter', detail });
    let timer = null;
    const check = async () => {
      let ok;
      if (Disk.mode === 'web') { const st = await Disk.init(); ok = st !== 'allow' && st === 'ready'; }
      else ok = await Disk.readable();   // a real read, not only "the folder answers"
      if (!ok) showReason();
      return ok;
    };
    const finish = () => { clearInterval(timer); close(); goneOpen = null; Work.saveDisk(); resolve(); };
    timer = setInterval(async () => { if (await check()) finish(); }, 2000);
  });
  return goneOpen;
}
window.addEventListener('disk-gone', () => { if (Cat.ok) waitForDisk().then(() => route()); });

async function boot() {
  const closeBusy = notice({ title: 'Einen Moment …', busy: true });
  try {
    for (;;) {
      let st = await Disk.init();
      if (st === 'pick') { closeBusy(); await askDisk(false); continue; }
      if (st === 'allow') { closeBusy(); await askAllow(); continue; }
      if (st === 'gone') { closeBusy(); await waitForDisk(); continue; }
      const right = await Disk.looksRight();
      if (right === 'gone') { closeBusy(); await waitForDisk(); continue; }
      if (right === 'no') { closeBusy(); await askDisk(true); continue; }
      break;
    }
    const busy2 = notice({ title: 'Einen Moment …', text: 'Ich hole deine Bilder.', busy: true });
    for (;;) {
      try {
        if (!(await Cat.load())) { busy2(); await askDisk(true); continue; }
        await Work.load();
        break;
      } catch (e) {
        if (e && e.name === 'DiskGone') { await waitForDisk(); continue; }
        throw e;
      }
    }
    busy2();
    closeBusy();
    NewPics.restore();
    flushPendingVoices().catch(() => {});
    if (!Work.s.name) await welcome();
    if (!location.hash || location.hash === '#') location.replace('#/');
    route();
  } catch (e) {
    closeBusy();
    console.error(e);
    notice({ title: 'Einen Moment bitte', text: 'Die App braucht einen Neustart. Bitte schließen und wieder öffnen.', icon: 'disk' });
    window.__bootError = String(e && e.stack || e);
  }
}

window.App = { Disk, Cat, Work, go, refresh, layersOpen };
boot();
