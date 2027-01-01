/* Keeps Sync inside Vercel's free allowance (2,000 uploads a month, shared by every device).
   Decisions are always kept on the device straight away; this only decides when they're uploaded:
   together every 15 minutes while you're in the app, when you leave it, or on "Sync now".
   Each device gets 20 automatic uploads a day across Crate, Dig and Games, so three devices at
   full tilt stay under 2,000 a month. Downloading changes isn't an upload. */
(() => {
  const KEY = 'crate.uploads', EVERY = 15 * 60e3, LEAVE_GAP = 2 * 60e3, DAY_CAP = 20, TIMED_CAP = 14; // the last 6 are kept for leaving
  let mem = null;
  const day = () => new Date().toISOString().slice(0, 10);
  const read = () => {
    let s = mem;
    try { s = JSON.parse(localStorage.getItem(KEY)) || mem; } catch { /* blocked */ }
    if (!s || typeof s !== 'object') s = { d: day(), n: 0, t: {} };
    if (s.d !== day()) { s.d = day(); s.n = 0; }
    s.t ||= {};
    return s;
  };
  const write = s => { mem = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full or blocked */ } };
  const since = (s, space) => { const g = Date.now() - (s.t[space] || 0); return g < 0 ? Infinity : g; };
  window.SyncGate = {
    EVERY,
    /* why: 'open' | 'timer' | 'leave' | 'now' (asked for by hand, or a device's first sync) */
    may(space, why) {
      if (why === 'now') return true;
      const s = read();
      if (why === 'leave') return s.n < DAY_CAP && since(s, space) >= LEAVE_GAP;
      return s.n < TIMED_CAP && since(s, space) >= EVERY - 1000;
    },
    tried(space) { const s = read(); s.t[space] = Date.now(); s.n++; write(s); },
  };
})();
