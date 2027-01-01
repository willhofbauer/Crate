/* Crate: one feed of new records from your shops and your Bandcamp, with a crate to buy from. */
{
const $ = (s, el = document) => el.querySelector(s);
const SHOPS = {
  hardwax: { n: 'Hard Wax', c: 'var(--ink)' }, juno: { n: 'Juno', c: '#ff6a00' }, phonica: { n: 'Phonica', c: '#00a2a2' },
  boomkat: { n: 'Boomkat', c: '#d0215f' }, dubwise: { n: 'Dubwise Vinyl', c: '#2f8f3a' }, bandcamp: { n: 'Bandcamp', c: '#1da0c3' },
  idlehands: { n: 'Idle Hands', c: '#e5502b' }, decks: { n: 'Decks.de', c: '#e0a800' }, honestjons: { n: "Honest Jon's", c: '#7b4fa6' },
  yoyaku: { n: 'Yoyaku', c: '#d81b7a' }, meditations: { n: 'Meditations', c: '#5f7f3a' }, rubadub: { n: 'Rubadub', c: '#e4572e' }, rana: { n: 'Rana Musica', c: '#2b8fbd' }, teq: { n: 'T.E.Q', c: '#00897b' }, dnr: { n: 'DNR Vinyl', c: '#c0392b' },
  oneeyewitness: { n: 'One Eye Witness', c: '#5c6bc0' },
  digital: { n: 'Bandcamp (digital)', c: '#2440ff' },
};
const CHANNELS = ['hardwax', 'idlehands', 'honestjons', 'decks', 'yoyaku', 'rana', 'teq', 'dubwise', 'rubadub', 'dnr', 'oneeyewitness', 'juno', 'phonica', 'boomkat', 'bandcamp'];
const GENRES = { house: 'House', techno: 'Techno', electro: 'Electro', dub: 'Dub / reggae', bass: 'UKG / bass', leftfield: 'Leftfield / ambient' };
const GENRE_KEYS = [...Object.keys(GENRES), 'other']; // other: the shop gave no genre, or one outside these
const PAGE = 30;
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.5 3 5 6.4 5c2.1 0 3.6 1.2 4.6 2.6l1 1.3 1-1.3C14 6.2 15.5 5 17.6 5 21 5 23.1 8.5 21.6 11.8 19.5 16.4 12 21 12 21z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4L12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><path d="M5 10.2a1.8 1.8 0 110 3.6 1.8 1.8 0 010-3.6zm7 0a1.8 1.8 0 110 3.6 1.8 1.8 0 010-3.6zm7 0a1.8 1.8 0 110 3.6 1.8 1.8 0 010-3.6z"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6h-2V7.4l-7.3 7.3-1.4-1.4L16.6 6H14zM5 6h6v2H7v9h9v-4h2v6H5z"/></svg>',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  resume: 'M8 5l11 7-11 7z',
};

/* ---------- storage (this phone only; use Back up to move it) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('crate.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('crate.' + k, JSON.stringify(v)); } catch { toast('Could not save on this device'); } },
};
let crate = store.get('crate', {});        // key -> { s: savedAt, shop, r: snapshot, b: boughtAt }
let skipped = store.get('skipped', {});    // key -> time
let heard = store.get('heard', {});        // key -> time
let hidden = store.get('hidden', []);      // [{ t: 'a' artist | 'l' label, n: name, s: time }]
let favs = store.get('favs', []);          // favourite artists and labels, same shape as hidden
let prefs = Object.assign({ shops: [], fmt: '', genres: [], fresh: false, unheard: false, english: true }, store.get('prefs', {}));
const visits = store.get('visits', {});
const todayStr = new Date().toLocaleDateString('en-CA');
if (visits.current !== todayStr) { visits.previous = visits.current || ''; visits.current = todayStr; store.set('visits', visits); }

let feed = { releases: [], status: {} };
let all = [], list = [], rendered = 0, query = '';
let now = null; // { k, ti }
let mode = 'feed'; // feed | bandcamp
prefs.off = Array.isArray(prefs.off) ? prefs.off : [];
if (prefs.shops && prefs.shops.length) { prefs.off = Object.keys(SHOPS).filter(x => !prefs.shops.includes(x)); prefs.shops = []; store.set('prefs', prefs); }
prefs.goff = Array.isArray(prefs.goff) ? prefs.goff : []; // genres filtered out
// the old genre chips only worked as "show just these": carry that choice over
if (prefs.genres && prefs.genres.length) { prefs.goff = Object.keys(GENRES).filter(g => !prefs.genres.includes(g) && !(g === 'electro' && prefs.genres.includes('techno'))); prefs.gmix = true; prefs.genres = []; store.set('prefs', prefs); }
prefs.bc = Object.assign({ from: '', kind: '', pre: false, vinyl: false, tag: '' }, prefs.bc || {});

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safe = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';
const shopName = s => (SHOPS[s] || { n: s }).n;
/* a single track in the crate is filed under its record's key plus ::t and the track's number */
const TRK = '::t';
const baseKey = k => { const i = k.indexOf(TRK); return i < 0 ? k : k.slice(0, i); };
const trackKey = (k, i) => k + TRK + i;
const PENCIL = '<svg viewBox="0 0 24 24"><path d="M4 17.3V20h2.7L17.4 9.3l-2.7-2.7zM19.7 7a1 1 0 000-1.4l-1.3-1.3a1 1 0 00-1.4 0l-1.2 1.2 2.7 2.7z"/></svg>';
const dot = s => `<span class="dot" style="background:${(SHOPS[s] || {}).c || '#888'}"></span>`;
const hasDigital = r => !!r.digital || r.offers.some(o => (o.formats || []).includes('digital'));
const hasVinyl = r => r.offers.some(o => (o.formats || []).includes('vinyl'));
const JA = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff66-\uff9f]/;
/* hidden artists and labels: matched on a loose spelling so future releases are caught too */
const nkey = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const VARIOUS = /^(various( artists)?|va|v\/a|unknown( artist)?|various artists?)$/i;
const ARTIST_SPLIT = /\s*(?:,|&|\+|\/|\s(?:x|vs\.?|feat\.?|ft\.?|featuring|with|pres\.?|presents?|aka)\s)\s*/i;
function artistParts(a) {
  const whole = String(a || '').trim();
  if (!whole || VARIOUS.test(whole)) return [];
  const parts = whole.split(ARTIST_SPLIT).map(x => x.trim()).filter(x => nkey(x).length > 1 && !VARIOUS.test(x));
  return [...new Set([whole, ...parts])];
}
let hiddenKeys = new Set();
function rebuildHidden() { hiddenKeys = new Set(hidden.map(h => h.t + ':' + nkey(h.n))); favKeys = new Set(favs.map(h => h.t + ':' + nkey(h.n))); }
let favKeys = new Set();
rebuildHidden();
function isFavRec(r) {
  if (!favKeys.size) return false;
  if (artistParts(r.artist).some(p => favKeys.has('a:' + nkey(p)))) return true;
  if (r.label && favKeys.has('l:' + nkey(r.label))) return true;
  if (r.bc && r.bc.from && favKeys.has((r.bc.isLabel ? 'l:' : 'a:') + nkey(r.bc.from))) return true;
  return false;
}
function isHidden(r) {
  if (!hiddenKeys.size) return false;
  if (artistParts(r.artist).some(p => hiddenKeys.has('a:' + nkey(p)))) return true;
  if (r.label && hiddenKeys.has('l:' + nkey(r.label))) return true;
  if (r.bc) { const k = nkey(r.bc.from); if (hiddenKeys.has('a:' + k) || hiddenKeys.has('l:' + k)) return true; }
  return false;
}
const hasJa = r => [r.artist, r.title, r.label, r.blurb].some(t => t && JA.test(t));
let trCache = store.get('tr', {});
/* Translate Japanese to English with the free MyMemory service, in pieces it accepts. */
async function translateText(text) {
  text = (text || '').trim();
  if (!text) return '';
  if (trCache[text]) return trCache[text];
  const pieces = [];
  let cur = '';
  for (const part of text.split(/(?<=[。！？!?\n])/)) {
    if ((cur + part).length > 150 && cur) { pieces.push(cur); cur = ''; }
    cur += part;
  }
  if (cur) pieces.push(cur);
  const out = [];
  for (const piece of pieces.slice(0, 4)) {
    const res = await fetch('https://api.mymemory.translated.net/get?langpair=ja|en&q=' + encodeURIComponent(piece.slice(0, 160)));
    const data = await res.json();
    const t = (data.responseData && data.responseData.translatedText) || '';
    if (!res.ok || data.quotaFinished || /MYMEMORY WARNING/i.test(t)) throw new Error('quota');
    out.push(t);
  }
  const joined = out.join(' ') + (pieces.length > 4 ? ' …' : '');
  trCache[text] = joined;
  const keys = Object.keys(trCache);
  if (keys.length > 400) keys.slice(0, keys.length - 400).forEach(k => delete trCache[k]);
  store.set('tr', trCache);
  return joined;
}
const googleTranslate = text => 'https://translate.google.com/?sl=ja&tl=en&op=translate&text=' + encodeURIComponent((text || '').slice(0, 1500));
const byKey = new Map();
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = esc(msg) + (action ? `<button type="button">${esc(action.label)}</button>` : '');
  t.classList.toggle('act', !!action);
  if (action) t.querySelector('button').onclick = () => { action.fn(); t.classList.remove('show'); };
  t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), action ? 5000 : 2200);
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.replace(' UTC', 'Z').replace(' ', 'T'));
  return isNaN(d) ? iso : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
/* Genres as the filter and the cards use them. The nightly run files electro, acid and anything from
   Detroit under techno, so this splits electro out and drops techno where the shop's own styles
   say something else (acid house, Detroit house). Hard Wax names the genre in its one-line blurb. */
