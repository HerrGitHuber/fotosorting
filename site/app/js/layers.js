// Layers over a page (sheets, the big picture, the slideshow) get their own history entry,
// so the tablet's back gesture closes the top layer instead of leaving the page.
const stack = [];
let ignore = 0;
let pending = null;

export function openLayer(onBack) {
  const entry = { onBack };
  stack.push(entry);
  history.pushState({ layer: stack.length }, '');
  return function close() {
    const i = stack.indexOf(entry);
    if (i < 0) return;
    stack.splice(i, 1);
    ignore++;
    history.back();
  };
}

export function layersOpen() { return stack.length; }

/** the page changed under open layers (a hash set from outside): remove them all */
export function dropAll() {
  while (stack.length) { const e = stack.pop(); try { e.onBack(true); } catch (err) { /* */ } }
}

/** go to a page; open layers are closed first */
export function go(hash) {
  if (!stack.length) { if (location.hash !== hash) location.hash = hash; else window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
  pending = hash;
  while (stack.length) { const e = stack.pop(); try { e.onBack(true); } catch (err) { /* */ } }
  ignore++;
  history.go(-1 * (Number(history.state && history.state.layer) || 1));
}

window.addEventListener('popstate', () => {
  if (ignore > 0) {
    ignore--;
    if (!ignore && pending) { const p = pending; pending = null; setTimeout(() => { location.hash = p; }, 0); }
    return;
  }
  const top = stack.pop();
  if (top) top.onBack(true);
});
