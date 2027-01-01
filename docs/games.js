/* Games: every soundtrack on Zophar's Domain, one game at a time. The game lists come from
   data/games/ (refreshed weekly by the nightly run); a game's tracks come from api/zophar when it
   comes up, and play straight from Zophar. Keep, bin or save a game for later, or keep a single
   track with its heart. Decisions sync with the same code as the rest of the app. */
{
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safe = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';
const fmtN = n => Number(n || 0).toLocaleString('en-GB');
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const nkey = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const PLAY = 'M8 5l11 7-11 7z', PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.5 3 5 6.4 5c2.1 0 3.6 1.2 4.6 2.6l1 1.3 1-1.3C14 6.2 15.5 5 17.6 5 21 5 23.1 8.5 21.6 11.8 19.5 16.4 12 21 12 21z"/></svg>';

/* ---------- storage ---------- */
const ls = {
  get(k, d) { try { const v = localStorage.getItem('games.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('games.' + k, JSON.stringify(v)); } catch { /* full or blocked */ } },
};
const idb = (() => {
  let p = null;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('crate-games', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  };
  return {
    async get(k) { try { return await tx('readonly', s => s.get(k)); } catch { return ls.get('kv.' + k, undefined); } },
    async set(k, v) { try { await tx('readwrite', s => s.put(v, k)); } catch { ls.set('kv.' + k, v); } },
  };
})();
/* gseen: 'section/game' -> { x: 'k' keep | 'l' later | 'd' binned, r: game } and
          'section/game#file.mp3' -> { x: 't', r: track } for single tracks you kept */
const NAMES = ['gseen', 'gfav'];
const D = { gseen: {}, gfav: {} };
const saveT = {};
function save(n) { clearTimeout(saveT[n]); saveT[n] = setTimeout(() => { saveT[n] = 0; idb.set(n, D[n]); }, 400); }
function flush() { NAMES.forEach(n => { if (saveT[n]) { clearTimeout(saveT[n]); saveT[n] = 0; idb.set(n, D[n]); } }); }
function put(n, k, v) { D[n][k] = { m: Date.now(), v: v ?? null }; save(n); markDirty(n, k); }
const val = (n, k) => (D[n][k] ? D[n][k].v : null);
let prefs = Object.assign({ cons: ['playstation2-psf2'], y1: '', y2: '', dev: '', q: '', order: 'year', auto: true }, ls.get('prefs', {}));
const savePrefs = () => ls.set('prefs', prefs);

/* ---------- the game lists ---------- */
let index = null;
const lists = new Map();
async function loadIndex() {
  const r = await fetch('data/games/index.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('No game lists yet');
  index = await r.json();
}
async function loadSection(s) {
  if (lists.has(s)) return lists.get(s);
  const r = await fetch(`data/games/${encodeURIComponent(s)}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`Couldn’t load ${secName(s)}`);
  const j = await r.json();
  const games = (j.games || []).map(g => ({ s, g: g[0], t: g[1], alt: g[2] || '', y: g[3] || 0, dev: g[4] || '', th: g[5] ? `https://fi.zophar.net/soundcovers/${s}/thumbs_small/${encodeURIComponent(g[5])}` : '' }));
  lists.set(s, games);
  return games;
}
const secName = s => ((index && index.sections.find(x => x.s === s)) || {}).name || s;
const shortName = s => secName(s).replace(/\s*\([^)]*\)\s*$/, '');
const gkey = x => x.s + '/' + x.g;
const decided = k => { const v = val('gseen', k); return !!(v && (v.x === 'k' || v.x === 'l' || v.x === 'd')); };
function matches(x) {
  const y1 = +prefs.y1 || 0, y2 = +prefs.y2 || 0;
  if ((y1 || y2) && !x.y) return false;
  if (y1 && x.y < y1) return false;
  if (y2 && x.y > y2) return false;
  if (prefs.dev && !nkey(x.dev).includes(nkey(prefs.dev))) return false;
  if (prefs.q && !nkey(x.t + ' ' + x.alt).includes(nkey(prefs.q))) return false;
  return true;
}
function ordered(games, order) {
  const a = games.slice();
  if (order === 'shuffle') { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  if (order === 'title') return a.sort((p, q) => p.t.localeCompare(q.t));
  const dir = order === 'new' ? -1 : 1;
  return a.sort((p, q) => ((p.y || 9999 * dir) - (q.y || 9999 * dir)) * dir || p.t.localeCompare(q.t));
}
async function selection() {
  const all = [];
  for (const s of prefs.cons) all.push(...(await loadSection(s)));
  return all.filter(matches);
}

/* ---------- home ---------- */
function drawConsoles() {
  if (!index) return;
  const chip = x => `<button type="button" class="chip" data-s="${esc(x.s)}" aria-pressed="${prefs.cons.includes(x.s)}">${esc(shortName(x.s))} <span class="n">${fmtN(x.n)}</span></button>`;
  $('#cons').innerHTML = index.sections.filter(x => x.kind === 'console').map(chip).join('');
  $('#comps').innerHTML = index.sections.filter(x => x.kind !== 'console').map(chip).join('');
}
let sumT = 0;
function drawSummary() {
  clearTimeout(sumT);
  sumT = setTimeout(async () => {
    if (!index) return;
    if (!prefs.cons.length) { $('#gSum').textContent = 'Pick at least one console.'; return; }
    $('#gSum').textContent = 'Counting…';
    try {
      const sel = await selection();
      const heard = sel.filter(x => decided(gkey(x))).length;
      $('#gSum').textContent = `${fmtN(sel.length)} game${sel.length === 1 ? '' : 's'} match${heard ? ` · ${fmtN(heard)} already decided` : ''}.`;
      const devs = new Set();
      for (const s of prefs.cons) for (const x of lists.get(s) || []) if (x.dev) devs.add(x.dev);
      $('#devList').innerHTML = [...devs].sort().slice(0, 4000).map(d => `<option value="${esc(d)}">`).join('');
    } catch (e) { $('#gSum').textContent = e.message; }
  }, 150);
}
function readForm() {
  prefs.y1 = $('#fY1').value.trim(); prefs.y2 = $('#fY2').value.trim();
  prefs.dev = $('#fDev').value.trim(); prefs.q = $('#fQ').value.trim(); prefs.order = $('#fOrder').value;
  savePrefs();
}
function fillForm() {
  $('#fY1').value = prefs.y1; $('#fY2').value = prefs.y2; $('#fDev').value = prefs.dev; $('#fQ').value = prefs.q; $('#fOrder').value = prefs.order;
}
['#cons', '#comps'].forEach(id => $(id).addEventListener('click', e => {
  const b = e.target.closest('[data-s]');
  if (!b) return;
  const s = b.dataset.s;
  prefs.cons = prefs.cons.includes(s) ? prefs.cons.filter(x => x !== s) : [...prefs.cons, s];
  savePrefs(); drawConsoles(); drawSummary();
}));
['#fY1', '#fY2', '#fDev', '#fQ', '#fOrder'].forEach(id => $(id).addEventListener('input', () => { readForm(); drawSummary(); }));
$('#gf').addEventListener('submit', e => { e.preventDefault(); readForm(); startRun(prefs.order); });
$('#luckyBtn').onclick = () => { readForm(); startRun('shuffle'); };

/* ---------- going through the games ---------- */
let run = null;
const detCache = new Map();
function details(x) {
  const k = gkey(x);
  if (!detCache.has(k)) {
    const p = fetch(`api/zophar?s=${encodeURIComponent(x.s)}&g=${encodeURIComponent(x.g)}`)
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `Zophar answered ${r.status}`); return j; });
    p.catch(() => detCache.delete(k));
    detCache.set(k, p);
  }
  return detCache.get(k);
}
function runName() {
  const c = prefs.cons.length <= 2 ? prefs.cons.map(shortName).join(' + ') : `${prefs.cons.length} consoles`;
  const yrs = prefs.y1 || prefs.y2 ? (prefs.y1 === prefs.y2 ? prefs.y1 : `${prefs.y1 || '…'}–${prefs.y2 || '…'}`) : '';
  return [c, yrs, prefs.dev && `by ${prefs.dev}`, prefs.q && `“${prefs.q}”`].filter(Boolean).join(' · ');
}
async function startRun(order) {
  if (!index) return;
  if (!prefs.cons.length) { toast('Pick at least one console'); return; }
  stopRun();
  setMsg('<span class="spin"></span>Loading the game lists…');
  let sel;
  try { sel = await selection(); } catch (e) { setMsg(`<h2>Couldn’t load the games</h2><p>${esc(e.message)}</p><div class="row"><button class="btn" type="button" data-a="home">Back</button></div>`); return; }
  const list = ordered(sel, order);
  run = { list, i: 0, front: null, hist: [], name: runName() + (order === 'shuffle' && prefs.order !== 'shuffle' ? ' · shuffled' : ''), done: list.filter(x => decided(gkey(x))).length };
  if (!list.length) { setMsg('<h2>No games match</h2><p>Try more consoles or a wider range of years.</p><div class="row"><button class="btn" type="button" data-a="home">Back</button></div>'); return; }
  next();
}
function openOne(x, file) {
  stopRun();
  run = { list: [x], i: 0, front: null, hist: [], name: 'Listening again', single: true, done: 0, file };
  showView('games');
  next();
}
function stopRun() {
  run = null;
  au.pause(); au.removeAttribute('src');
  $('#run').hidden = true; $('#home').hidden = false;
  drawVerdict();
}
function nextIndex(from) {
  for (let i = from; i < run.list.length; i++) if (run.single || !decided(gkey(run.list[i]))) return i;
  return -1;
}
async function next() {
  const r = run;
  if (!r) return;
  r.front = null; drawVerdict();
  const i = nextIndex(r.i);
  if (i < 0) { finished(); return; }
  r.i = i;
  const x = r.list[i];
  drawHead();
  const slow = setTimeout(() => { if (run === r && !r.front) setMsg('<span class="spin"></span>Opening the next game…'); }, 350);
  let det = null, err = '';
  try { det = await details(x); } catch (e) { err = e.message; }
  clearTimeout(slow);
  if (run !== r || r.i !== i) return;
  // fetch the next couple ahead so they're ready
  let ahead = 0;
  for (let j = i + 1; j < r.list.length && ahead < 2; j++) if (!decided(gkey(r.list[j]))) { details(r.list[j]).catch(() => {}); ahead++; }
  r.front = { x, det, err };
  showCard(r.front);
}
function finished() {
  au.pause();
  setMsg(run && run.single ? '' : `<h2>That’s every game</h2><p>You’ve been through all ${fmtN(run.list.length)} in ${esc(run.name)}.</p><div class="row"><button class="btn" type="button" data-a="home">Back to the filters</button></div>`);
  if (run && run.single) { stopRun(); showView('kept'); }
}
function setMsg(html) {
  $('#home').hidden = true; $('#run').hidden = false; $('#stage').hidden = true;
  const m = $('#runMsg'); m.hidden = false; m.innerHTML = html;
  drawVerdict();
}
$('#runMsg').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && b.dataset.a === 'home') { stopRun(); showView('games'); } });
function drawHead() {
  if (!run) return;
  $('#runName').textContent = run.name;
  const n = run.list.length;
  $('#runBar').style.width = run.single ? '0%' : (n ? Math.min(100, run.done / n * 100) : 0) + '%';
  $('#runMeta').textContent = run.single ? '' : `${fmtN(run.done)} of ${fmtN(n)} decided · ${n ? Math.floor(run.done / n * 100) : 0}%`;
}