const HW_GENRES = {
  house: /\b(House|Disco)\b/, techno: /\bTechno\b/, electro: /\bElectro\b/, dub: /\b(Dub|Reggae|Dancehall)\b/,
  bass: /\b(Bass|Dubstep|D&B|Jungle|Grime|UK Funky|UK Garage|Juke|Footwork|Breakbeat)\b/, leftfield: /\b(Ambient|Drone|Experimental|Electronica|IDM|Jazz)\b/,
};
function genresOf(r) {
  const g = new Set(r.tags || []), raw = r.raw || [];
  const hw = r.offers.some(o => o.shop === 'hardwax') ? r.blurb || '' : '';
  if (!g.size) for (const k in HW_GENRES) if (HW_GENRES[k].test(hw)) g.add(k);
  const words = [...raw, hw].join(' | ');
  if (/\btech[\s-]?house\b/i.test(words)) g.add('house');
  if (g.has('techno')) {
    if (/\belectro\b(?![\s-]*(house|pop))/i.test(words)) g.add('electro');
    // five or more styles may have been cut short, so techno could be one of the missing ones
    if (!/te(ch|k)no\b/i.test(words) && raw.length < 5 && g.size > 1) g.delete('techno');
  }
  return g.size ? GENRE_KEYS.filter(k => g.has(k)) : ['other'];
}
function searchLinks(r) {
  const q = encodeURIComponent(`${r.artist} ${r.title}`.trim());
  return [
    ['Bandcamp', `https://bandcamp.com/search?q=${q}&item_type=a`],
    ['7digital', `https://uk.7digital.com/search?q=${q}`],
    ['Beatport', `https://www.beatport.com/search?q=${q}`],
    ['Discogs', `https://www.discogs.com/search/?q=${q}&type=release`],
  ];
}

/* ---------- load ---------- */
async function load() {
  try {
    const res = await fetch('data/feed.json?v=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    feed = await res.json();
  } catch {
    feed = { releases: [], status: null };
  }
  all = mix(feed.releases || []);
  all.forEach((r, i) => { r.i = i; r.g = genresOf(r); byKey.set(r.k, r); });
  // keep crate snapshots fresh while the record is still in the feed
  let changed = false;
  for (const k in crate) { const r = byKey.get(baseKey(k)); if (r) { crate[k].r = snap(r); changed = true; } }
  if (changed) store.set('crate', crate);
  drawChips(); drawStatus(); apply(); drawCrate(); drawSyncNote();
  if (sync) scheduleSync(600);
}

/* Within each day, deal the records out shop by shop so one shop never floods the feed. */
function mix(rs) {
  const days = new Map();
  rs.forEach(r => { if (!days.has(r.first)) days.set(r.first, []); days.get(r.first).push(r); });
  const out = [];
  [...days.keys()].sort().reverse().forEach(d => {
    const piles = new Map();
    days.get(d).forEach(r => { const s = r.offers[0]?.shop || 'x'; if (!piles.has(s)) piles.set(s, []); piles.get(s).push(r); });
    const ps = [...piles.values()];
    for (let i = 0; ps.some(p => i < p.length); i++) ps.forEach(p => { if (i < p.length) out.push(p[i]); });
  });
  return out;
}

function snap(r) {
  const { k, artist, title, label, cat, cover, offers, digital, tracks, embeds, first } = r;
  return { k, artist, title, label, cat, cover, offers, digital, tracks: (tracks || []).slice(0, 8), embeds, first };
}

/* ---------- sync between devices ----------
   Every change to the crate, skips, hidden names and what you've heard is timed. On open, on
   coming back to the app, the app fetches what other devices changed (api/sync keeps the newest
   version of each item). Its own changes are uploaded in batches: see syncgate.js. */
const SYNC_NAMES = ['crate', 'skipped', 'hidden', 'heard', 'favs'];
const SYNC_ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
let sync = store.get('sync', null);  // { code, at, err, log: { name: { key: changedAt } }, shadow: { name: { key: fingerprint } } }
const rawSet = store.set.bind(store);
const syncValue = n => n === 'crate' ? crate : n === 'skipped' ? skipped : n === 'hidden' ? hidden : n === 'favs' ? favs : heard;
const asMap = (n, v) => n === 'hidden' || n === 'favs' ? Object.fromEntries((v || []).map(h => [h.t + ':' + nkey(h.n), h])) : (v || {});
// a crate entry's record snapshot is refreshed from the feed on every device, so it isn't a change
const fingerprint = (n, v) => JSON.stringify(n === 'crate' ? [v.s, v.b || 0, v.shop || '', ...(v.n ? [v.n] : [])] : v);
const itemTime = (n, v) => n === 'crate' ? Math.max(v.s || 0, v.b || 0, v.nt || 0) : n === 'hidden' || n === 'favs' ? (v.s || 0) : (+v || 0);
function noteChanges(n, first) {
  if (!sync) return false;
  const cur = asMap(n, syncValue(n)), sh = (sync.shadow[n] ||= {}), lg = (sync.log[n] ||= {}), now = Date.now();
  let changed = false;
  for (const k in cur) { const f = fingerprint(n, cur[k]); if (sh[k] !== f) { sh[k] = f; lg[k] = first ? (itemTime(n, cur[k]) || now) : now; changed = true; } }
  for (const k in sh) if (!(k in cur)) { delete sh[k]; lg[k] = now; changed = true; }
  return changed;
}
const saveSync = () => rawSet('sync', sync);
store.set = (k, v) => {
  rawSet(k, v);
  if (sync && SYNC_NAMES.includes(k) && noteChanges(k)) { saveSync(); if (k !== 'heard') uploadLater(); }
};
/* anything changed here since the last upload? (what you've heard only goes along with the rest) */
const uploadPending = () => SYNC_NAMES.some(n => n !== 'heard' && Object.values(sync.log[n] || {}).some(m => m > (sync.up || 0)));
function syncDoc() {
  const doc = { v: 1 };
  for (const n of SYNC_NAMES) {
    const cur = asMap(n, syncValue(n)), lg = sync.log[n] || {}, out = {};
    for (const k in lg) out[k] = { m: lg[k], v: k in cur ? cur[k] : null };
    doc[n] = out;
  }
  return doc;
}
function takeDoc(doc, startedAt) {
  const before = { crate: Object.keys(crate).map(k => k + fingerprint('crate', crate[k])).join(), skipped: Object.keys(skipped).join(), hidden: JSON.stringify(hidden), favs: JSON.stringify(favs) };
  for (const n of SYNC_NAMES) {
    const remote = (doc && doc[n]) || {}, cur = asMap(n, syncValue(n)), lg = (sync.log[n] ||= {}), sh = (sync.shadow[n] ||= {}), next = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(cur), ...Object.keys(lg)])) {
      const r = remote[k];
      if ((lg[k] || 0) > startedAt || !r) {          // changed here while syncing, or not on the server: keep ours
        if (k in cur) next[k] = cur[k]; else if (!r && (lg[k] || 0) <= startedAt) delete lg[k];
        continue;
      }
      lg[k] = r.m;
      if (r.v === null) { delete sh[k]; continue; }
      let v = r.v;
      if (n === 'crate' && v && v.r) { const live = byKey.get(baseKey(k)); if (live) v = { ...v, r: snap(live) }; }
      next[k] = v; sh[k] = fingerprint(n, v);
    }
    if (n === 'crate') crate = next; else if (n === 'skipped') skipped = next; else if (n === 'heard') heard = next; else if (n === 'favs') favs = Object.values(next); else hidden = Object.values(next);
    rawSet(n, syncValue(n));
  }
  rebuildHidden();
  const after = { crate: Object.keys(crate).map(k => k + fingerprint('crate', crate[k])).join(), skipped: Object.keys(skipped).join(), hidden: JSON.stringify(hidden), favs: JSON.stringify(favs) };
  if (before.skipped !== after.skipped || before.hidden !== after.hidden || before.favs !== after.favs) { drawChips(); apply(); }
  if (before.crate !== after.crate) {
    drawCrate(); syncPlayerSave();
    document.querySelectorAll('#feed .rel').forEach(li => paintSavedIn(li));
  }
}
let syncBusy = false, syncAgain = false, syncTimer = 0;
function scheduleSync(ms = 2500) { if (!sync) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync('open'), ms); }
let uploadTimer = 0;
function uploadLater() { if (sync && !uploadTimer) uploadTimer = setTimeout(() => { uploadTimer = 0; runSync('timer'); }, SyncGate.EVERY); }
async function runSync(why = 'open') {
  if (!sync) return;
  if (syncBusy) { if (why !== 'leave' && syncAgain !== 'now') syncAgain = why; return; }
  const upload = SyncGate.may('crate', why);
  if (!upload && why === 'leave') return;
  syncBusy = true;
  const startedAt = Date.now();
  SYNC_NAMES.forEach(n => noteChanges(n));
  try {
    // without save, the server only answers with the merged version; "pending" says we hold something it doesn't
    const send = async save => {
      const body = JSON.stringify({ code: sync.code, doc: syncDoc(), save });
      const res = await fetch('api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: why === 'leave' && new Blob([body]).size < 60000 });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `The server answered ${res.status}`);
      return j;
    };
    let j = null, at = Date.now();
    if (why === 'now' || (upload && why !== 'open')) {
      if (why === 'now' || uploadPending()) { SyncGate.tried('crate'); j = await send(true); }
    } else {
      j = await send(false);
      if (j.pending && upload && sync) { SyncGate.tried('crate'); at = Date.now(); j = await send(true); }
    }
    if (sync && j && !j.pending) sync.up = at; // the server has everything we had at that moment
    if (j && j.pending) uploadLater();
    if (sync && j) { takeDoc(j.doc, startedAt); sync.at = Date.now(); sync.err = ''; }
  } catch (e) {
    if (sync) sync.err = e instanceof TypeError ? 'No connection' : String(e.message || e);
    if (sync && uploadPending()) uploadLater();
  } finally {
    if (sync) saveSync();
    syncBusy = false; drawSyncNote();
    if (syncAgain) { const w = syncAgain; syncAgain = false; setTimeout(() => runSync(w), 400); }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); else runSync('leave'); });
