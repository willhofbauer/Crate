/* Pull to refresh. The app on a phone's home screen has no browser refresh, so pulling down from
   the top of the page and letting go past the line reloads it (and the reload brings a new
   background colour). Only in the home-screen app: in a browser tab the browser does this itself. */
(() => {
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!standalone || !('ontouchstart' in window)) return;
  const TH = 72;
  const ind = document.createElement('div');
  ind.className = 'ptr';
  ind.setAttribute('aria-hidden', 'true');
  ind.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4v12.2l4.6-4.6L18 13l-6 6-6-6 1.4-1.4 4.6 4.6V4z"/></svg>';
  document.body.appendChild(ind);
  let y0 = null, x0 = 0, d = 0, going = false;
  const show = () => {
    const p = Math.min(1, d / TH);
    ind.style.transform = `translate(-50%, ${Math.min(d, TH + 24) * 0.9 - 56}px) rotate(${p >= 1 ? 180 : p * 140}deg)`;
    ind.style.opacity = String(Math.min(1, d / 30));
    ind.classList.toggle('ready', p >= 1);
  };
  const reset = () => { y0 = null; d = 0; ind.style.transition = 'transform .2s, opacity .2s'; ind.style.transform = ''; ind.style.opacity = '0'; ind.classList.remove('ready'); };
  addEventListener('touchstart', e => {
    if (going || window.scrollY > 0 || e.touches.length !== 1 || document.querySelector('dialog[open]') || e.target.closest('input, textarea, select, .seek, .player')) { y0 = null; return; }
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; d = 0; ind.style.transition = 'none';
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 === null) return;
    const t = e.touches[0], dy = t.clientY - y0, dx = Math.abs(t.clientX - x0);
    if (dy <= 0 || (dx > dy && d < 10) || window.scrollY > 0) { if (d) reset(); else y0 = null; return; }
    d = dy; show();
  }, { passive: true });
  addEventListener('touchend', () => {
    if (y0 === null) return;
    if (d >= TH) {
      going = true;
      ind.classList.add('spin');
      ind.style.transition = 'transform .15s';
      ind.style.transform = `translate(-50%, ${TH * 0.6 - 40}px)`;
      setTimeout(() => location.reload(), 180);
      return;
    }
    reset();
  }, { passive: true });
  addEventListener('touchcancel', reset, { passive: true });
})();