/* ---------- the game on screen ---------- */
let pl = { tracks: [], ti: -1 };
const au = $('#au');
const fileOf = u => decodeURIComponent(String(u || '').split('/').pop());
const trackKey = (x, t) => gkey(x) + '#' + fileOf(t.u);
function showCard(f) {
  const { x, det, err } = f;
  $('#runMsg').hidden = true; $('#stage').hidden = false; $('#home').hidden = true; $('#run').hidden = false;
  const info = (det && det.info) || {};
  const cover = (det && safe(det.cover)) || safe(x.th);
  $('#gCover').innerHTML = cover ? `<img src="${esc(cover)}" alt="">` : `<span>${esc(x.t)}</span>`;
  const q = encodeURIComponent(`${x.t} soundtrack`), zip = det && (det.zips || []).find(z => /mp3/i.test(z.label));
  const meta = [shortName(x.s), info['release date'] || (x.y || ''), x.dev || info.developer, info.publisher && info.publisher !== (x.dev || info.developer) ? info.publisher : ''].filter(Boolean);
  $('#info').innerHTML = `<p class="who">${esc(secName(x.s))}</p>
    <h2 class="ttl"><a href="https://www.zophar.net/music/${esc(x.s)}/${esc(x.g)}" target="_blank" rel="noopener">${esc(x.t)}</a></h2>
    ${x.alt ? `<p class="imeta">${esc(x.alt)}</p>` : ''}
    <p class="imeta">${meta.map(esc).join(' · ')}</p>
    ${det ? `<p class="stats">${fmtN(det.tracks.length)} track${det.tracks.length === 1 ? '' : 's'}</p>` : `<p class="cmt">${esc(err || 'Couldn’t read this game’s tracks.')} Open it on Zophar instead.</p>`}
    <div class="links">
      <a class="btn" href="https://www.zophar.net/music/${esc(x.s)}/${esc(x.g)}" target="_blank" rel="noopener">Zophar ↗</a>
      ${zip ? `<a class="btn" href="${esc(zip.u)}" target="_blank" rel="noopener">${esc(zip.label.replace(/^Download all files as /i, 'All as '))} ↗</a>` : ''}
      <a class="btn" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener">YouTube ↗</a>
      <a class="btn" href="https://vgmdb.net/search?q=${encodeURIComponent(x.t)}" target="_blank" rel="noopener">VGMdb ↗</a>
      <a class="btn" href="https://bandcamp.com/search?q=${q}" target="_blank" rel="noopener">Bandcamp ↗</a>
    </div>`;
  pl = { tracks: det ? det.tracks : [], ti: -1, x };
  drawTracks();
  if (pl.tracks.length) {
    const want = run.file ? pl.tracks.findIndex(t => fileOf(t.u) === run.file) : 0;
    run.file = null;
    playTrack(Math.max(0, want), prefs.auto);
  } else { au.pause(); au.removeAttribute('src'); paintSeek(); $('#nowTrack').textContent = ''; }
  drawVerdict(); drawHead();
}
function drawTracks() {
  const x = pl.x;
  $('#vids').innerHTML = pl.tracks.map((t, i) => {
    const kept = !!val('gseen', trackKey(x, t));
    return `<li class="trow"><button type="button" class="trk${i === pl.ti ? ' on' : ''}" data-ti="${i}"><span class="ic"><svg viewBox="0 0 24 24"><path d="${PLAY}"/></svg></span><span class="nm">${t.no ? `<span class="muted">${esc(t.no)}</span> ` : ''}${esc(t.n || fileOf(t.u))}</span><span class="d">${esc(t.d)}</span></button><button type="button" class="trk-save${kept ? ' on' : ''}" data-keep="${i}" aria-pressed="${kept}" aria-label="${kept ? 'Remove this track from Kept' : 'Keep just this track'}">${HEART}</button></li>`;
  }).join('');
}
$('#vids').addEventListener('click', e => {
  const k = e.target.closest('[data-keep]');
  if (k) { keepTrack(+k.dataset.keep); return; }
  const b = e.target.closest('[data-ti]');
  if (b) playTrack(+b.dataset.ti, true);
});
function keepTrack(i) {
  const x = pl.x, t = pl.tracks[i];
  if (!x || !t) return;
  const k = trackKey(x, t);
  if (val('gseen', k)) { put('gseen', k, null); toast('Track removed from Kept'); }
  else { put('gseen', k, { x: 't', r: { s: x.s, g: x.g, gt: x.t, c: shortName(x.s), y: x.y, n: t.n || fileOf(t.u), no: t.no, d: t.d, u: t.u } }); toast(`Kept “${t.n || fileOf(t.u)}”`); }
  recount(); drawTracks();
}
function playTrack(i, auto = true) {
  const t = pl.tracks[i];
  if (!t) return;
  pl.ti = i; drawTracks();
  au.src = t.u;
  $('#nowTrack').textContent = `${i + 1} of ${pl.tracks.length}: ${t.n || fileOf(t.u)}`;
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.n || fileOf(t.u), artist: pl.x.t, album: secName(pl.x.s) }); } catch { /* old browser */ }
  }
  if (auto) au.play().catch(() => {});
}
const PLAYIC = () => $('#cPlayIc').setAttribute('d', au.paused ? PLAY : PAUSE);
au.addEventListener('play', PLAYIC); au.addEventListener('pause', PLAYIC);
au.addEventListener('ended', () => { if (pl.ti < pl.tracks.length - 1) playTrack(pl.ti + 1, true); });
au.addEventListener('error', () => { if (au.getAttribute('src')) toast('That track wouldn’t play'); });
au.addEventListener('timeupdate', () => { if (!dragging) paintSeek(); });
au.addEventListener('loadedmetadata', () => paintSeek());
let dragging = false;
function paintSeek(t = au.currentTime, d = au.duration) {
  d = isFinite(d) ? d : 0;
  const f = d > 0 ? Math.min(1, Math.max(0, t / d)) : 0;
  $('#prog').style.width = (f * 100) + '%'; $('#seekKnob').style.left = (f * 100) + '%';
  $('#tNow').textContent = fmtT(t); $('#tEnd').textContent = d > 0 ? fmtT(d) : '–:––';
  const s = $('#seek'); s.classList.toggle('off', !(d > 0));
  s.setAttribute('aria-valuemax', Math.floor(d)); s.setAttribute('aria-valuenow', Math.floor(t || 0));
}
const dur = () => (isFinite(au.duration) ? au.duration : 0);
function seekTo(s) { if (!dur()) return; au.currentTime = Math.max(0, Math.min(s, dur() - 0.5)); if (au.paused) au.play().catch(() => {}); paintSeek(); }
const seekEl = $('#seek');
const frac = e => { const r = seekEl.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
seekEl.addEventListener('pointerdown', e => { if (!dur()) return; dragging = true; seekEl.setPointerCapture(e.pointerId); paintSeek(frac(e) * dur()); });
seekEl.addEventListener('pointermove', e => { if (dragging) paintSeek(frac(e) * dur()); });
seekEl.addEventListener('pointerup', e => { if (!dragging) return; dragging = false; seekTo(frac(e) * dur()); });
seekEl.addEventListener('pointercancel', () => { dragging = false; });
const togglePlay = () => { if (!au.getAttribute('src')) { if (pl.tracks.length) playTrack(Math.max(0, pl.ti)); return; } au.paused ? au.play().catch(() => {}) : au.pause(); };
$('#cPlay').onclick = togglePlay;
$('#cBack').onclick = () => seekTo(au.currentTime - 10);
$('#cFwd').onclick = () => seekTo(au.currentTime + 10);
$('#cFwd30').onclick = () => seekTo(au.currentTime + 30);
$('#cNext').onclick = () => playTrack(Math.min(pl.tracks.length - 1, pl.ti + 1));
$('#cPrev').onclick = () => (au.currentTime > 3 || pl.ti <= 0 ? seekTo(0) : playTrack(pl.ti - 1));
if ('mediaSession' in navigator) {
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* unsupported */ } };
  h('play', () => au.play()); h('pause', () => au.pause());
  h('nexttrack', () => $('#cNext').click()); h('previoustrack', () => $('#cPrev').click());
  h('seekforward', () => seekTo(au.currentTime + 10)); h('seekbackward', () => seekTo(au.currentTime - 10));
}