const fmtCode = c => c.match(/.{1,4}/g).join('-');
const readCode = t => String(t || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
function newCode() { const b = crypto.getRandomValues(new Uint8Array(16)); return [...b].map(x => SYNC_ABC[x % 32]).join(''); }
function startSync(code) {
  sync = { code, at: 0, err: '', log: {}, shadow: {} };
  SYNC_NAMES.forEach(n => noteChanges(n, true));
  saveSync(); return runSync('now');
}
function syncAgo() {
  if (!sync) return '';
  if (sync.err) return `Sync problem: ${sync.err}`;
  if (!sync.at) return 'Syncing…';
  const m = Math.round((Date.now() - sync.at) / 60000);
  return m < 1 ? 'Synced just now' : m < 60 ? `Synced ${m} min ago` : `Synced ${fmtDate(new Date(sync.at).toISOString())}`;
}
function drawSyncNote() {
  const el = $('#syncNote'); if (!el) return;
  el.textContent = sync ? syncAgo() : '';
  el.classList.toggle('bad', !!(sync && sync.err));
  if ($('#sheet').open && $('#syncState')) $('#syncState').textContent = syncAgo();
}
function syncSheet() {
  const backup = `<details class="bk"><summary>Back up or move by hand</summary>
      <p class="muted">Copy this text somewhere safe, or paste it into Diggly Digs on another device and tap Restore.</p>
      <textarea id="bk">${esc(JSON.stringify({ crate, skipped, hidden, favs, v: 1 }))}</textarea>
      <div class="row"><button class="btn" type="button" id="bkCopy">Copy</button><button class="btn" type="button" id="bkRestore">Restore from text</button></div>
    </details>`;
  if (sync) {
    sheet(`<h2>Sync is on</h2>
      <p id="syncState" class="muted">${esc(syncAgo())}</p>
      <p>Your crate, skips, hidden artists and what you've played stay the same on every device using this code. Changes are saved here straight away and sent when you leave the app, or every 15 minutes. To add a device, open Diggly Digs there, tap <b>Sync</b> and enter:</p>
      <p class="sync-code" id="syncCode">${esc(fmtCode(sync.code))}</p>
      <div class="row"><button class="btn primary" type="button" id="syCopy">Copy code</button><button class="btn" type="button" id="syNow">Sync now</button></div>
      <p class="muted">Anyone with this code can see and change your crate, so keep it to yourself.</p>
      ${backup}
      <div class="row"><button class="btn ghost" type="button" id="syStop">Stop syncing on this device</button><button class="btn ghost" value="close">Close</button></div>`);
    $('#syCopy').onclick = async () => { try { await navigator.clipboard.writeText(fmtCode(sync.code)); toast('Code copied'); } catch { toast('Couldn’t copy. Write it down instead'); } };
    $('#syNow').onclick = () => { $('#syncState').textContent = 'Syncing…'; runSync('now'); };
    $('#syStop').onclick = () => { sync = null; localStorage.removeItem('crate.sync'); drawSyncNote(); $('#sheet').close(); toast('Sync is off on this device. Your crate stays here'); };
  } else {
    sheet(`<h2>Sync your crate</h2>
      <p>Keep your crate, skips, hidden artists and what you've played the same on your phone and laptop.</p>
      <h3 class="sheet-sub">Start here</h3>
      <p class="muted">Do this on one device. You'll get a code to enter on the others.</p>
      <div class="row"><button class="btn primary" type="button" id="syStart">Start syncing</button></div>
      <h3 class="sheet-sub">Already syncing on another device?</h3>
      <p class="muted">Enter the code it shows under Sync. What's on this device gets merged in, nothing is lost.</p>
      <div class="row"><input id="syIn" class="sync-in" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text"><button class="btn" type="button" id="syJoin">Join</button></div>
      ${backup}
      <div class="row"><button class="btn ghost" value="close">Close</button></div>`);
    $('#syStart').onclick = async () => { $('#syStart').disabled = true; await startSync(newCode()); syncSheet(); };
    $('#syJoin').onclick = async () => {
      const c = readCode($('#syIn').value);
      if (c.length !== 16 || [...c].some(ch => !SYNC_ABC.includes(ch))) { toast('That code should be 16 letters and numbers'); return; }
      $('#syJoin').disabled = true; await startSync(c);
      if (sync && !sync.err) toast(`Synced · ${Object.values(crate).filter(e => !e.b).length} in your crate`);
      syncSheet();
    };
  }
  $('#bkCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#bk').value); toast('Copied'); } catch { $('#bk').select(); } };
  $('#bkRestore').onclick = () => {
    try {
      const d = JSON.parse($('#bk').value);
      Object.assign(crate, d.crate || {}); Object.assign(skipped, d.skipped || {});
      (Array.isArray(d.hidden) ? d.hidden : []).forEach(h => { if (h && (h.t === 'a' || h.t === 'l') && h.n && !hiddenKeys.has(h.t + ':' + nkey(h.n))) { hidden.push(h); rebuildHidden(); } });
      (Array.isArray(d.favs) ? d.favs : []).forEach(h => { if (h && (h.t === 'a' || h.t === 'l') && h.n && !favKeys.has(h.t + ':' + nkey(h.n))) { favs.push(h); rebuildHidden(); } });
      store.set('crate', crate); store.set('skipped', skipped); store.set('hidden', hidden); store.set('favs', favs); drawChips(); drawCrate(); apply(); $('#sheet').close(); toast('Restored');
    } catch { toast('That text isn’t a backup'); }
  };
}

/* ---------- filters ---------- */
function drawChips() {
  if (mode === 'bandcamp') return drawBcChips();
  const shopsInFeed = [...new Set(all.flatMap(r => r.offers.map(o => o.shop)))];
  const order = CHANNELS.filter(s => shopsInFeed.includes(s));
  const c = [];
  c.push(`<button class="chip" data-chip="search" aria-pressed="${!$('.search').hidden}" aria-label="Search"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M10 3a7 7 0 015.6 11.2l4.6 4.6-1.4 1.4-4.6-4.6A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10z"/></svg></button>`);
  c.push(chip('fresh', 'New since last visit', prefs.fresh));
  c.push(chip('unheard', 'Unheard', prefs.unheard));
  c.push('<span class="chip-sep"></span>');
  c.push(chip('fmt:vinyl', 'Vinyl', prefs.fmt === 'vinyl'));
  c.push(chip('fmt:digital', 'Digital', prefs.fmt === 'digital'));
  if (favs.length || prefs.favs) c.push('<span class="chip-sep"></span>', chip('favs', `★ Favourites (${favs.length})`, prefs.favs));
  if (hidden.length) c.push('<span class="chip-sep"></span>', `<button class="chip" data-chip="hidden">Hidden (${hidden.length})</button>`);
  $('#chipRow').innerHTML = c.join('');
  drawGenres();
  drawChannels(order);
}
function bcReleases() { return all.filter(r => r.bc); }
function drawBcChips() {
  $('#chanRow').hidden = $('#genreRow').hidden = true;
  const rs = bcReleases();
  const counts = new Map();
  rs.forEach(r => counts.set(r.bc.from, (counts.get(r.bc.from) || 0) + 1));
  const names = [...counts.keys()].sort((a, b) => a.localeCompare(b));
  const isLabel = new Map(rs.map(r => [r.bc.from, r.bc.isLabel]));
  const opt = n => `<option value="${esc(n)}"${prefs.bc.from === n ? ' selected' : ''}>${esc(n)} (${counts.get(n)})</option>`;
  const labels = names.filter(n => isLabel.get(n)), artists = names.filter(n => !isLabel.get(n));
  const tagCounts = new Map();
  rs.forEach(r => (r.raw || []).forEach(t => tagCounts.set(t, (tagCounts.get(t) || 0) + 1)));
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t]) => t);
  const c = [];
  c.push(`<button class="chip" data-chip="search" aria-pressed="${!$('.search').hidden}" aria-label="Search"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M10 3a7 7 0 015.6 11.2l4.6 4.6-1.4 1.4-4.6-4.6A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10z"/></svg></button>`);
  c.push(`<select class="chip sel" data-bcsel aria-label="From"><option value="">From: everyone (${rs.length})</option>` +
    (labels.length ? `<optgroup label="Labels">${labels.map(opt).join('')}</optgroup>` : '') +
    (artists.length ? `<optgroup label="Artists">${artists.map(opt).join('')}</optgroup>` : '') + '</select>');
  c.push(chip('bc:kind:label', 'Labels', prefs.bc.kind === 'label'));
  c.push(chip('bc:kind:artist', 'Artists', prefs.bc.kind === 'artist'));
  c.push(chip('bc:pre', 'Pre-orders', prefs.bc.pre));
  c.push(chip('bc:vinyl', 'Vinyl', prefs.bc.vinyl));
  c.push(chip('unheard', 'Unheard', prefs.unheard));
  c.push(`<button class="chip" data-chip="bc:follows">Everyone you follow</button>`);
  if (favs.length || prefs.favs) c.push(chip('favs', `★ Favourites (${favs.length})`, prefs.favs));
  if (hidden.length) c.push(`<button class="chip" data-chip="hidden">Hidden (${hidden.length})</button>`);
  if (tags.length) c.push('<span class="chip-sep"></span>');
  tags.forEach(t => c.push(chip('bc:tag:' + t, t, prefs.bc.tag === t)));
  $('#chipRow').innerHTML = c.join('');
}
$('#chipRow').addEventListener('change', e => {
  const s = e.target.closest('[data-bcsel]'); if (!s) return;
  prefs.bc.from = s.value; store.set('prefs', prefs); apply(); window.scrollTo({ top: 0 });
});
function passesBc(r) {
  if (!r.bc || skipped[r.k] || isHidden(r)) return false;
  if (prefs.favs && !isFavRec(r)) return false;
  const f = prefs.bc;
  if (f.from && r.bc.from !== f.from) return false;
  if (f.kind === 'label' && !r.bc.isLabel) return false;
  if (f.kind === 'artist' && r.bc.isLabel) return false;
  if (f.pre && !r.offers.some(o => o.pre)) return false;
  if (f.vinyl && !hasVinyl(r)) return false;
  if (f.tag && !(r.raw || []).includes(f.tag)) return false;
  if (prefs.unheard && heard[r.k]) return false;
  if (query) {
    const hay = `${r.artist} ${r.title} ${r.label} ${r.bc.from} ${(r.raw || []).join(' ')}`.toLowerCase();
    if (!query.split(/\s+/).every(w => hay.includes(w))) return false;
  }
  return true;
}
function followsSheet() {
  const fol = feed.follows || [];
  const counts = new Map();
  bcReleases().forEach(r => counts.set(r.bc.from, (counts.get(r.bc.from) || 0) + 1));
  const row = f => `<li><button type="button" class="linkish" data-from="${esc(f.name)}">${esc(f.name)}</button>${counts.get(f.name) ? ` <span class="muted">${counts.get(f.name)} new</span>` : ''}${safe(f.url) ? ` · <a href="${esc(f.url)}" target="_blank" rel="noopener">Bandcamp ↗</a>` : ''}</li>`;
  const sorted = [...fol].sort((a, b) => a.name.localeCompare(b.name));
  const labels = sorted.filter(f => f.label), artists = sorted.filter(f => !f.label);
  sheet(`<h2>Everyone you follow</h2>
    ${fol.length ? `<p class="muted">${labels.length} labels and ${artists.length} artists. Tap a name to see only their releases. Bandcamp doesn't say which accounts are labels, so that split is a best guess.</p>
    ${labels.length ? `<h3 class="sheet-sub">Labels</h3><ul class="follows">${labels.map(row).join('')}</ul>` : ''}
    ${artists.length ? `<h3 class="sheet-sub">Artists</h3><ul class="follows">${artists.map(row).join('')}</ul>` : ''}`
    : '<p>Your follows list will appear after the next morning run.</p>'}
    <div class="row"><button class="btn" value="close">Close</button></div>`);
  $('#sheetBody').querySelectorAll('[data-from]').forEach(b => b.onclick = () => {
    prefs.bc.from = b.dataset.from; store.set('prefs', prefs); $('#sheet').close(); drawChips(); apply(); window.scrollTo({ top: 0 });
  });
}

