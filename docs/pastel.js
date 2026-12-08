/* A different soft pastel background every time the app is opened or reloaded (a deep tint of the
   same colour in dark mode). Moving between the app's own pages (Feed and Dig) keeps the colour.
   Runs in the <head> so the page never flashes the old colour first. */
(() => {
  const ss = (() => { try { return window.sessionStorage; } catch { return null; } })();
  const ls = (() => { try { return window.localStorage; } catch { return null; } })();
  const get = (s, k) => { try { return s ? s.getItem(k) : null; } catch { return null; } };
  const set = (s, k, v) => { try { if (s) s.setItem(k, v); } catch { /* blocked */ } };

  let h = null;
  const nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null;
  const left = +get(ss, 'pastel.left') || 0, kept = get(ss, 'pastel.h');
  if (kept !== null && (!nav || nav.type !== 'reload') && Date.now() - left < 5000) h = +kept;
  if (h === null) {
    const last = get(ls, 'pastel.last');
    const far = x => { if (last === null) return true; const d = Math.abs(x - +last) % 360; return Math.min(d, 360 - d) >= 50; };
    do { h = Math.floor(Math.random() * 360); } while (!far(h)); // always noticeably different from last time
    set(ls, 'pastel.last', String(h));
  }
  set(ss, 'pastel.h', String(h));
  addEventListener('pagehide', () => set(ss, 'pastel.left', String(Date.now())));

  const dark = matchMedia('(prefers-color-scheme: dark)');
  const paint = () => {
    const c = dark.matches ? `hsl(${h} 24% 11%)` : `hsl(${h} 72% 91%)`;
    document.documentElement.style.setProperty('--bg', c);
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', c));
  };
  paint();
  if (dark.addEventListener) dark.addEventListener('change', paint);
})();