/* ---------- deciding ---------- */
function snap(f) {
  const { x, det } = f, info = (det && det.info) || {};
  return { s: x.s, g: x.g, t: x.t, alt: x.alt, y: x.y, dev: x.dev || info.developer || '', pub: info.publisher || '', c: shortName(x.s), cover: (det && safe(det.cover)) || safe(x.th) || '' };
}
function verdict(v) {
  const r = run;
  if (!r || !r.front) return;
  const f = r.front, k = gkey(f.x), prev = val('gseen', k);
  put('gseen', k, v === 'd' ? { x: 'd' } : { x: v, r: snap(f) });
  if (!r.single && !(prev && ['k', 'l', 'd'].includes(prev.x))) r.done++;
  r.hist.push({ k, prev, i: r.i });
  if (r.hist.length > 40) r.hist.shift();
  recount();
  const said = v === 'k' ? 'Kept' : v === 'l' ? 'Saved for later' : 'Binned';
  toast(said, { label: 'Undo', fn: undo });
  if (r.single) { setTimeout(() => { stopRun(); showView('kept'); }, 250); return; }
  r.i++;
  next();
}
function undo() {
  const r = run;
  const u = r && r.hist.pop();
  if (!u) return;
  D.gseen[u.k] = { m: Date.now(), v: u.prev }; save('gseen'); markDirty('gseen', u.k);
  if (!(u.prev && ['k', 'l', 'd'].includes(u.prev.x)) && r.done) r.done--;
  recount();
  if (r.single) return;
  r.i = u.i;
  next();
}
$('#vKeep').onclick = () => verdict('k');
$('#vBin').onclick = () => verdict('d');
$('#vLater').onclick = () => verdict('l');
function drawVerdict() { $('#verdict').hidden = !(view === 'games' && run && run.front); }
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || $('#sheet').open) return;
  if (view !== 'games' || !run) return;
  const k = e.key;
  if (k === 'u' || k === 'U' || k === 'z' || k === 'Z') { undo(); e.preventDefault(); return; }
  if (!run.front) return;
  if (k === 'k' || k === 'K') verdict('k');
  else if (k === 'x' || k === 'X' || k === 'd' || k === 'D' || k === 'Backspace' || k === 'Delete') verdict('d');
  else if (k === 'l' || k === 'L') verdict('l');
  else if (k === 'h' || k === 'H') keepTrack(pl.ti);
  else if (k === ' ') togglePlay();
  else if (k === 'ArrowLeft') seekTo(au.currentTime - (e.shiftKey ? 30 : 10));
  else if (k === 'ArrowRight') seekTo(au.currentTime + (e.shiftKey ? 30 : 10));
  else if (k === 'ArrowUp') $('#cPrev').click();
  else if (k === 'ArrowDown') $('#cNext').click();
  else if (/^[0-9]$/.test(k)) seekTo(dur() * (+k) / 10);
  else return;
  e.preventDefault();
});
$('#backBtn').onclick = () => { const single = run && run.single; stopRun(); showView(single ? 'kept' : 'games'); };