function chip(id, label, on, shop) {
  return `<button class="chip" data-chip="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}">${shop ? dot(shop) : ''}${esc(label)}</button>`;
}
$('#chipRow').addEventListener('click', e => {
  const b = e.target.closest('[data-chip]'); if (!b) return;
  const [kind, val] = b.dataset.chip.split(':');
  if (kind === 'search') {
    const box = $('.search'); box.hidden = !box.hidden;
    if (!box.hidden) $('#q').focus(); else if (query) { $('#q').value = ''; query = ''; apply(); }
    drawChips(); return;
  }
  if (kind === 'hidden') { hiddenSheet(); return; }
  if (kind === 'bc') {
    const [, what, ...rest] = b.dataset.chip.split(':');
    const val2 = rest.join(':');
    if (what === 'follows') { followsSheet(); return; }
    if (what === 'kind') prefs.bc.kind = prefs.bc.kind === val2 ? '' : val2;
    if (what === 'pre') prefs.bc.pre = !prefs.bc.pre;
    if (what === 'vinyl') prefs.bc.vinyl = !prefs.bc.vinyl;
    if (what === 'tag') prefs.bc.tag = prefs.bc.tag === val2 ? '' : val2;
    store.set('prefs', prefs); drawChips(); apply(); window.scrollTo({ top: 0 }); return;
  }
  if (kind === 'favs') prefs.favs = !prefs.favs;
  else if (kind === 'fresh') prefs.fresh = !prefs.fresh;
  else if (kind === 'unheard') prefs.unheard = !prefs.unheard;
  else if (kind === 'fmt') prefs.fmt = prefs.fmt === val ? '' : val;
  store.set('prefs', prefs); drawChips(); apply(); window.scrollTo({ top: 0 });
});
const toggle = (arr, v) => arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v];

/* Genre and shop rows: everything on by default; tap one to drop it, hold one to show only that. */
function holdable(row, attr, onHold) {
  let timer = 0, held = false;
  row.addEventListener('pointerdown', e => {
    const b = e.target.closest(`[data-${attr}]`); held = false; clearTimeout(timer);
    if (!b || b.dataset[attr] === 'all' || b.dataset[attr] === 'mix') return;
    timer = setTimeout(() => { held = true; onHold(b.dataset[attr]); if (navigator.vibrate) navigator.vibrate(12); }, 550);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => row.addEventListener(ev, () => clearTimeout(timer)));
  row.addEventListener('contextmenu', e => { if (e.target.closest(`[data-${attr}]`)) e.preventDefault(); });
  return () => { const was = held; held = false; return was; }; // true when a click is just the end of a hold
}

/* Genres. Many records carry more than one, so dropping Techno also drops House / Techno and Dub /
   Techno records unless crossovers are kept (prefs.gmix). "Only Dub" starts with crossovers kept. */
const genreName = g => GENRES[g] || 'Other';
const isCrossover = r => r.g.some(g => prefs.goff.includes(g)) && r.g.some(g => !prefs.goff.includes(g));
const genreOut = r => r.g.some(g => prefs.goff.includes(g)) && !(prefs.gmix && isCrossover(r));
function drawGenres() {
  const row = $('#genreRow'), counts = {};
  all.forEach(r => r.g.forEach(g => { counts[g] = (counts[g] || 0) + 1; }));
  const order = GENRE_KEYS.filter(g => counts[g] || prefs.goff.includes(g));
  row.hidden = order.length < 2;
  const mixed = prefs.goff.length ? all.filter(isCrossover).length : 0;
  row.innerHTML = `<button class="chip" data-genre="all" aria-pressed="${!prefs.goff.length}">All genres</button>` +
    order.map(g => { const on = !prefs.goff.includes(g);
      return `<button class="chip shopc" data-genre="${g}" aria-pressed="${on}" aria-label="${esc(genreName(g))}, ${on ? 'showing' : 'filtered out'}">${esc(genreName(g))}<span class="n">${counts[g] || 0}</span></button>`; }).join('') +
    (mixed ? `<span class="chip-sep"></span><button class="chip shopc" data-genre="mix" aria-pressed="${!!prefs.gmix}" aria-label="Crossovers with the genres you dropped, ${prefs.gmix ? 'showing' : 'filtered out'}">Crossovers<span class="n">${mixed}</span></button>` : '');
}
function setGenres(off, mix) {
  prefs.goff = off; prefs.gmix = off.length ? !!mix : false;
  store.set('prefs', prefs); drawChips(); applyInPlace();
}
const genreRow = $('#genreRow');
const genreHeld = holdable(genreRow, 'genre', only => {
  setGenres(GENRE_KEYS.filter(g => g !== only), true);
  toast(`Only ${genreName(only)}`, { label: 'Show all', fn: () => setGenres([]) });
});
genreRow.addEventListener('click', e => {
  const b = e.target.closest('[data-genre]'); if (!b || genreHeld()) return;
  const g = b.dataset.genre;
  if (g === 'all') { setGenres([]); return; }
  if (g === 'mix') { setGenres(prefs.goff, !prefs.gmix); return; }
  const off = toggle(prefs.goff, g);
  if (![...genreRow.querySelectorAll('.shopc')].some(x => x.dataset.genre !== 'mix' && !off.includes(x.dataset.genre))) { toast('Keep at least one genre on, or tap All genres'); return; }
  setGenres(off, prefs.gmix);
  const mixed = off.includes(g) && !prefs.gmix ? all.filter(isCrossover).length : 0;
  if (mixed) toast(`${genreName(g)} out, crossovers too`, { label: 'Keep crossovers', fn: () => setGenres(prefs.goff, true) });
});
/* Re-filter without losing your place: carry on from the record at the top of the screen, or the next one left. */
function applyInPlace() {
  const under = $('.top').getBoundingClientRect().bottom;
  const li = window.scrollY > 200 && [...document.querySelectorAll('#feed .rel')].find(x => x.getBoundingClientRect().bottom > under + 40);
  const at = li && byKey.get(li.dataset.k), was = li ? li.getBoundingClientRect().top : 0;
  apply();
  if (!at || !list.length) { window.scrollTo({ top: 0 }); return; }
  let i = list.findIndex(r => r.i >= at.i);
  if (i < 0) i = list.length - 1;
  while (rendered <= i) renderMore();
  const to = $('#feed').children[i].getBoundingClientRect().top;
  window.scrollBy(0, to - (list[i] === at ? was : under + 10));
}

function drawChannels(order) {
  const row = $('#chanRow');
  row.hidden = order.length < 2;
  const counts = {};
  all.forEach(r => new Set(r.offers.map(o => o.shop)).forEach(s => { counts[s] = (counts[s] || 0) + 1; }));
  const offIn = prefs.off.filter(s => order.includes(s));
  row.innerHTML = `<button class="chip" data-chan="all" aria-pressed="${offIn.length ? 'false' : 'true'}">All shops</button>` +
    order.map(s => { const on = !prefs.off.includes(s);
      return `<button class="chip shopc" data-chan="${esc(s)}" aria-pressed="${on}" aria-label="${esc(shopName(s))}, ${on ? 'showing' : 'hidden'}">${dot(s)}${esc(shopName(s))}<span class="n">${counts[s] || 0}</span></button>`; }).join('');
}
function setChannels(off) {
  prefs.off = off; store.set('prefs', prefs); drawChips(); apply(); window.scrollTo({ top: 0 });
}
const chanRow = $('#chanRow');
const chanHeld = holdable(chanRow, 'chan', only => {
  setChannels(CHANNELS.filter(x => x !== only).concat(Object.keys(SHOPS).filter(x => !CHANNELS.includes(x) && x !== only)));
  toast(`Only ${shopName(only)}`, { label: 'Show all', fn: () => setChannels([]) });
});
chanRow.addEventListener('click', e => {
  const b = e.target.closest('[data-chan]'); if (!b || chanHeld()) return;
  const s = b.dataset.chan;
  if (s === 'all') { setChannels([]); return; }
  const shown = [...chanRow.querySelectorAll('.shopc')].map(x => x.dataset.chan).filter(x => !prefs.off.includes(x));
  if (shown.length === 1 && shown[0] === s) { toast('Keep at least one shop on, or tap All shops'); return; }
  setChannels(toggle(prefs.off, s));
});
let qTimer;
$('#q').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); apply(); window.scrollTo({ top: 0 }); }, 180); });

