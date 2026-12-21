// The show itself: full screen, music, three looks, and her voice for the Diavortrag.
import { h, icon, btn } from './ui.js';
import { openLayer } from './layers.js';
import { ready } from './img.js';
import { Work } from './work.js';
import { Music, playVoice } from './audio.js';

const SECS = { kurz: 4, mittel: 6, lang: 9 };
const FADE = 1.6;

export function play(sh, items, opt = {}) {
  const look = sh.look || 'kenburns';
  const root = h('div', { class: 'player ' + look });
  const vign = h('div', { class: 'vignette' });
  const ptitle = h('div', { class: 'ptitle' });
  const pauseBtn = btn('Pause', () => togglePause(), { icon: 'pause' });
  const controls = h('div', { class: 'controls' },
    btn('Zurück', () => jump(-1), { icon: 'back' }), pauseBtn, btn('Weiter', () => jump(1), { icon: 'next' }), btn('Beenden', () => close(), { icon: 'x' }));
  root.append(vign, ptitle, controls);
  document.getElementById('layer').append(root);

  let stopped = false, paused = false, k = 0, skip = 0, uiTimer = null, current = null, voiceAbort = null;
  const music = new Music(sh.music || []);
  let wake = null;
  const finish = async () => {
    if (stopped) return;
    stopped = true;
    if (voiceAbort) voiceAbort.abort();
    clearTimeout(uiTimer);
    try { if (wake) await wake.release(); } catch (e) { /* */ }
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { /* */ }
    music.stop(900);
    root.remove();
  };
  const closeLayer = openLayer(() => finish());
  const close = () => { closeLayer(); finish(); };

  root.addEventListener('click', e => { if (e.target.closest('.controls') || e.target.closest('.end')) return; showUI(); });
  function showUI() { root.classList.add('show-ui'); clearTimeout(uiTimer); uiTimer = setTimeout(() => root.classList.remove('show-ui'), 3500); }
  function togglePause() {
    paused = !paused;
    pauseBtn.replaceChildren(icon(paused ? 'play' : 'pause'), paused ? 'Weiter abspielen' : 'Pause');
    if (paused) { music.pause(); if (current) for (const a of current.getAnimations({ subtree: true })) a.pause(); }
    else { music.resume(); if (current) for (const a of current.getAnimations({ subtree: true })) a.play(); }
    showUI();
  }
  function jump(d) { skip = d; if (voiceAbort) voiceAbort.abort(); showUI(); }

  // waits the given seconds of playing time (pause stops the clock; a jump ends it)
  function wait(secs) {
    return new Promise(res => {
      let left = secs * 1000, last = performance.now();
      const t = setInterval(() => {
        const now = performance.now();
        if (!paused) left -= now - last;
        last = now;
        if (stopped || skip || left <= 0) { clearInterval(t); res(); }
      }, 50);
    });
  }

  function click() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const len = Math.floor(ctx.sampleRate * 0.09);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len / 7)) * 0.5 + Math.sin(i / 9) * Math.exp(-i / (len / 3)) * 0.35;
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      g.gain.value = 0.35;
      src.buffer = buf; src.connect(g); g.connect(ctx.destination); src.start();
      setTimeout(() => ctx.close(), 400);
    } catch (e) { /* no sound: fine */ }
  }

  function slideFor(url, it, secs) {
    const im = h('img', { alt: '', src: url });
    const slide = h('div', { class: 'slide' }, im);
    const scr = window.innerWidth / window.innerHeight, ar = it.w && it.h ? it.w / it.h : 1.5;
    const fit = look !== 'kenburns' || Math.abs(Math.log(ar / scr)) > 0.38;
    if (fit) slide.classList.add('fit');
    root.insertBefore(slide, vign);
    const total = (secs + FADE * 2) * 1000;
    if (look === 'kenburns') {
      const zin = Math.random() < 0.6;
      const r = () => (Math.random() * 2 - 1) * (fit ? 1.5 : 3.5);
      const a = `scale(${zin ? 1.0 : 1.13}) translate(${r()}%, ${r()}%)`;
      const b = `scale(${zin ? 1.13 : 1.0}) translate(${r()}%, ${r()}%)`;
      im.animate([{ transform: a }, { transform: b }], { duration: total, easing: 'linear', fill: 'forwards' });
      slide.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE * 1000, easing: 'ease-in-out', fill: 'forwards' });
    } else if (look === 'fade') {
      slide.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE * 1000, easing: 'ease-in-out', fill: 'forwards' });
    } else {
      click();
      slide.animate([{ opacity: 0, transform: 'translateX(5%)' }, { opacity: 1, transform: 'translateX(-0.4%)', offset: 0.8 }, { opacity: 1, transform: 'none' }],
        { duration: 420, easing: 'ease-out', fill: 'forwards' });
    }
    return slide;
  }
  function leave(slide) {
    if (!slide) return;
    const dur = look === 'projector' ? 260 : FADE * 1000;
    const a = slide.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: 'ease-in-out', fill: 'forwards' });
    a.onfinish = () => slide.remove();
  }

  async function run() {
    try { wake = navigator.wakeLock ? await navigator.wakeLock.request('screen') : null; } catch (e) { wake = null; }
    try { await root.requestFullscreen(); } catch (e) { /* the page still covers the screen */ }
    music.start();
    // a calm title first
    const intro = h('div', { class: 'intro' }, h('h1', null, sh.title));
    root.insertBefore(intro, vign);
    const first = items[0] ? ready(items[0]).catch(() => null) : null;
    await wait(opt.first ? 3.2 : 2.4);
    intro.style.opacity = '0';
    setTimeout(() => intro.remove(), 1300);
    await first;
    while (!stopped && k < items.length) {
      const it = items[k];
      let url = null;
      try { url = await ready(it); } catch (e) { url = null; }
      if (stopped) return;
      const nextIt = items[k + 1];
      if (nextIt) ready(nextIt).catch(() => {});
      if (!url) { k++; continue; }
      const voiceList = sh.voice ? Work.voices(it.id) : [];
      const voice = voiceList.length ? voiceList[voiceList.length - 1] : null;
      const secs = voice ? Math.max(SECS[sh.speed] || 6, (voice.secs || 4) + 2.6) : (SECS[sh.speed] || 6);
      const old = current;
      if (look === 'projector' && old) { leave(old); await wait(0.28); }
      current = slideFor(url, it, secs);
      if (look !== 'projector') leave(old);
      const t = Work.title(it.id);
      ptitle.textContent = t;
      ptitle.style.opacity = t ? '1' : '0';
      skip = 0;
      if (voice) {
        await wait(FADE);
        if (!skip && !stopped) {
          await music.lower(true);
          voiceAbort = new AbortController();
          try { await playVoice(voice.file, voiceAbort.signal); } catch (e) { /* the picture stays a moment */ }
          voiceAbort = null;
          if (!skip && !stopped) await wait(1.5);
          music.lower(false);
        }
      } else {
        await wait(secs);
      }
      if (stopped) return;
      const d = skip || 1;
      skip = 0;
      k = Math.max(0, k + d);
    }
    if (stopped) return;
    // the end: one calm screen
    leave(current);
    current = null;
    ptitle.style.opacity = '0';
    await music.stop(3000).catch(() => {});
    const end = h('div', { class: 'end' }, h('h1', null, 'Ende'),
      h('div', { class: 'row' }, btn('Noch einmal', () => { close(); setTimeout(() => play(sh, items, {}), 350); }, { icon: 'play' }),
        btn('Fertig', () => { close(); if (opt.onEnd) setTimeout(opt.onEnd, 350); }, { cls: 'primary big' })));
    root.append(end);
    root.classList.add('show-ui');
  }
  run();
  return close;
}