/* ---------- kept ---------- */
let pileTab = 'k', pileLimit = 100, counts = { k: 0, l: 0, t: 0, d: 0 };
function recount() {
  counts = { k: 0, l: 0, t: 0, d: 0 };
  for (const k in D.gseen) { const v = D.gseen[k].v; if (v && counts[v.x] != null) counts[v.x]++; }
  $('#nKeep').textContent = counts.k + counts.t ? fmtN(counts.k + counts.t) : '';
  if (view === 'kept') drawPiles();
}
function pileItems() {
  const q = nkey($('#pileQ').value);
  return Object.entries(D.gseen).filter(([, e]) => e.v && e.v.x === pileTab && e.v.r)
    .map(([k, e]) => ({ k, m: e.m, r: e.v.r }))
    .filter(it => !q || nkey(`${it.r.t || it.r.gt} ${it.r.n || ''} ${it.r.dev || ''} ${it.r.c}`).includes(q))
    .sort((a, b) => b.m - a.m);
}
function drawPiles() {
  $('#pileSeg').innerHTML = [['k', 'Games'], ['t', 'Tracks'], ['l', 'Later']].map(([x, n]) => `<button type="button" class="chip" data-p="${x}" aria-pressed="${pileTab === x}">${n} <span class="n">${fmtN(counts[x])}</span></button>`).join('')
    + `<span class="chip-sep"></span><span class="muted" style="align-self:center;white-space:nowrap">${fmtN(counts.d)} binned</span>`;
  const items = pileItems();
  $('#pile').innerHTML = items.length ? items.slice(0, pileLimit).map(({ k, r }) => {
    const page = `https://www.zophar.net/music/${esc(r.s)}/${esc(r.g)}`;
    if (pileTab === 't') return `<li class="pitem" data-k="${esc(k)}"><div class="cv"></div>
      <p class="who">♪ ${esc(r.n)} <span class="t">${esc(r.d || '')}</span></p>
      <p class="meta">${esc(r.gt)} · ${esc([r.c, r.y || ''].filter(Boolean).join(' · '))}</p>
      <div class="acts"><button class="btn" type="button" data-a="listen">Play</button><a class="btn" href="${esc(safe(r.u))}" target="_blank" rel="noopener">MP3 ↗</a><a class="btn" href="${page}" target="_blank" rel="noopener">Zophar ↗</a><button class="btn ghost" type="button" data-a="rm">Remove</button></div></li>`;
    const moves = [pileTab !== 'k' ? ['k', 'Keep'] : null, pileTab !== 'l' ? ['l', 'Later'] : null, ['d', 'Bin']].filter(Boolean);
    return `<li class="pitem" data-k="${esc(k)}">${r.cover ? `<img class="cv" src="${esc(safe(r.cover))}" alt="" loading="lazy">` : '<div class="cv"></div>'}
      <p class="who">${esc(r.t)}</p>
      <p class="meta">${esc([r.c, r.y || '', r.dev].filter(Boolean).join(' · '))}</p>
      <div class="acts"><button class="btn" type="button" data-a="listen">Listen</button><a class="btn" href="${page}" target="_blank" rel="noopener">Zophar ↗</a>${moves.map(([x, n]) => `<button class="btn ghost" type="button" data-a="mv" data-x="${x}">${n}</button>`).join('')}</div></li>`;
  }).join('') : `<li class="empty-note">${$('#pileQ').value ? 'Nothing matches that.' : 'Nothing here yet.'}</li>`;
  $('#pileMore').hidden = items.length <= pileLimit;
}
$('#pileSeg').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { pileTab = b.dataset.p; pileLimit = 100; drawPiles(); } });
$('#pileQ').addEventListener('input', () => { pileLimit = 100; drawPiles(); });
$('#pileMore').onclick = () => { pileLimit += 200; drawPiles(); };
$('#pile').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'), li = e.target.closest('[data-k]');
  if (!b || !li) return;
  const k = li.dataset.k, v = val('gseen', k);
  if (!v) return;
  const r = v.r || {};
  if (b.dataset.a === 'listen') openOne(v.x === 't' ? { s: r.s, g: r.g, t: r.gt, alt: '', y: r.y, dev: '' } : { s: r.s, g: r.g, t: r.t, alt: r.alt || '', y: r.y, dev: r.dev || '' }, v.x === 't' ? fileOf(r.u) : null);
  else if (b.dataset.a === 'rm') { put('gseen', k, null); recount(); toast('Removed', { label: 'Undo', fn: () => { put('gseen', k, v); recount(); } }); }
  else if (b.dataset.a === 'mv') {
    const x = b.dataset.x;
    put('gseen', k, x === 'd' ? { x } : { ...v, x }); recount();
    toast(x === 'k' ? 'Moved to Games' : x === 'l' ? 'Moved to Later' : 'Binned', { label: 'Undo', fn: () => { put('gseen', k, v); recount(); } });
  }
});
$('#copyPile').onclick = async () => {
  const items = pileItems();
  if (!items.length) { toast('Nothing to copy'); return; }
  const lines = items.map(({ r }) => pileTab === 't'
    ? `${r.n} (${r.gt}, ${r.c}${r.y ? ' ' + r.y : ''}) ${r.u}`
    : `${r.t} (${[r.c, r.y, r.dev].filter(Boolean).join(', ')}) https://www.zophar.net/music/${r.s}/${r.g}`);
  const text = [pileTab === 't' ? 'Game music tracks I kept:' : pileTab === 'l' ? 'Game soundtracks I saved for later:' : 'Game soundtracks I kept:', '', ...lines].join('\n');
  try { await navigator.clipboard.writeText(text); toast(`Copied ${fmtN(items.length)}`); }
  catch { sheet(`<h2>Copy this list</h2><textarea readonly>${esc(text)}</textarea><div class="row"><button class="btn ghost" value="close">Close</button></div>`); }
};