function passes(r) {
  if (skipped[r.k] || isHidden(r)) return false;
  if (prefs.favs && !isFavRec(r)) return false;
  if (prefs.off.length && !r.offers.some(o => !prefs.off.includes(o.shop))) return false;
  if (prefs.fmt === 'vinyl' && !hasVinyl(r)) return false;
  if (prefs.fmt === 'digital' && !hasDigital(r)) return false;
  if (prefs.goff.length && genreOut(r)) return false;
  if (prefs.fresh && !(r.first > (visits.previous || ''))) return false;
  if (prefs.unheard && heard[r.k]) return false;
  if (query) {
    const hay = `${r.artist} ${r.title} ${r.label} ${r.cat} ${(r.raw || []).join(' ')}`.toLowerCase();
    if (!query.split(/\s+/).every(w => hay.includes(w))) return false;
  }
  return true;
}
function apply() {
  if (mode === 'bandcamp') {
    list = all.filter(passesBc).sort((a, b) => (b.bc.day || b.first).localeCompare(a.bc.day || a.first));
  } else list = all.filter(passes);
  rendered = 0;
  $('#feed').innerHTML = '';
  renderMore();
  const empty = $('#empty');
  if (!all.length) {
    empty.hidden = false;
    empty.innerHTML = feed.status === null
      ? '<h2>No records yet</h2><p>The first nightly run hasn’t happened. On GitHub, open Actions → “Collect new releases” → Run workflow. It takes about 15 minutes.</p>'
      : '<h2>Nothing collected</h2><p>Every shop came back empty last night. Tap the status line above for details.</p>';
  } else if (!list.length) {
    empty.hidden = false;
    empty.innerHTML = mode === 'bandcamp' && !bcReleases().length
      ? '<h2>No Bandcamp releases yet</h2><p>They arrive with the morning run once your Bandcamp login is saved on GitHub.</p>'
      : '<h2>Nothing matches</h2><p>Try fewer filters.</p>';
  } else empty.hidden = true;
}
function renderMore() {
  const chunk = list.slice(rendered, rendered + PAGE);
  $('#feed').insertAdjacentHTML('beforeend', chunk.map(card).join(''));
  rendered += chunk.length;
}
new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && rendered < list.length) renderMore(); }, { rootMargin: '900px' }).observe($('#more'));

function drawStatus() {
  const st = feed.status;
  const el = $('#status');
  if (mode === 'bandcamp') {
    const bcStatus = (st && st.shops && st.shops.bandcamp) || {};
    const fol = feed.follows || [];
    el.innerHTML = bcStatus.ok === false
      ? `Bandcamp: ${esc(bcStatus.error || 'not connected')}`
      : `New from the ${fol.length || ''} artists and labels you follow · ${bcReleases().length} releases`;
    return;
  }
  if (!st) { el.textContent = 'Waiting for the first nightly run.'; return; }
  const bad = Object.entries(st.shops || {}).filter(([, v]) => !v.ok);
  const browse = (feed.browse || []).filter(b => safe(b.url));
  el.innerHTML = `Updated ${esc(fmtDate(feed.updated))} · ${all.length.toLocaleString()} records` +
    (bad.length ? ` · <button type="button" id="statusBtn">${bad.length} shop${bad.length > 1 ? 's' : ''} need a look</button>` : '') +
    (browse.length ? `<br>Also new at ${browse.map(b => `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.name)}</a>`).join(' · ')}` : '');
  const b = $('#statusBtn');
  if (b) b.onclick = () => sheet(`<h2>Last night’s run</h2><ul>${Object.entries(st.shops || {}).map(([s, v]) =>
    `<li><b>${esc(shopName(s))}</b>: ${v.ok ? `${v.found} listings, ${v.new} new` : esc(v.error || 'failed')}</li>`).join('')}</ul>
    <p>Shops change their pages now and then, which breaks the reader for that shop. The other shops keep working.</p>
    <div class="row"><button class="btn" value="close">Close</button></div>`);
}

/* ---------- cards ---------- */
function card(r) {
  const saved = !!crate[r.k];
  const isNew = r.first > (visits.previous || '') && visits.previous;
  const tr = r.tracks || [];
  const shown = tr.slice(0, 3);
  const offers = r.offers.map(o => `<a class="offer${o.soldout ? ' out' : ''}" href="${esc(safe(o.url))}" target="_blank" rel="noopener">${dot(o.shop)}${esc(shopName(o.shop))}${o.price ? ` <span class="p">${esc(o.price)}</span>` : ''}${o.pre ? ' <span class="p">pre</span>' : ''}</a>`).join('');
  const tags = [
    isFavRec(r) ? '<span class="tag fav">★ Favourite</span>' : '',
    isNew ? '<span class="tag new">New</span>' : '',
    hasDigital(r) ? '<span class="tag dig">Digital</span>' : '',
    ...r.g.filter(g => g !== 'other').map(g => `<span class="tag">${esc(genreName(g))}</span>`),
  ].join(' ');
  const meta = [r.label, r.cat].filter(Boolean).map(esc).join(' · ');
  const listen = [];
  (r.embeds || []).forEach((e, i) => {
    if (e.t === 'yt' && e.ids?.length) listen.push(`<button class="btn" data-act="embed" data-e="${i}">${ICON.play} Watch (${e.ids.length})</button>`);
    if (e.t === 'bc') listen.push(`<button class="btn" data-act="embed" data-e="${i}">${ICON.play} Bandcamp player</button>`);
  });
  if (r.digital && (r.digital.album || r.digital.track) && !(r.embeds || []).some(e => e.t === 'bc')) listen.push(`<button class="btn" data-act="embed" data-e="dig">${ICON.play} Bandcamp player</button>`);
  const playable = tr.length > 0;
  return `<li class="rel${heard[r.k] ? ' heard' : ''}${now && now.k === r.k ? ' playing' : ''}" data-k="${esc(r.k)}">
    <button class="cover-btn${playable ? '' : ' none'}" data-act="play" data-t="0" aria-label="Play ${esc(r.artist)} – ${esc(r.title)}">${safe(r.cover) ? `<img class="cover" loading="lazy" src="${esc(r.cover)}" alt="" onerror="this.remove()">` : ''}</button>
    <h3 class="who">${esc(r.artist || 'Unknown')}<br><span class="t">${esc(r.title)}</span></h3>
    ${r.en ? `<p class="en">${esc([r.en.artist || (JA.test(r.artist) ? '' : r.artist), r.en.title || (JA.test(r.title) ? '' : r.title)].filter(Boolean).join(' – '))}${r.en.label ? ` · ${esc(r.en.label)}` : ''}</p>` : ''}
    <p class="meta">${meta}${meta && tags ? ' ' : ''}${tags}</p>
    <div class="offers">${offers}${r.digital?.u ? `<a class="offer" href="${esc(safe(r.digital.u))}" target="_blank" rel="noopener">${dot('bandcamp')}Bandcamp <span class="p">digital</span></a>` : ''}</div>
    ${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}
    ${r.blurb ? `<p class="blurb" data-act="more">${esc(r.blurb)}</p>` : ''}
    ${playable ? `<ul class="tracks">${shown.map((t, i) => trackRow(r, t, i)).join('')}${tr.length > 3 ? `<li><button class="more-trk" data-act="alltracks">${tr.length - 3} more track${tr.length - 3 > 1 ? 's' : ''}</button></li>` : ''}</ul>` : ''}
    ${listen.length ? `<div class="listen">${listen.join('')}</div>` : ''}
    <div class="embed-wrap" hidden></div>
    <div class="actions">
      <button class="btn save${saved ? ' on' : ''}" data-act="save" aria-pressed="${saved}">${ICON.heart}${saved ? 'In crate' : 'Save'}</button>
      <button class="btn ghost" data-act="skip" aria-label="Not for me">${ICON.x}Skip</button>
      <button class="btn ghost only" data-act="hide" aria-label="Hide this artist or label" title="Hide this artist or label">${ICON.more}</button>
      <span class="spacer"></span>
      ${hasJa(r) ? `<button class="btn ghost" data-act="translate">Translate</button>` : ''}
      ${hasDigital(r) ? '' : `<button class="btn ghost" data-act="finddig">Find digital</button>`}
    </div>
    ${hasJa(r) ? '<div class="trbox" hidden></div>' : ''}
  </li>`;
}
function trackRow(r, t, i) {
  const on = now && now.k === r.k && now.ti === i, saved = !!crate[trackKey(r.k, i)];
  return `<li class="trow"><button class="trk${on ? ' on' : ''}" data-act="play" data-t="${i}"><span class="ic">${ICON.play}</span><span class="nm">${esc(t.n || 'Track ' + (i + 1))}</span>${on && !audio.paused ? '<span class="eq"><i></i><i></i><i></i></span>' : ''}</button><button class="trk-save${saved ? ' on' : ''}" data-act="savetrack" data-t="${i}" aria-pressed="${saved}" aria-label="${saved ? 'Remove this track from your crate' : 'Save just this track to your crate'}" title="Save just this track">${ICON.heart}</button></li>`;
}

$('#feed').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const li = b.closest('.rel'); const r = byKey.get(li.dataset.k); if (!r) return;
  const act = b.dataset.act;
  if (act === 'play') {
    if (!r.tracks?.length) { const first = li.querySelector('[data-act="embed"]'); if (first) first.click(); return; }
    const ti = +b.dataset.t;
    if (now && now.k === r.k && now.ti === ti) { audio.paused ? audio.play() : audio.pause(); return; }
    play(r, ti);
  } else if (act === 'save') { toggleSave(r); }
  else if (act === 'savetrack') { toggleTrack(r, +b.dataset.t); }
  else if (act === 'skip') {
    skipped[r.k] = Date.now(); store.set('skipped', skipped); li.remove();
    list = list.filter(x => x.k !== r.k); rendered = Math.max(0, rendered - 1);
    toast('Skipped', { label: 'Undo', fn: () => { delete skipped[r.k]; store.set('skipped', skipped); apply(); } });
  } else if (act === 'more') b.classList.toggle('open');
  else if (act === 'alltracks') {
    li.querySelector('.tracks').innerHTML = r.tracks.map((t, i) => trackRow(r, t, i)).join('');
  } else if (act === 'embed') showEmbed(li, r, b.dataset.e);
  else if (act === 'finddig') digitalSheet(r);
  else if (act === 'translate') showTranslation(li, r, b);
  else if (act === 'hide') hideSheet(r);
});

function hideSheet(r) {
  const opts = [];
  const seen = new Set();
  const add = (t, n) => { const k = t + ':' + nkey(n); if (!nkey(n) || seen.has(k)) return; seen.add(k); opts.push({ t, n }); };
  artistParts(r.artist).forEach(n => add('a', n));
  if (r.label) add('l', r.label);
  if (r.bc && !r.bc.isLabel && nkey(r.bc.from) !== nkey(r.artist)) add('a', r.bc.from);
  const fav = o => favKeys.has(o.t + ':' + nkey(o.n));
  sheet(opts.length ? `<h2>Favourite</h2>
    <div class="hide-opts">${opts.map((o, i) => `<button type="button" class="btn${fav(o) ? ' on' : ''}" data-f="${i}">${fav(o) ? '★ Remove' : '☆ Add'} ${o.t === 'a' ? 'artist' : 'label'} <b>${esc(o.n)}</b>${fav(o) ? ' from favourites' : ' to favourites'}</button>`).join('')}</div>
    <p class="muted">Their records get a ★, and ★ Favourites in the filters shows only them. They also appear under Favourites in Dig, ready to dig on Discogs.</p>
    <h2 class="sheet-h2">Never show me…</h2>
    <div class="hide-opts">${opts.map((o, i) => `<button type="button" class="btn" data-h="${i}">${o.t === 'a' ? 'Anything by' : 'Anything on'} <b>${esc(o.n)}</b>${hiddenKeys.has(o.t + ':' + nkey(o.n)) ? ' <span class="muted">(already hidden)</span>' : ''}</button>`).join('')}</div>
    <p class="muted">This covers the feed, the Bandcamp tab and search, including anything new that turns up later. Tap Hidden in the filters to bring them back.</p>
    <div class="row"><button class="btn ghost" value="close">Cancel</button></div>`
    : `<h2>Artists and labels</h2><p>There’s no artist or label name on this one to favourite or hide. Use Skip instead.</p><div class="row"><button class="btn ghost" value="close">Cancel</button></div>`);
  $('#sheetBody').querySelectorAll('[data-h]').forEach(b => b.onclick = () => { $('#sheet').close(); hideName(opts[+b.dataset.h]); });
  $('#sheetBody').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { $('#sheet').close(); toggleFavName(opts[+b.dataset.f]); });
}
function toggleFavName(o) {
  const k = o.t + ':' + nkey(o.n), was = favKeys.has(k);
  if (was) favs = favs.filter(h => h.t + ':' + nkey(h.n) !== k);
  else favs.push({ t: o.t, n: o.n, s: Date.now() });
  store.set('favs', favs); rebuildHidden(); paintFavTags(); drawChips();
  if (prefs.favs && was) apply();
  toast(was ? `Removed ${o.n} from favourites` : `★ ${o.n} added to favourites`, { label: 'Undo', fn: () => toggleFavName(o) });
}
function paintFavTags() {
  document.querySelectorAll('#feed .rel').forEach(li => {
    const r = byKey.get(li.dataset.k), meta = li.querySelector('.meta');
    if (!r || !meta) return;
    const tag = meta.querySelector('.tag.fav'), on = isFavRec(r);
    if (on && !tag) meta.insertAdjacentHTML(meta.textContent.trim() ? 'beforeend' : 'afterbegin', ' <span class="tag fav">★ Favourite</span>');
    else if (!on && tag) tag.remove();
  });
}
function hideName(o) {
  const k = o.t + ':' + nkey(o.n);
  if (!hiddenKeys.has(k)) { hidden.push({ t: o.t, n: o.n, s: Date.now() }); store.set('hidden', hidden); rebuildHidden(); }
  // take matching cards out where they are, so the page doesn't jump
  const gone = new Set(list.filter(isHidden).map(x => x.k));
  list = list.filter(x => !gone.has(x.k));
  document.querySelectorAll('#feed .rel').forEach(li => { if (gone.has(li.dataset.k)) li.remove(); });
  rendered = document.querySelectorAll('#feed .rel').length;
  if (rendered < PAGE && rendered < list.length) renderMore();
  drawChips();
  toast(`Hidden ${o.n}${gone.size > 1 ? ` (${gone.size} records)` : ''}`, { label: 'Undo', fn: () => unhide(k) });
}
function unhide(key) {
  hidden = hidden.filter(h => h.t + ':' + nkey(h.n) !== key); store.set('hidden', hidden); rebuildHidden(); drawChips(); apply();
}
function hiddenSheet() {
  const row = h => `<li><span><span class="muted">${h.t === 'a' ? 'Artist' : 'Label'}</span> ${esc(h.n)}</span><button type="button" class="btn ghost" data-unhide="${esc(h.t + ':' + nkey(h.n))}">Show again</button></li>`;
  const sorted = [...hidden].sort((a, b) => a.n.localeCompare(b.n));
  sheet(`<h2>Hidden</h2>
    ${sorted.length ? `<p class="muted">Nothing by these artists or on these labels shows up, now or in future.</p><ul class="hidden-list">${sorted.map(row).join('')}</ul>` : '<p>Nothing hidden.</p>'}
    <div class="row"><button class="btn" value="close">Close</button></div>`);
  $('#sheetBody').querySelectorAll('[data-unhide]').forEach(b => b.onclick = () => {
    unhide(b.dataset.unhide); b.closest('li').remove();
    if (!hidden.length) $('#sheet').close();
  });
}

function showEmbed(li, r, which) {
  const wrap = li.querySelector('.embed-wrap');
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  let html = '';
  const bcFrame = (album, track) => {
    const path = album ? `album=${album}/` + (track ? `track=${track}/` : '') : `track=${track}/`;
    const col = dark ? 'bgcol=1a1a19/linkcol=8a9aff' : 'bgcol=ffffff/linkcol=2440ff';
    return `<iframe referrerpolicy="strict-origin-when-cross-origin" style="height:${album ? 240 : 120}px" src="https://bandcamp.com/EmbeddedPlayer/${path}size=large/${col}/artwork=none/tracklist=${album ? 'true' : 'false'}/transparent=true/" title="Bandcamp player" loading="lazy"></iframe>`;
  };
  if (which === 'dig') html = bcFrame(r.digital.album, r.digital.track);
  else {
    const e = (r.embeds || [])[+which];
    if (e?.t === 'yt') html = e.ids.map(id => `<iframe referrerpolicy="strict-origin-when-cross-origin" style="aspect-ratio:16/9;height:auto" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&playsinline=1" title="YouTube" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`).join('<div style="height:6px"></div>');
    if (e?.t === 'bc') html = bcFrame(e.album, e.track);
  }
  if (audio && !audio.paused) audio.pause();
  wrap.innerHTML = html; wrap.hidden = false;
  heard[r.k] = Date.now(); store.set('heard', heard);
}