/* ---------- sync (own space, same code as the rest of the app) ---------- */
const syncCode = () => { try { const s = JSON.parse(localStorage.getItem('crate.sync') || 'null'); return s && s.code ? s.code : ''; } catch { return ''; } };
let sy = ls.get('sync', { code: '', since: 0, dirty: {} });
let syBusy = false, syAgain = false, syTimer = 0;
function markDirty(n, k) { if (!syncCode()) return; (sy.dirty[n] ||= {})[k] = 1; ls.set('sync', sy); uploadLater(); }
function scheduleSync(ms = 4000) { if (!syncCode()) return; clearTimeout(syTimer); syTimer = setTimeout(() => runSync('open'), ms); }
/* decisions are uploaded in batches, to stay inside Vercel's free allowance: see syncgate.js */
let upTimer = 0;
const isDirty = () => NAMES.some(n => Object.keys(sy.dirty[n] || {}).length);
function uploadLater() { if (!upTimer) upTimer = setTimeout(() => { upTimer = 0; runSync('timer'); }, SyncGate.EVERY); }
async function runSync(why = 'open') {
  const code = syncCode();
  if (!code) return;
  if (syBusy) { if (why !== 'leave' && syAgain !== 'now') syAgain = why; return; }
  if (sy.code !== code) why = 'now';
  const upload = SyncGate.may('games', why);
  if (why === 'leave' && !(upload && isDirty())) return;
  syBusy = true;
  if (sy.code !== code) { sy = { code, since: 0, dirty: {} }; NAMES.forEach(n => { sy.dirty[n] = {}; Object.keys(D[n]).forEach(k => { sy.dirty[n][k] = 1; }); }); }
  const changes = {}, sent = {};
  if (upload) NAMES.forEach(n => { for (const k in (sy.dirty[n] || {})) { const e = D[n][k]; if (!e) { delete sy.dirty[n][k]; continue; } (changes[n] ||= {})[k] = { m: e.m, v: e.v }; (sent[n] ||= {})[k] = e.m; } });
  const body = JSON.stringify({ code, space: 'games', since: sy.since || 0, changes });
  const uploading = upload && Object.keys(changes).length > 0;
  if (uploading) SyncGate.tried('games');
  else if (isDirty()) uploadLater();
  try {
    const res = await fetch('api/digsync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: why === 'leave' && new Blob([body]).size < 60000 });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `The server answered ${res.status}`);
    for (const n in sent) for (const k in sent[n]) if (D[n][k] && D[n][k].m === sent[n][k]) delete sy.dirty[n][k];
    let touched = false;
    NAMES.forEach(n => { for (const [k, e] of Object.entries((j.changes && j.changes[n]) || {})) { const cur = D[n][k]; if (!cur || e.m > cur.m) { D[n][k] = e; touched = true; save(n); } } });
    sy.since = j.seq || sy.since;
    if (touched) { recount(); if (view === 'games' && !run) drawSummary(); }
  } catch { /* try again later */ }
  finally { ls.set('sync', sy); syBusy = false; if (isDirty()) uploadLater(); if (syAgain) { const w = syAgain; syAgain = false; setTimeout(() => runSync(w), 500); } }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); else { flush(); runSync('leave'); } });