/* ---------- crate ---------- */
function toggleSave(r) {
  if (crate[r.k]) { delete crate[r.k]; toast('Removed from crate'); }
  else { crate[r.k] = { s: Date.now(), r: snap(r) }; toast('Saved to crate'); }
  store.set('crate', crate);
  paintSaved(r.k);
  syncPlayerSave(); drawCrate();
}
function toggleTrack(r, i) {
  const k = trackKey(r.k, i), t = (r.tracks || [])[i] || {};
  if (crate[k]) { delete crate[k]; toast('Track removed from crate'); }
  else { crate[k] = { s: Date.now(), r: snap(r), t: { i, n: t.n || `Track ${i + 1}` } }; toast('Track saved to crate'); }
  store.set('crate', crate);
  paintSaved(r.k); drawCrate();
}
function paintSavedIn(li) {
  const k = li.dataset.k;
  li.querySelectorAll('[data-act="save"]').forEach(b => { const on = !!crate[k]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.innerHTML = ICON.heart + (on ? 'In crate' : 'Save'); });
  li.querySelectorAll('[data-act="savetrack"]').forEach(b => {
    const on = !!crate[trackKey(k, +b.dataset.t)];
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', on ? 'Remove this track from your crate' : 'Save just this track to your crate');
  });
}
const paintSaved = k => document.querySelectorAll(`.rel[data-k="${CSS.escape(k)}"]`).forEach(paintSavedIn);
function groupOf(entry) {
  const r = entry.r;
  if (entry.shop) return entry.shop;
  if (entry.t) return 'digital'; // a single track is bought as a download
  const avail = r.offers.find(o => !o.soldout) || r.offers[0];
  if (avail) return avail.shop;
  return r.digital ? 'digital' : 'other';
}
function drawCrate() {
  const entries = Object.entries(crate).sort((a, b) => b[1].s - a[1].s);
  const open = entries.filter(([, e]) => !e.b), bought = entries.filter(([, e]) => e.b);
  const trks = open.filter(([, e]) => e.t).length, recs = open.length - trks;
  $('#crateCount').textContent = open.length; $('#crateCount').dataset.n = open.length;
  $('#crateSummary').textContent = open.length ? [recs ? `${recs} record${recs > 1 ? 's' : ''}` : '', trks ? `${trks} track${trks > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ') + ' to buy' : 'Your crate is empty. Tap Save on anything you like, or the heart by a single track.';
  const groups = new Map();
  open.forEach(([k, e]) => { const g = groupOf(e); if (!groups.has(g)) groups.set(g, []); groups.get(g).push([k, e]); });
  const order = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length);
  let html = order.map(g => {
    const items = groups.get(g);
    const total = sumPrices(items.filter(([, e]) => !e.t).map(([, e]) => (e.r.offers.find(o => o.shop === g) || {}).price));
    return `<section class="shop-group"><h2>${dot(g)}${esc(shopName(g))} <small>${items.length} · ${esc(total)}</small></h2>${items.map(([k, e]) => citem(k, e)).join('')}</section>`;
  }).join('');
  if (bought.length) html += `<details class="bought-list"><summary>Bought (${bought.length})</summary>${bought.map(([k, e]) => citem(k, e)).join('')}<button class="btn ghost" data-cact="clearbought">Clear bought</button></details>`;
  $('#crate').innerHTML = html;
}
function sumPrices(prices) {
  const sums = {};
  prices.filter(Boolean).forEach(p => { const m = /^(\D*?)\s?([\d.,]+)/.exec(p); if (m) sums[m[1] || ''] = (sums[m[1] || ''] || 0) + parseFloat(m[2].replace(',', '.')); });
  return Object.entries(sums).map(([c, v]) => `${c}${v.toFixed(2)}`).join(' + ') || 'no prices';
}
function citem(k, e) {
  const r = e.r, g = groupOf(e), tn = e.t ? e.t.n : '';
  const offers = r.offers.map(o => `<a class="offer${o.shop === g ? ' pick' : ''}${o.soldout ? ' out' : ''}" href="${esc(safe(o.url))}" target="_blank" rel="noopener">${dot(o.shop)}${esc(shopName(o.shop))}${o.price ? ` <span class="p">${esc(o.price)}</span>` : ''}${o.soldout ? ' <span class="p">sold out</span>' : ''}</a>`).join('');
  const choices = [...new Set([...r.offers.map(o => o.shop), ...(r.digital ? ['digital'] : [])])];
  const dig = r.digital?.u ? `<a class="offer" href="${esc(safe(r.digital.u))}" target="_blank" rel="noopener">${dot('bandcamp')}Bandcamp <span class="p">digital</span></a>` : '';
  return `<article class="citem${e.b ? ' bought' : ''}${e.t ? ' one' : ''}" data-k="${esc(k)}">
    <span class="cv">${safe(r.cover) ? `<img class="cover" src="${esc(r.cover)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
    <h3 class="who">${esc(r.artist)}<br><span class="t">${e.t ? `♪ ${esc(tn)}` : esc(r.title)}</span></h3>
    <p class="meta">${e.t ? `Track from ${esc(r.title)}${r.label ? ' · ' : ''}` : ''}${[r.label, r.cat].filter(Boolean).map(esc).join(' · ')}</p>
    ${e.n ? `<p class="cnote" data-cact="note" title="Edit note">${esc(e.n)}</p>` : ''}
    <div class="row"><span class="lbl">${e.t ? 'Record' : 'Buy'}</span>${offers}${dig}</div>
    <div class="row digital"><span class="lbl">Digital</span>${searchLinks(e.t ? { artist: r.artist, title: tn } : r).map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join(' · ')}</div>
    <div class="row acts">
      ${choices.length > 1 ? `<select class="move" data-cact="move" aria-label="Buy from">${choices.map(c => `<option value="${esc(c)}"${c === g ? ' selected' : ''}>Buy from ${esc(shopName(c))}</option>`).join('')}</select>` : ''}
      <span class="spacer"></span>
      <button class="btn ghost only" data-cact="note" aria-label="${e.n ? 'Edit note' : 'Add a note'}" title="${e.n ? 'Edit note' : 'Add a note'}">${PENCIL}</button>
      ${r.tracks?.length ? `<button class="btn ghost" data-cact="play" aria-label="Play">${ICON.play}</button>` : ''}
      <button class="btn${e.b ? '' : ' primary'}" data-cact="bought">${e.b ? 'Not bought' : 'Bought'}</button>
      <button class="btn ghost" data-cact="remove" aria-label="Remove">${ICON.x}</button>
    </div>
  </article>`;
}
$('#crate').addEventListener('click', e => {
  const b = e.target.closest('[data-cact]'); if (!b || b.tagName === 'SELECT') return;
  if (b.dataset.cact === 'clearbought') { for (const k in crate) if (crate[k].b) delete crate[k]; store.set('crate', crate); drawCrate(); return; }
  const k = b.closest('.citem')?.dataset.k; const entry = crate[k]; if (!entry) return;
  const act = b.dataset.cact;
  if (act === 'bought') { entry.b = entry.b ? 0 : Date.now(); }
  else if (act === 'remove') { delete crate[k]; toast('Removed', { label: 'Undo', fn: () => { crate[k] = entry; store.set('crate', crate); drawCrate(); paintSaved(baseKey(k)); } }); }
  else if (act === 'play') { const rec = byKey.get(baseKey(k)) || entry.r, ti = entry.t ? entry.t.i : 0; if (rec.tracks?.[ti]) play(rec, ti); else play(rec, 0); return; }
  else if (act === 'note') { noteSheet(k); return; }
  store.set('crate', crate); drawCrate();
  paintSaved(baseKey(k)); syncPlayerSave();
});
function noteSheet(k) {
  const e = crate[k]; if (!e) return;
  sheet(`<h2>Note</h2><p class="muted">${esc(e.r.artist)} – ${esc(e.t ? e.t.n : e.r.title)}</p>
    <textarea id="noteIn" class="notein" maxlength="600" placeholder="Which track, where to play it, what to check…">${esc(e.n || '')}</textarea>
    <div class="row"><button class="btn primary" type="button" id="noteSave">Save note</button>${e.n ? '<button class="btn ghost" type="button" id="noteDel">Delete note</button>' : ''}<button class="btn ghost" value="close">Cancel</button></div>`);
  const done = v => {
    if (!crate[k]) return;
    if (v) crate[k].n = v; else delete crate[k].n;
    crate[k].nt = Date.now();
    store.set('crate', crate); drawCrate(); $('#sheet').close();
  };
  $('#noteSave').onclick = () => done($('#noteIn').value.trim().slice(0, 600));
  if ($('#noteDel')) $('#noteDel').onclick = () => done('');
  setTimeout(() => { const t = $('#noteIn'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 60);
}
$('#crate').addEventListener('change', e => {
  const s = e.target.closest('select[data-cact="move"]'); if (!s) return;
  const k = s.closest('.citem').dataset.k; crate[k].shop = s.value; store.set('crate', crate); drawCrate();
});

function listText() {
  const open = Object.values(crate).filter(e => !e.b);
  const groups = {};
  open.forEach(e => { (groups[groupOf(e)] ||= []).push(e); });
  return Object.entries(groups).map(([g, es]) => `${shopName(g).toUpperCase()}\n` + es.map(e => {
    const r = e.r, o = e.t ? null : r.offers.find(x => x.shop === g);
    const url = o?.url || r.digital?.u || '';
    const what = e.t ? `${e.t.n} (track from ${r.title})` : r.title;
    return `- ${r.artist} – ${what}${r.cat ? ` [${r.cat}]` : ''}${o?.price ? ` ${o.price}` : ''}${e.n ? `\n  note: ${e.n.replace(/\s*\n\s*/g, ' / ')}` : ''}${url ? `\n  ${url}` : ''}${r.digital?.u && g !== 'digital' ? `\n  digital: ${r.digital.u}` : ''}`;
  }).join('\n')).join('\n\n');
}
$('#copyList').onclick = async () => {
  const t = listText();
  if (!t) { toast('Crate is empty'); return; }
  try { await navigator.clipboard.writeText(t); toast('List copied'); }
  catch { sheet(`<h2>Your list</h2><textarea readonly>${esc(t)}</textarea><div class="row"><button class="btn" value="close">Close</button></div>`); }
};
$('#backup').onclick = syncSheet;

async function showTranslation(li, r, btn) {
  const box = li.querySelector('.trbox');
  if (!box) return;
  if (!box.hidden) { box.hidden = true; btn.textContent = 'Translate'; return; }
  box.hidden = false; btn.textContent = 'Hide translation';
  const all = [r.artist, r.title, r.label, r.blurb].filter(Boolean).join('\n');
  box.innerHTML = '<p class="muted">Translating…</p>';
  const line = (label, orig, ready) => orig && JA.test(orig) ? { label, orig, ready } : null;
  const rows = [line('Artist', r.artist, r.en && r.en.artist), line('Title', r.title, r.en && r.en.title),
    line('Label', r.label, r.en && r.en.label), line('About', r.blurb, null)].filter(Boolean);
  const out = [];
  try {
    for (const row of rows) out.push(`<p><b>${row.label}:</b> ${esc(row.ready || await translateText(row.orig))}</p>`);
    box.innerHTML = out.join('') + `<p class="muted">Machine translation · <a href="${esc(googleTranslate(all))}" target="_blank" rel="noopener">Google Translate</a></p>`;
  } catch (e) {
    const why = e && e.message === 'quota' ? "The free translation service has hit today's limit." : "Couldn't reach the translation service.";
    box.innerHTML = out.join('') + `<p class="muted">${why} <a href="${esc(googleTranslate(all))}" target="_blank" rel="noopener">Open in Google Translate</a></p>`;
  }
}

function digitalSheet(r) {
  sheet(`<h2>Find a digital copy</h2><p>${esc(r.artist)} – ${esc(r.title)}</p><ul>${searchLinks(r).map(([n, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a></li>`).join('')}</ul><div class="row"><button class="btn" value="close">Close</button></div>`);
}
function sheet(html) { $('#sheetBody').innerHTML = html; const d = $('#sheet'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }

/* ---------- player ---------- */
const audio = $('#audio');
function play(r, ti) {
  const t = r.tracks?.[ti]; if (!t || !safe(t.u)) return;
  now = { k: r.k, ti, r };
  audio.src = t.u;
  dragging = false; paintSeek(0);
  audio.play().catch(() => toast('Tap play to start'));
  heard[r.k] = Date.now(); store.set('heard', heard);
  $('#player').hidden = false;
  $('#plCover').style.backgroundImage = safe(r.cover) ? `url("${r.cover.replace(/"/g, '%22')}")` : '';
  $('#plTrack').textContent = t.n || `Track ${ti + 1}`;
  $('#plRel').textContent = `${r.artist} – ${r.title} · ${shopName(r.offers?.[0]?.shop || '')}`;
  syncPlayerSave(); paintPlaying();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.n || r.title, artist: r.artist, album: r.title, artwork: safe(r.cover) ? [{ src: r.cover, sizes: '300x300' }] : [] });
  }
}
function paintPlaying() {
  document.querySelectorAll('.rel.playing').forEach(el => el.classList.remove('playing'));
  if (!now) return;
  const li = document.querySelector(`.rel[data-k="${CSS.escape(now.k)}"]`);
  if (!li) return;
  li.classList.add('playing'); li.classList.add('heard');
  li.querySelectorAll('.trk').forEach(b => {
    const on = +b.dataset.t === now.ti;
    b.classList.toggle('on', on);
    b.querySelector('.eq')?.remove();
    if (on && !audio.paused) b.insertAdjacentHTML('beforeend', '<span class="eq"><i></i><i></i><i></i></span>');
  });
}
function nextTrack() {
  if (!now) return;
  const r = now.r;
  if (now.ti + 1 < (r.tracks || []).length) play(r, now.ti + 1); else nextRecord();
}
function prevTrack() { if (now && now.ti > 0) play(now.r, now.ti - 1); else if (now) audio.currentTime = 0; }
function nextRecord() {
  if (!now) return;
  const idx = list.findIndex(x => x.k === now.k);
  for (let i = idx + 1; i < list.length; i++) {
    if (list[i].tracks?.length) {
      while (rendered <= i && rendered < list.length) renderMore();
      play(list[i], 0);
      const li = document.querySelector(`.rel[data-k="${CSS.escape(list[i].k)}"]`);
      if (li && document.visibilityState === 'visible' && !$('#feedView').hidden) li.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
  }
  toast('That’s the end of the list');
}
function syncPlayerSave() { const on = !!(now && crate[now.k]); $('#plSave').classList.toggle('on', on); $('#plSave').setAttribute('aria-pressed', on); }
audio.addEventListener('ended', nextTrack);
audio.addEventListener('play', () => { $('#plIcon').setAttribute('d', ICON.pause); $('#plToggle').setAttribute('aria-label', 'Pause'); paintPlaying(); });
audio.addEventListener('pause', () => { $('#plIcon').setAttribute('d', ICON.resume); $('#plToggle').setAttribute('aria-label', 'Play'); paintPlaying(); });
/* seek bar: drag or tap anywhere on it; you hear where you are while dragging */
const seekEl = $('#seek'), seekRow = $('.seek-row');
let dragging = false, lastScrub = 0;
const fmtTime = s => { if (!isFinite(s) || s < 0) return '–:––'; s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const canSeek = () => !!now && isFinite(audio.duration) && audio.duration > 0;
function paintSeek(sec) {
  const d = canSeek() ? audio.duration : 0, f = d ? Math.max(0, Math.min(1, sec / d)) : 0;
  $('#prog').style.width = $('#seekKnob').style.left = (f * 100) + '%';
  $('#tNow').textContent = fmtTime(d ? sec : 0).replace('–:––', '0:00');
  $('#tEnd').textContent = d ? fmtTime(d) : '–:––';
  seekEl.classList.toggle('off', !d);
  seekEl.setAttribute('aria-valuemax', Math.round(d)); seekEl.setAttribute('aria-valuenow', Math.round(d ? sec : 0));
  seekEl.setAttribute('aria-valuetext', `${fmtTime(d ? sec : 0)} of ${fmtTime(d)}`);
}
function syncPosition() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !canSeek()) return;
  try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate || 1 }); } catch (e) {}
}
function seekTo(sec, exact) {
  if (!canSeek()) return;
  sec = Math.max(0, Math.min(audio.duration - 0.25, sec));
  if (!exact && audio.fastSeek) audio.fastSeek(sec); else audio.currentTime = sec;
}
const posFromEvent = e => { const r = seekEl.querySelector('.seek-track').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * audio.duration; };
function scrub(e, final) {
  const sec = posFromEvent(e);
  paintSeek(sec);
  const t = Date.now();
  if (final || t - lastScrub > 220) { lastScrub = t; seekTo(sec, final); }
}
function endDrag(e, apply) {
  if (!dragging) return;
  dragging = false; seekEl.classList.remove('drag'); seekRow.classList.remove('drag');
  if (apply) scrub(e, true); else paintSeek(audio.currentTime);
  syncPosition();
}
seekEl.addEventListener('pointerdown', e => {
  if (!canSeek() || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  dragging = true; seekEl.classList.add('drag'); seekRow.classList.add('drag');
  try { seekEl.setPointerCapture(e.pointerId); } catch (err) {}
  scrub(e, false);
});
seekEl.addEventListener('pointermove', e => { if (dragging) scrub(e, false); });
seekEl.addEventListener('pointerup', e => endDrag(e, true));
seekEl.addEventListener('pointercancel', e => endDrag(e, false));
seekEl.addEventListener('lostpointercapture', e => endDrag(e, false));
seekEl.addEventListener('keydown', e => {
  if (!canSeek()) return;
  const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -15, PageUp: 15 }[e.key];
  if (step) { seekTo(audio.currentTime + step, true); e.preventDefault(); }
  else if (e.key === 'Home') { seekTo(0, true); e.preventDefault(); }
  else if (e.key === 'End') { seekTo(audio.duration - 1, true); e.preventDefault(); }
});
audio.addEventListener('timeupdate', () => { if (!dragging) paintSeek(audio.currentTime); });
['loadedmetadata', 'durationchange'].forEach(ev => audio.addEventListener(ev, () => { if (!dragging) paintSeek(audio.currentTime); syncPosition(); }));
['seeked', 'play', 'pause', 'ratechange'].forEach(ev => audio.addEventListener(ev, syncPosition));
audio.addEventListener('error', () => {
  if (!now) return;
  const t = now.r.tracks?.[now.ti];
  if (t?.bc) { toast('Bandcamp clip has expired — use the Bandcamp player'); const li = document.querySelector(`.rel[data-k="${CSS.escape(now.k)}"]`); const b = li?.querySelector('[data-act="embed"]'); if (b) b.click(); return; }
  toast('Clip unavailable, skipping'); setTimeout(nextTrack, 600);
});
$('#plToggle').onclick = () => { if (!now) return; audio.paused ? audio.play() : audio.pause(); };
$('#plNext').onclick = nextTrack;
$('#plSkip').onclick = nextRecord;
$('#plSave').onclick = () => { if (now) toggleSave(byKey.get(now.k) || now.r); };
$('.pl-text').onclick = () => { if (!now) return; showView('feed'); const li = document.querySelector(`.rel[data-k="${CSS.escape(now.k)}"]`); li?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => audio.play());
  ms.setActionHandler('pause', () => audio.pause());
  ms.setActionHandler('nexttrack', nextTrack);
  ms.setActionHandler('previoustrack', prevTrack);
  try { ms.setActionHandler('seekto', d => { if (d.fastSeek && audio.fastSeek) audio.fastSeek(d.seekTime); else audio.currentTime = d.seekTime; if (!dragging) paintSeek(d.seekTime); syncPosition(); }); } catch (e) {}
}

/* ---------- views ---------- */
function showView(v) {
  document.querySelectorAll('.tab[data-view]').forEach(t => { const on = t.dataset.view === v; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
  const listView = v === 'feed' || v === 'bandcamp';
  $('#feedView').hidden = !listView; $('#crateView').hidden = v !== 'crate'; $('#filters').hidden = !listView;
  if (listView && mode !== v) { mode = v; drawChips(); drawStatus(); apply(); }
  if (v === 'crate') drawCrate();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.tab[data-view]').forEach(t => t.onclick = () => showView(t.dataset.view));
// arriving from Dig's tabs (./#crate and so on)
{ const h = location.hash.slice(1); if (h === 'crate' || h === 'bandcamp') showView(h); }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') e.target.close(); });

load();
}