window.addEventListener('pagehide', flush);

/* ---------- sheet, toast, views ---------- */
function sheet(html) { $('#sheetBody').innerHTML = html; const d = $('#sheet'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') e.target.close(); });
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = esc(msg) + (action ? `<button type="button">${esc(action.label)}</button>` : '');
  t.classList.toggle('act', !!action);
  if (action) t.querySelector('button').onclick = () => { action.fn(); t.classList.remove('show'); };
  t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), action ? 4500 : 2200);
}
let view = 'games';
function showView(v) {
  if (v !== 'kept') v = 'games';
  view = v;
  $('#vGames').hidden = v !== 'games'; $('#vKept').hidden = v !== 'kept';
  document.querySelectorAll('#sub [data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  if (v === 'games') { $('#home').hidden = !!run; $('#run').hidden = !run; if (!run) drawSummary(); }
  if (v === 'kept') drawPiles();
  drawVerdict();
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
}
document.querySelectorAll('#sub [data-v]').forEach(b => { b.onclick = () => showView(b.dataset.v); });

async function init() {
  const got = await Promise.all(NAMES.map(n => idb.get(n)));
  NAMES.forEach((n, i) => { if (got[i] && typeof got[i] === 'object') D[n] = got[i]; });
  recount(); fillForm();
  showView(location.hash.slice(1) || 'games');
  try {
    await loadIndex();
    prefs.cons = prefs.cons.filter(s => index.sections.some(x => x.s === s));
    if (!prefs.cons.length && index.sections.length) prefs.cons = [index.sections.find(x => x.s === 'playstation2-psf2') ? 'playstation2-psf2' : index.sections[0].s];
    drawConsoles(); drawSummary();
  } catch {
    $('#gSum').textContent = 'The game lists arrive with the next nightly collection. Check back after that.';
    $('#goBtn').disabled = true; $('#luckyBtn').disabled = true;
  }
  if (syncCode()) scheduleSync(300);
}
init();
}
