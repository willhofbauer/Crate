/* Dig: go through every Discogs release for a style and year (or a label, artist or list),
   one record at a time. Keep, bin or save for later; whatever you decide never comes back in
   any other dig. Talks to Discogs with your own token, plays the videos people attached on
   Discogs, and syncs with the same code as the rest of Crate. */
{
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safe = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmtN = n => Number(n || 0).toLocaleString('en-GB');
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const API = 'https://api.discogs.com', PER = 100, CAP = 10000;
const PLAY = 'M8 5l11 7-11 7z', PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';

const GENRES = ['Electronic', 'Hip Hop', 'Funk / Soul', 'Jazz', 'Reggae', 'Latin', 'Rock', 'Pop', 'Folk, World, & Country', 'Blues', 'Classical', 'Stage & Screen', 'Non-Music'];
const STYLES = ['Acid', 'Acid House', 'Acid Jazz', 'Afrobeat', 'Ambient', 'Amapiano', 'Baltimore Club', 'Bass Music', 'Bassline', 'Beatdown', 'Berlin-School', 'Big Beat', 'Bleep', 'Boogie', 'Boom Bap', 'Breakbeat', 'Breakcore', 'Breaks', 'Broken Beat', 'Chiptune', 'Dancehall', 'Dark Ambient', 'Darkwave', 'Deep House', 'Deep Techno', 'Disco', 'Downtempo', 'Drone', 'Drum n Bass', 'Dub', 'Dub Techno', 'Dubstep', 'EBM', 'Electro', 'Electro House', 'Electroclash', 'Euro House', 'Euro-Disco', 'Eurodance', 'Experimental', 'Footwork', 'Freestyle', 'Funk', 'Fusion', 'Future Jazz', 'Gabber', 'Garage House', 'Ghetto', 'Ghetto House', 'Ghettotech', 'Glitch', 'Goa Trance', 'Gqom', 'Grime', 'Halftime', 'Happy Hardcore', 'Hard House', 'Hard Techno', 'Hard Trance', 'Hardcore', 'Hi NRG', 'Hip-House', 'House', 'IDM', 'Illbient', 'Industrial', 'Instrumental', 'Italo House', 'Italo-Disco', 'Jazz-Funk', 'Jazzdance', 'Juke', 'Jungle', 'Latin', 'Leftfield', 'Lovers Rock', 'Minimal', 'Minimal Techno', 'Modern Classical', 'Musique Concrète', 'New Age', 'New Beat', 'New Jack Swing', 'New Wave', 'Noise', 'Nu-Disco', 'Progressive Breaks', 'Progressive House', 'Progressive Trance', 'Psy-Trance', 'Ragga', 'Reggae', 'Rhythmic Noise', 'Rocksteady', 'Roots Reggae', 'Schranz', 'Ska', 'Soul', 'Soul-Jazz', 'Sound Collage', 'Speed Garage', 'Speedcore', 'Swingbeat', 'Synth-pop', 'Synthwave', 'Tech House', 'Tech Trance', 'Techno', 'Trance', 'Tribal', 'Tribal House', 'Trip Hop', 'UK Funky', 'UK Garage', 'Vaporwave'];
const PRESETS = ['UK Garage', 'Speed Garage', 'Garage House', 'Deep House', 'House', 'Acid House', 'Tech House', 'Techno', 'Dub Techno', 'Minimal', 'Electro', 'Bleep', 'Breakbeat', 'Hardcore', 'Jungle', 'Drum n Bass', 'Broken Beat', 'Bassline', 'Dub', 'Dancehall', 'Disco', 'Boogie', 'Leftfield', 'Ambient', 'Downtempo', 'Trip Hop', 'IDM'];
const FORMATS = ['Vinyl', 'CD', 'File', 'Cassette', 'CDr'];
const COUNTRIES = ['UK', 'US', 'Germany', 'Netherlands', 'Italy', 'Belgium', 'France', 'Spain', 'Japan', 'Canada', 'Sweden', 'Europe', 'Australia', 'Switzerland', 'Austria', 'Denmark', 'Finland', 'Norway', 'Portugal', 'Greece', 'Poland', 'Russia', 'Brazil', 'South Africa', 'Ireland', 'Jamaica', 'Czech Republic', 'Hungary', 'Mexico', 'Argentina', 'UK & Europe', 'Worldwide', 'Unknown'];
const SKIP_ROLES = /^(TrackAppearance|Appearance|UnofficialRelease)$/;
const GENERIC_LABEL = /^(not on label.*|white label|self[- ]?released|none|unknown|n\/a|-)$/i;

/* names: matched on a loose spelling, as in the rest of Crate */
const nkey = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const VARIOUS = /^(various( artists)?|va|v\/a|unknown( artist)?|various artists?)$/i;
const ARTIST_SPLIT = /\s*(?:,|&|\+|\/|\s(?:x|vs\.?|feat\.?|ft\.?|featuring|with|pres\.?|presents?|aka)\s)\s*/i;
function artistParts(a) {
  const whole = String(a || '').trim();
  if (!whole || VARIOUS.test(whole)) return [];
  const parts = whole.split(ARTIST_SPLIT).map(x => x.trim()).filter(x => nkey(x).length > 1 && !VARIOUS.test(x));
  return [...new Set([whole, ...parts])];
}
const clean = s => String(s ?? '').replace(/\s*\(\d+\)$/, '').replace(/\*$/, '').trim();

/* ---------- storage ----------
   Small things in localStorage; the big piles in IndexedDB (they can reach tens of thousands of records). */
const ls = {
  get(k, d) { try { const v = localStorage.getItem('dig.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dig.' + k, JSON.stringify(v)); } catch { /* full or blocked */ } },
};
const idb = (() => {
  let p = null;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('crate-dig', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode), q = fn(t.objectStore('kv'));
      t.oncomplete = () => res(q && q.result);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    async get(k) { try { return await tx('readonly', s => s.get(k)); } catch { return ls.get('kv.' + k, undefined); } },
    async set(k, v) { try { await tx('readwrite', s => s.put(v, k)); } catch { ls.set('kv.' + k, v); } },
  };
})();

/* Everything that syncs is a map of key -> { m: changedAt, v: value or null }.
   seen: 'm123' (a master) or 'r456' (a release) -> { x: 'k' keep | 'l' later | 'n' no clips | 'd' binned, r: record snapshot }
   fav:  'l12' label or 'a34' artist -> { t, id, n }
   digs: dig id -> the dig and how far you've got
   meta: 'lib' -> artists and labels from your rekordbox */
const NAMES = ['seen', 'fav', 'digs', 'meta'];
const D = { seen: {}, fav: {}, digs: {}, meta: {} };
const saveT = {};
function save(n) { clearTimeout(saveT[n]); saveT[n] = setTimeout(() => { saveT[n] = 0; idb.set(n, D[n]); }, 400); }
function flush() { NAMES.forEach(n => { if (saveT[n]) { clearTimeout(saveT[n]); saveT[n] = 0; idb.set(n, D[n]); } }); }
function put(n, k, v) { D[n][k] = { m: Date.now(), v: v ?? null }; save(n); markDirty(n, k); }
const val = (n, k) => (D[n][k] ? D[n][k].v : null);

let token = ls.get('token', '');
let prefs = Object.assign({ skip: true, master: true, start: '0', auto: true, libFirst: true, noComp: false, noMix: false, noRe: false, noMajor: false }, ls.get('prefs', {}));
/* Kinds of release you can leave out of every dig, from the toggles at the top of Dig.
   Discogs writes them into the format ("Vinyl, 12", Compilation"; "CD, Mixed"; label and artist
   pages shorten them: "Comp", "RE", "RP"). Left-out records are passed over, not binned. */
const KINDS = [
  { key: 'noComp', label: 'Compilations', words: ['compilation', 'comp'], various: true },
  { key: 'noMix', label: 'DJ mixes', words: ['mixed'] },
  { key: 'noRe', label: 'Reissues and represses', words: ['reissue', 're', 'repress', 'rp'] },
  { key: 'noMajor', label: 'Major labels', words: [] },
];
/* Major labels: the big three and their best-known imprints by name straight away, and any
   other label once Discogs shows it (or a parent label above it) has over 5,000 releases.
   What Dig learns about each label is kept on this device, so each is only looked up once. */
const MAJOR_LIMIT = 5000;
const MAJOR_NAMES = new Set(['universal', 'universal music', 'universal music group', 'umg', 'sony', 'sony music', 'sony music entertainment', 'sony bmg', 'bmg', 'warner', 'warner music', 'warner bros records', 'warner records', 'wea', 'east west', 'eastwest', 'emi', 'emi records', 'columbia', 'atlantic', 'island', 'island records', 'polydor', 'mercury', 'virgin', 'virgin records', 'parlophone', 'capitol', 'capitol records', 'rca', 'rca records', 'epic', 'def jam', 'def jam recordings', 'interscope', 'geffen', 'elektra', 'arista', 'reprise', 'sire', 'motown', 'decca', 'london records', 'ffrr', 'a m', 'a m records', 'mca', 'mca records', 'jive', 'positiva', 'ministry of sound', 'chrysalis', 'fontana', 'philips', 'vertigo', 'deutsche grammophon', 'relentless records', 'big beat', 'rhino', 'legacy'].map(nkey));
let labelInfo = ls.get('labels', {}); // id -> [releases, parentId, parentName]
let labelT = 0;
const saveLabels = () => { clearTimeout(labelT); labelT = setTimeout(() => ls.set('labels', labelInfo), 1000); };
async function isMajorLabel(id, name, ctl, depth = 0) {
  if (!id || GENERIC_LABEL.test(name || '')) return false;
  if (MAJOR_NAMES.has(nkey(name))) return true;
  let info = labelInfo[id];
  if (!info) {
    const g = (p, q) => dget(p, q || {}, ctl.lane, ctl.tag);
    const [lab, rel] = await Promise.all([g(`/labels/${id}`), g(`/labels/${id}/releases`, { per_page: 1 })]);
    const parent = lab && lab.parent_label;
    info = [(rel && rel.pagination && rel.pagination.items) || 0, parent ? parent.id : 0, parent ? clean(parent.name) : ''];
    labelInfo[id] = info; saveLabels();
  }
  if (info[0] > MAJOR_LIMIT) return true;
  return depth < 3 && info[1] ? isMajorLabel(info[1], info[2], ctl, depth + 1) : false;
}
async function majorOf(labels, ctl) {
  for (const l of labels || []) if (await isMajorLabel(l.id, l.n, ctl)) return l.n;
  return '';
}
function leftOut(formats, artist, labels) {
  const on = KINDS.filter(k => prefs[k.key]);
  if (!on.length) return '';
  const toks = new Set(String(formats || '').toLowerCase().split(/\s*[,+;]\s*/).map(t => t.replace(/^\d+×\s*/, '').trim()).filter(Boolean));
  for (const k of on) {
    if (k.key === 'noMajor') { if (String(labels || '').split(/\s*,\s*/).some(n => MAJOR_NAMES.has(nkey(n)))) return k.key; continue; }
    if (k.words.some(w => toks.has(w))) return k.key;
    if (k.various && VARIOUS.test(String(artist || '').trim())) return k.key;
  }
  return '';
}
const savePrefs = () => ls.set('prefs', prefs);

/* ---------- Discogs ----------
   Discogs allows 60 lookups a minute. Everything goes through one queue that stays under that,
   with the record you're waiting for ahead of the ones being fetched in advance. */
let route = 'direct';
const lanes = { now: [], bg: [] };
let pumping = false, pausedUntil = 0, waitNote = '', tagN = 0;
/* a steady pace of about 52 a minute, with a small burst allowance, so going fast never means a long stall */
const GAP = 1150, BURST = 5;
let bucket = BURST, bucketAt = Date.now();
function dget(path, params = {}, lane = 'bg', tag = '') {
  return new Promise((resolve, reject) => { lanes[lane === 'now' ? 'now' : 'bg'].push({ path, params, resolve, reject, tries: 0, tag }); pump(); });
}
function promote(tag) {
  if (!tag) return;
  for (let i = lanes.bg.length - 1; i >= 0; i--) if (lanes.bg[i].tag === tag) lanes.now.unshift(...lanes.bg.splice(i, 1));
}
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (lanes.now.length || lanes.bg.length) {
      const now = Date.now();
      bucket = Math.min(BURST, bucket + (now - bucketAt) / GAP); bucketAt = now;
      let wait = Math.max(0, pausedUntil - now);
      if (bucket < 1) wait = Math.max(wait, (1 - bucket) * GAP);
      if (wait > 0) { setWait(wait); await sleep(Math.min(wait, 1000)); continue; }
      setWait(0);
      bucket -= 1;
      exec(lanes.now.shift() || lanes.bg.shift());
    }
  } finally { pumping = false; setWait(0); }
}
function setWait(ms) {
  const t = ms > 1500 ? `Discogs allows 60 lookups a minute, next in ${Math.ceil(ms / 1000)}s` : '';
  if (t !== waitNote) { waitNote = t; drawRunMeta(); }
}
async function exec(job) {
  try { job.resolve(await raw(job.path, job.params)); }
  catch (e) {
    if ((e.status === 429 || e.status >= 500 || e.net) && job.tries < 4) {
      job.tries++;
      if (e.status === 429) pausedUntil = Date.now() + 15000 * job.tries; else await sleep(1500 * job.tries);
      lanes.now.unshift(job); pump(); return;
    }
    job.reject(e);
  }
}
async function raw(path, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null && v !== 0) qs.set(k, v);
  let res = null;
  if (route === 'direct') {
    const q = new URLSearchParams(qs);
    if (token) q.set('token', token);
    try { res = await fetch(`${API}${path}?${q}`, { cache: 'no-store' }); }
    catch { route = 'proxy'; } // the browser refused to talk to Discogs directly: go through Crate's server
  }
  if (route === 'proxy') {
    try { res = await fetch('api/discogs?p=' + encodeURIComponent(path + (String(qs) ? '?' + qs : '')), { headers: token ? { 'X-Discogs-Token': token } : {}, cache: 'no-store' }); }
    catch { const e = new Error('No connection'); e.net = true; throw e; }
  }
  if (res.ok) return res.json();
  if (res.status === 404) return null;
  const j = await res.json().catch(() => ({}));
  const e = new Error(res.status === 401 ? 'Discogs didn’t accept your token. Check it in Settings.' : (j.message || `Discogs answered ${res.status}`));
  e.status = res.status;
  throw e;
}

/* ---------- records ---------- */
const noImg = u => !u || /spacer\.gif/.test(u);
function splitTitle(s) { s = String(s || ''); const i = s.indexOf(' - '); return i > 0 ? [s.slice(0, i), s.slice(i + 3)] : ['', s]; }
function hitFromSearch(r) {
  const [a, t] = splitTitle(r.title);
  return {
    rid: r.id, mid: r.master_id || 0, a: clean(a), t, lb: [...new Set((r.label || []).map(clean))], cat: r.catno || '',
    y: r.year || '', c: r.country || '', f: (r.format || []).join(', '), th: noImg(r.cover_image) ? (noImg(r.thumb) ? '' : r.thumb) : r.cover_image,
    st: r.style || [], have: r.community ? r.community.have : null, want: r.community ? r.community.want : null,
    u: r.uri ? 'https://www.discogs.com' + r.uri : '',
  };
}
const keyOf = h => (prefs.master && h.mid) ? 'm' + h.mid : (h.rid ? 'r' + h.rid : 'm' + h.mid);
/* 'o' entries are the hidden pile of records a Leave out switch passed over: kept for later,
   but not a decision, so they come back if the switch is turned off. */
const decided = k => { const v = val('seen', k); return !!(v && v.x !== 'o'); };
function isSeen(h) {
  if (h.rid && decided('r' + h.rid)) return true;
  if (h.mid && (prefs.master || !h.rid) && decided('m' + h.mid)) return true;
  return false;
}
/* Other versions of a record you've decided on (a pressing from another country, a repress
   Discogs hasn't grouped under one master): same artist and title, and no track you haven't
   already had the chance to hear. A version with tracks the first one didn't have still comes
   up, marked with what's new. Records that went to No clips don't count, since another
   version may have a video. */
const trKey = t => nkey(String(t || '').replace(/\((?:original|orig\.?)(?:\s+(?:mix|version))?\)/ig, ''));
const recSig = (a, t) => { const A = nkey(VARIOUS.test(String(a || '').trim()) ? 'various' : a), T = nkey(t); return A && T ? A + '|' + T : ''; };
let sigIdx = new Map(); // sig -> list of track-key lists (null when the tracklist wasn't known)
function addSig(v) {
  if (!v || !(v.x === 'k' || v.x === 'l' || v.x === 'd')) return;
  const sigs = new Set([v.s, v.s2, v.r ? recSig(v.r.a, v.r.t) : ''].filter(Boolean));
  sigs.forEach(s => { if (!sigIdx.has(s)) sigIdx.set(s, []); sigIdx.get(s).push(v.tk && v.tk.length ? v.tk : null); });
}
function rebuildSigs() { sigIdx = new Map(); for (const k in D.seen) addSig(D.seen[k].v); }
function versionCheck(h, d) {
  const sets = [recSig(h.a, h.t), d && d.ar && d.ar.length ? recSig(artistLine(d.ar), d.t) : ''].filter(Boolean).flatMap(s => sigIdx.get(s) || []);
  if (!sets.length) return null;
  if (sets.some(x => !x)) return { gone: true };
  if (!d) return { wait: true };
  const known = new Set(sets.flat());
  const fresh = (d.tr || []).filter(t => { const k = trKey(t.t); return k && !known.has(k); }).map(t => t.t);
  return fresh.length ? { gone: false, fresh } : { gone: true };
}
function vidsOf(x) {
  const out = [], seen = new Set();
  for (const v of (x && x.videos) || []) {
    const m = /(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/)([\w-]{11})/.exec(v.uri || '');
    if (m && !seen.has(m[1])) { seen.add(m[1]); out.push({ id: m[1], t: v.title || '', d: v.duration || 0 }); }
  }
  return out;
}
function fmtFormats(fs) {
  return (fs || []).map(f => `${+f.qty > 1 ? f.qty + '× ' : ''}${f.name}${(f.descriptions || []).length ? ', ' + f.descriptions.join(', ') : ''}`).join(' + ');
}
async function details(h, ctl) {
  const g = p => dget(p, {}, ctl.lane, ctl.tag);
  let rel = null, mas = null;
  if (h.rid) { rel = await g(`/releases/${h.rid}`); if (rel && rel.master_id) h.mid = rel.master_id; }
  if (!rel && h.mid) mas = await g(`/masters/${h.mid}`);
  let vids = vidsOf(rel || mas);
  if (!vids.length && rel && h.mid) { mas = await g(`/masters/${h.mid}`); vids = vidsOf(mas); }
  const s = rel || mas;
  if (!s) return null;
  const img = ((s.images || [])[0]) || (mas && (mas.images || [])[0]);
  const labels = [];
  for (const l of (rel && rel.labels) || []) if (!labels.some(x => x.id === l.id)) labels.push({ id: l.id, n: clean(l.name), cat: l.catno || '' });
  let major;
  if (prefs.noMajor) { try { major = await majorOf(labels, ctl); } catch { major = undefined; } }
  return {
    major,
    ar: (s.artists || []).map(a => ({ id: a.id, n: clean(a.name), j: (a.join || '').trim() })),
    lb: labels, t: s.title || h.t, y: s.year || h.y || '', c: (rel && rel.country) || h.c || '',
    f: rel ? fmtFormats(rel.formats) : (h.f || ''), st: s.styles || h.st || [],
    tr: (s.tracklist || []).filter(t => t.type_ !== 'heading' && t.title).map(t => ({ p: t.position || '', t: t.title, d: t.duration || '' })),
    vids, sale: s.num_for_sale || 0,
    have: rel && rel.community ? rel.community.have : h.have, want: rel && rel.community ? rel.community.want : h.want,
    u: safe(s.uri) || h.u, img: img ? (img.uri150 || img.uri || '') : '',
    rid: rel ? rel.id : ((mas && mas.main_release) || h.rid || 0), mid: h.mid || (mas && mas.id) || 0,
  };
}
const artistLine = ar => ar.map((a, i) => a.n + (i < ar.length - 1 ? (a.j && a.j !== ',' ? ` ${a.j} ` : ', ') : '')).join('');
function snap(it) {
  const h = it.h, d = it.d || {};
  return {
    rid: d.rid || h.rid || 0, mid: d.mid || h.mid || 0, a: d.ar && d.ar.length ? artistLine(d.ar) : h.a, t: d.t || h.t,
    l: d.lb && d.lb.length ? d.lb.map(l => l.n).join(', ') : (h.lb || []).join(', '),
    cat: (d.lb && d.lb[0] && d.lb[0].cat) || h.cat || '', y: d.y || h.y || '', c: d.c || h.c || '', f: d.f || h.f || '',
    th: d.img || h.th || '', u: d.u || h.u || '', st: (d.st || h.st || []).slice(0, 4), v: (d.vids || []).length,
    g: run && !run.single ? run.dig.name : '',
  };
}
function searchQ(a, t) { return `${VARIOUS.test(a || '') ? '' : a || ''} ${t || ''}`.trim(); }
function listenLinks(a, t) {
  const q = encodeURIComponent(searchQ(a, t));
  return [
    ['YouTube', `https://www.youtube.com/results?search_query=${q}`],
    ['Bandcamp', `https://bandcamp.com/search?q=${q}`],
    ['Juno', `https://www.juno.co.uk/search/?q%5Ball%5D%5B%5D=${q}`],
    ['Spotify', `https://open.spotify.com/search/${q}`],
  ];
}
function digitalLinks(a, t) {
  const q = encodeURIComponent(searchQ(a, t));
  return [
    ['Bandcamp', `https://bandcamp.com/search?q=${q}&item_type=a`],
    ['7digital', `https://uk.7digital.com/search?q=${q}`],
    ['Beatport', `https://www.beatport.com/search?q=${q}`],
    ['Qobuz', `https://www.qobuz.com/gb-en/search?q=${q}`],
  ];
}

/* ---------- rekordbox library and favourites ---------- */
let lib = null;
function libLoad() { const v = val('meta', 'lib'); lib = v && v.a && v.l ? v : null; }
function libScore(names, labels) {
  if (!lib) return 0;
  let s = 0;
  for (const n of names) for (const p of artistParts(n)) { const e = lib.a[nkey(p)]; if (e) { s += e[1]; break; } }
  for (const l of labels) { const e = lib.l[nkey(l)]; if (e) s += e[1]; }
  return s;
}
function libHits(names, labels) {
  if (!lib) return [];
  const out = [], seen = new Set();
  for (const n of names) for (const p of artistParts(n)) { const k = nkey(p), e = lib.a[k]; if (e && !seen.has('a' + k)) { seen.add('a' + k); out.push({ n: e[0], c: e[1] }); } }
  for (const l of labels) { const k = nkey(l), e = lib.l[k]; if (e && !seen.has('l' + k)) { seen.add('l' + k); out.push({ n: e[0], c: e[1] }); } }
  return out;
}
let favNames = new Set();
/* favourites starred in the feed (by name, kept by the rest of the app) */
/* Not for me: labels and artists to leave out of every dig. Dig's own are kept with the
   favourites (as 'xl' and 'xa'); the feed's "Never show me…" names count too. */
let dislikeIds = new Set(), dislikeNames = new Set();
function feedHidden() {
  try { const v = JSON.parse(localStorage.getItem('crate.hidden') || '[]'); return Array.isArray(v) ? v.filter(h => h && (h.t === 'a' || h.t === 'l') && h.n) : []; } catch { return []; }
}
function rebuildDislikes() {
  dislikeIds = new Set(); dislikeNames = new Set();
  for (const e of Object.values(D.fav)) if (e.v && (e.v.t === 'xl' || e.v.t === 'xa')) { dislikeIds.add(e.v.t + e.v.id); dislikeNames.add(e.v.t[1] + ':' + nkey(e.v.n)); }
  for (const h of feedHidden()) dislikeNames.add(h.t + ':' + nkey(h.n));
}
function disliked(artists, labels, d) {
  if (!dislikeIds.size && !dislikeNames.size) return false;
  if (d && (d.lb.some(l => dislikeIds.has('xl' + l.id)) || d.ar.some(a => dislikeIds.has('xa' + a.id)))) return true;
  if ((labels || []).some(n => dislikeNames.has('l:' + nkey(n)))) return true;
  return (artists || []).some(n => artistParts(n).some(p => dislikeNames.has('a:' + nkey(p))));
}
function feedFavs() {
  try { const v = JSON.parse(localStorage.getItem('crate.favs') || '[]'); return Array.isArray(v) ? v.filter(h => h && (h.t === 'a' || h.t === 'l') && h.n) : []; } catch { return []; }
}
function rebuildFavs() {
  favNames = new Set([...Object.values(D.fav).filter(e => e.v).map(e => e.v.t + ':' + nkey(e.v.n)), ...feedFavs().map(h => h.t + ':' + nkey(h.n))]);
}
const isFav = (t, id) => !!val('fav', t + id);

/* ---------- digs ---------- */
let run = null, view = 'dig';
const newId = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function digName(q) {
  const yrs = q.y1 ? (q.y1 === q.y2 ? String(q.y1) : `${q.y1}–${q.y2}`) : '';
  const bits = [q.style || q.genre || '', q.label ? `on ${q.label}` : '', q.artist ? `by ${q.artist}` : '', q.country, q.format, yrs].filter(Boolean);
  return bits.join(' · ') || 'Everything';
}
const sigOf = q => 'q:' + JSON.stringify(['style', 'genre', 'label', 'artist', 'country', 'format', 'y1', 'y2'].map(k => String(q[k] || '').toLowerCase()));
function makeDig(q) {
  const sig = sigOf(q);
  const found = Object.entries(D.digs).find(([, e]) => e.v && e.v.sig === sig);
  if (found) return found[0];
  const id = newId();
  put('digs', id, { id, sig, name: digName(q), q, plan: null, total: 0, cur: { si: 0, pg: 1, ix: 0 }, made: Date.now(), used: Date.now(), kept: 0 });
  return id;
}
function digFrom(src) {
  if (!token) { toast('Connect Discogs first'); showView('dig'); return; }
  const sig = `src:${src.kind}:${src.id}`;
  const found = Object.entries(D.digs).find(([, e]) => e.v && e.v.sig === sig);
  if (found) { openDig(found[0]); return; }
  const id = newId(), kind = { label: 'Label', artist: 'Artist', list: 'List' }[src.kind];
  put('digs', id, { id, sig, name: `${kind}: ${src.n}`, src, plan: null, total: 0, cur: { si: 0, pg: 1, ix: 0 }, made: Date.now(), used: Date.now(), kept: 0 });
  openDig(id);
}
let digT = 0, digSaved = '';
function saveDig(now) {
  if (!run || run.single || !run.id) return;
  clearTimeout(digT);
  const go = () => {
    if (!run || !run.id || !D.digs[run.id]) return;
    const now = JSON.stringify(run.dig);
    if (now !== digSaved) { digSaved = now; put('digs', run.id, run.dig); } // leaving the app without moving on isn't a change
  };
  if (now) go(); else digT = setTimeout(go, 1500);
}
function digPos(g) {
  if (!g.plan) return 0;
  if (g.done) return g.total || 0;
  let p = 0;
  for (let i = 0; i < g.cur.si && i < g.plan.length; i++) p += Math.min(g.plan[i].n || 0, CAP);
  return Math.min(g.total || 0, p + (g.cur.pg - 1) * PER + (g.cur.ix || 0));
}
const range = (a, b) => { const out = []; for (let y = a; y <= b; y++) out.push(y); return out; };
const describe = p => [p.style || p.genre || p.label || p.artist || 'everything', p.year, p.format, p.country].filter(Boolean).join(' · ');
async function count(p) {
  const j = await dget('/database/search', { ...p, type: 'release', per_page: 1, page: 1 }, 'now');
  return (j && j.pagination && j.pagination.items) || 0;
}
/* Discogs only pages through the first 10,000 results of a search, so a bigger dig is split
   by format, then by country, with a final pass over the whole search to catch the rest. */
async function splitSearch(p, out, say) {
  say(`Counting ${describe(p)}…`);
  const n = await count(p);
  if (!n) return 0;
  if (n <= CAP) { out.push({ k: 'search', p, n }); return n; }
  if (!p.format) { for (const f of FORMATS) await splitSearch({ ...p, format: f }, out, say); out.push({ k: 'search', p, n, sweep: 1 }); return n; }
  if (!p.country) { for (const c of COUNTRIES) await splitSearch({ ...p, country: c }, out, say); out.push({ k: 'search', p, n, sweep: 1 }); return n; }
  out.push({ k: 'search', p, n, capped: 1 });
  return n;
}
async function planDig(g, say) {
  const plan = [];
  let real = 0;
  if (g.src) plan.push({ k: g.src.kind, id: g.src.id, n: 0 });
  else {
    const q = g.q, years = q.y1 ? range(q.y1, q.y2 || q.y1) : [0];
    for (const y of years) {
      real += await splitSearch({ style: q.style || '', genre: q.genre || '', label: q.label || '', artist: q.artist || '', country: q.country || '', format: q.format || '', year: y || '' }, plan, say);
      if (!run || run.dig !== g) return false;
    }
  }
  g.plan = plan;
  g.total = plan.reduce((s, x) => s + Math.min(x.n || 0, CAP), 0);
  g.real = real; // how many releases Discogs says there are; total also counts the overlapping catch-up passes
  g.cur = { si: 0, pg: 1, ix: 0 };
  g.done = false;
  return true;
}
const listCache = new Map();
async function getList(id, lane = 'bg') {
  if (listCache.has(id)) return listCache.get(id);
  const j = await dget(`/lists/${id}`, {}, lane);
  if (j) listCache.set(id, j);
  return j;
}
async function fetchPage(src, pg) {
  if (src.k === 'search') {
    const j = await dget('/database/search', { ...src.p, type: 'release', per_page: PER, page: pg });
    if (j && j.pagination) src.n = j.pagination.items;
    return { hits: ((j && j.results) || []).map(hitFromSearch), pages: Math.min((j && j.pagination && j.pagination.pages) || 0, CAP / PER) };
  }
  if (src.k === 'label') {
    const j = await dget(`/labels/${src.id}/releases`, { per_page: PER, page: pg });
    if (j && j.pagination) src.n = j.pagination.items;
    const hits = ((j && j.releases) || []).map(r => ({ rid: r.id, mid: 0, a: clean(r.artist), t: r.title, lb: [], cat: r.catno || '', y: r.year || '', c: '', f: r.format || '', th: noImg(r.thumb) ? '' : r.thumb, st: [], u: '' }));
    return { hits, pages: (j && j.pagination && j.pagination.pages) || 0 };
  }
  if (src.k === 'artist') {
    const j = await dget(`/artists/${src.id}/releases`, { per_page: PER, page: pg, sort: 'year', sort_order: 'asc' });
    if (j && j.pagination) src.n = j.pagination.items;
    const hits = ((j && j.releases) || []).filter(r => !SKIP_ROLES.test(r.role || '')).map(r => r.type === 'master'
      ? { rid: r.main_release || 0, mid: r.id, a: clean(r.artist), t: r.title, lb: r.label ? [clean(r.label)] : [], y: r.year || '', f: r.format || '', th: noImg(r.thumb) ? '' : r.thumb, st: [], u: '' }
      : { rid: r.id, mid: 0, a: clean(r.artist), t: r.title, lb: r.label ? [clean(r.label)] : [], y: r.year || '', f: r.format || '', th: noImg(r.thumb) ? '' : r.thumb, st: [], u: '' });
    return { hits, pages: (j && j.pagination && j.pagination.pages) || 0 };
  }
  if (src.k === 'list') {
    const j = await getList(src.id);
    const items = ((j && j.items) || []).filter(i => i.type === 'release' || i.type === 'master');
    src.n = items.length;
    if (j && run && run.dig.src && !run.dig.src.user && j.user) { run.dig.src.user = j.user.username; }
    const hits = items.map(i => {
      const [a, t] = splitTitle(i.display_title);
      return { rid: i.type === 'release' ? i.id : 0, mid: i.type === 'master' ? i.id : 0, a: clean(a), t, lb: [], y: '', f: '', th: noImg(i.image_url) ? '' : i.image_url, st: [], u: safe(i.uri), cm: i.comment || '' };
    });
    return { hits, pages: 1 };
  }
  return { hits: [], pages: 0 };
}

/* the queue: every result of the page the current record is on and the pages after it */
function fill() {
  const r = run;
  if (!r || r.exhausted) return Promise.resolve();
  if (r.filling) return r.filling;
  const want = () => r === run && !r.exhausted && r.queue.filter(it => !isSeen(it.h)).length < 8;
  if (!want()) return Promise.resolve();
  const p = (async () => {
    while (want()) {
      const c = r.next, src = r.dig.plan[c.si];
      if (!src) { r.exhausted = true; break; }
      const before = src.n;
      const { hits, pages } = await fetchPage(src, c.pg);
      if (r !== run) return;
      let items = hits.map(h => ({ h, si: c.si, pg: c.pg }));
      if (prefs.libFirst && lib) {
        const sc = items.map(it => (libScore([it.h.a], it.h.lb) > 0 ? 1 : 0));
        items = items.map((it, i) => [it, i]).sort((x, y) => (sc[y[1]] - sc[x[1]]) || (x[1] - y[1])).map(x => x[0]);
      }
      r.queue.push(...items);
      r.next = c.pg < pages ? { si: c.si, pg: c.pg + 1 } : { si: c.si + 1, pg: 1 };
      if (!r.dig.plan[r.next.si]) r.exhausted = true;
      if (src.n !== before) { r.dig.total = r.dig.plan.reduce((s, x) => s + Math.min(x.n || 0, CAP), 0); saveDig(); drawRunHead(); }
    }
  })();
  r.filling = p; // set after starting, and cleared only by this same promise, so a quick finish can't leave it stuck
  p.then(() => { if (r.filling === p) r.filling = null; }, () => { if (r.filling === p) r.filling = null; });
  return p;
}
function prefetch() {
  if (!run) return;
  let n = 0;
  for (const it of run.queue) {
    if (n >= 3) break;
    if (!run.single && (isSeen(it.h) || leftOut(it.h.f, it.h.a, (it.h.lb || []).join(', ')) || disliked([it.h.a], it.h.lb))) continue;
    if (!it.det) { it.ctl = { lane: 'bg', tag: 'd' + (++tagN) }; it.det = details(it.h, it.ctl); it.det.catch(() => {}); }
    n++;
  }
}
function pass() {
  const r = run, it = r && r.queue.shift();
  if (!it || r.single) return;
  const c = r.dig.cur;
  if (c.si !== it.si || c.pg !== it.pg) r.dig.cur = { si: it.si, pg: it.pg, ix: 0 };
  r.dig.cur.ix++;
  saveDig(); drawRunHead();
}
async function openDig(id) {
  const e = D.digs[id];
  if (!e || !e.v) return;
  stopRun();
  const g = e.v;
  run = { id, dig: g, queue: [], next: null, exhausted: false, filling: null, front: null, hist: [], autos: 0, left: 0, vers: 0, tick: 0 };
  try { sessionStorage.setItem('dig.open', id); } catch { /* blocked */ }
  g.used = Date.now();
  g.cur = g.cur || { si: 0, pg: 1, ix: 0 };
  g.cur.ix = 0; // the page is gone through again from the top; anything already decided passes straight away
  showView('dig');
  setMsg('<span class="spin"></span>Opening…');
  drawRunHead();
  if (!g.plan) {
    setMsg('<span class="spin"></span>Counting what Discogs has…');
    try { if (!(await planDig(g, m => setMsg(`<span class="spin"></span>${esc(m)}`)))) return; }
    catch (err) { runError(err, () => openDig(id)); return; }
    if (!run || run.dig !== g) return;
    if (!g.plan.length) { saveDig(true); setMsg(`<h2>Nothing on Discogs for that</h2><p>Check the spelling of the style, label or artist. Styles need to match Discogs’ own names, like “UK Garage” or “Drum n Bass”.</p><div class="row"><button class="btn" type="button" data-a="home">Your digs</button></div>`); return; }
  }
  saveDig(true); drawRunHead();
  if (g.done) { finished(); return; }
  run.next = { si: g.cur.si, pg: g.cur.pg };
  advance();
}
function openOne(k, s) {
  stopRun();
  const h = { rid: s.rid, mid: s.mid, a: s.a, t: s.t, lb: s.l ? [s.l] : [], cat: s.cat, y: s.y, c: s.c, f: s.f, th: s.th, u: s.u, st: s.st || [] };
  run = { id: null, single: true, oneKey: k, back: 'kept', dig: { name: s.g ? `From ${s.g}` : 'One record', plan: [], cur: { si: 0, pg: 1, ix: 0 } }, queue: [{ h, si: 0, pg: 1 }], next: null, exhausted: true, hist: [], autos: 0, tick: 0 };
  showView('dig');
  drawRunHead();
  advance();
}
function stopRun() {
  if (!run) return;
  saveDig(true);
  run = null;
  try { sessionStorage.removeItem('dig.open'); } catch { /* blocked */ }
  stopVideo();
  $('#run').hidden = true; $('#home').hidden = false;
  drawVerdict();
}
async function advance() {
  const r = run;
  if (!r) return;
  const tick = ++r.tick;
  r.front = null; drawVerdict();
  const slow = setTimeout(() => { if (r === run && r.tick === tick && !r.front) setMsg('<span class="spin"></span>Finding the next record…'); }, 400);
  try {
    while (r === run && r.tick === tick) {
      if (!r.queue.length) {
        if (r.exhausted) { if (r.single) { backFromOne(); return; } finished(); return; }
        try { await fill(); } catch (e) { runError(e, advance); return; }
        if (!r.queue.length && !r.exhausted) await sleep(250); // never spin without letting the page breathe
        continue;
      }
      const it = r.queue[0];
      if (!r.single && isSeen(it.h)) { pass(); continue; }
      if (!r.single && !it.stay) {
        if (disliked([it.h.a], it.h.lb)) { recordLeft(it, 'disliked'); r.left++; pass(); continue; }
        const v0 = versionCheck(it.h, null);
        if (v0 && v0.gone) { r.vers++; pass(); continue; }
        const why = leftOut(it.h.f, it.h.a, (it.h.lb || []).join(', '));
        if (why) { recordLeft(it, why); r.left++; pass(); continue; }
      }
      fill().catch(() => {}); prefetch();
      if (!it.det) { it.ctl = { lane: 'now', tag: 'd' + (++tagN) }; it.det = details(it.h, it.ctl); }
      else if (it.ctl) { it.ctl.lane = 'now'; promote(it.ctl.tag); }
      let det;
      try { det = await it.det; }
      catch (e) {
        if (e.status === 401) { runError(e, advance); return; }
        if (e.status && e.status < 500 && e.status !== 429) { pass(); continue; }
        it.det = null; runError(e, advance); return;
      }
      if (r !== run || r.tick !== tick) return;
      if (!det) { pass(); continue; }
      it.d = det;
      if (!r.single && isSeen(it.h)) { pass(); continue; }
      if (!r.single && !it.stay) {
        const v1 = versionCheck(it.h, det);
        if (v1 && v1.gone) { r.vers++; pass(); continue; }
        det.fresh = v1 && v1.fresh ? v1.fresh : null;
        if (disliked(det.ar.map(a => a.n), det.lb.map(l => l.n), det)) { recordLeft(it, 'disliked'); r.left++; pass(); continue; }
        const why = leftOut(det.f, det.ar.length ? artistLine(det.ar) : it.h.a, det.lb.map(l => l.n).join(', '));
        if (why) { recordLeft(it, why); r.left++; pass(); continue; }
      }
      if (!r.single && !it.stay && prefs.noMajor) {
        if (det.major === undefined) {
          try { det.major = await majorOf(det.lb, it.ctl || { lane: 'now', tag: '' }); } catch { det.major = ''; }
          if (r !== run || r.tick !== tick) return;
        }
        if (det.major) { recordLeft(it, 'noMajor'); r.left++; pass(); continue; }
      }
      if (!det.vids.length && prefs.skip && !r.single && !it.stay) { record(it, 'n'); r.autos++; pass(); continue; }
      r.front = it;
      showCard(it);
      return;
    }
  } finally { clearTimeout(slow); }
}
function record(it, x) {
  const k = run && run.single && run.oneKey ? run.oneKey : keyOf(it.h);
  const old = val('seen', k), r = snap(it);
  if (run && run.single && old && old.r && old.r.g) r.g = old.r.g; // keep where it was first found
  if (old && old.r && old.r.note) r.note = old.r.note;
  const h = it.h, d = it.d || {};
  const s = recSig(h.a, h.t), s2 = d.ar && d.ar.length ? recSig(artistLine(d.ar), d.t || h.t) : '';
  const tk = d.tr ? [...new Set(d.tr.map(t => trKey(t.t)).filter(Boolean))].slice(0, 16).map(t => t.slice(0, 40)) : [];
  const v = { x, s, ...(s2 && s2 !== s ? { s2 } : {}), ...(tk.length ? { tk } : {}), ...(x === 'd' ? {} : { r }) };
  put('seen', k, v);
  addSig(v);
  recount(); drawCounts();
  return k;
}
/* the hidden pile: what a Leave out switch passed over, with enough to find it again */
function recordLeft(it, why) {
  const k = keyOf(it.h);
  if (val('seen', k)) return;
  const h = it.h, d = it.d;
  put('seen', k, { x: 'o', w: why, r: {
    rid: (d && d.rid) || h.rid || 0, mid: (d && d.mid) || h.mid || 0,
    a: d && d.ar && d.ar.length ? artistLine(d.ar) : h.a, t: (d && d.t) || h.t,
    l: d && d.lb && d.lb.length ? d.lb.map(l => l.n).join(', ') : (h.lb || []).join(', '),
    y: (d && d.y) || h.y || '', c: (d && d.c) || h.c || '', f: (d && d.f) || h.f || '',
    g: run && !run.single ? run.dig.name : '',
  } });
}
function verdict(x) {
  const r = run;
  if (!r || !r.front) return;
  const it = r.front, k = r.single && r.oneKey ? r.oneKey : keyOf(it.h), prev = val('seen', k);
  record(it, x);
  if (!r.single && x === 'k') r.dig.kept = (r.dig.kept || 0) + 1;
  r.hist.push({ it, k, prev, x });
  if (r.hist.length > 40) r.hist.shift();
  $('#info').classList.add(x === 'k' ? 'fly-r' : 'fly-l');
  pass();
  const said = x === 'k' ? 'Kept' : x === 'l' ? 'Saved for later' : x === 'n' ? 'Moved to No clips' : 'Binned';
  if (r.single) {
    toast(said, { label: 'Undo', fn: () => { D.seen[k] = { m: Date.now(), v: prev }; save('seen'); markDirty('seen', k); recount(); drawCounts(); if (view === 'kept') drawPiles(); } });
    setTimeout(backFromOne, 250);
    return;
  }
  toast(said, { label: 'Undo', fn: undo });
  advance();
}
function undo() {
  const r = run;
  if (!r || !r.hist.length) return;
  const u = r.hist.pop();
  D.seen[u.k] = { m: Date.now(), v: u.prev }; save('seen'); markDirty('seen', u.k); rebuildSigs();
  recount(); drawCounts();
  if (r.single) return;
  if (u.x === 'k' && r.dig.kept) r.dig.kept--;
  u.it.stay = true;
  r.queue.unshift(u.it);
  const c = r.dig.cur;
  if (c.si === u.it.si && c.pg === u.it.pg && c.ix > 0) c.ix--;
  r.dig.done = false;
  saveDig(); drawRunHead();
  advance();
}
function backFromOne() { stopRun(); showView('kept'); }
function finished() {
  const r = run;
  if (!r) return;
  r.front = null; drawVerdict(); stopVideo();
  r.dig.done = true; saveDig(true); drawRunHead();
  setMsg(`<h2>That’s the lot</h2><p>You’ve been through every record in ${esc(r.dig.name)}${r.dig.kept ? ` and kept ${fmtN(r.dig.kept)}` : ''}.</p>
    <div class="row"><button class="btn" type="button" data-a="home">Your digs</button><button class="btn" type="button" data-a="sweep">Check again for new additions</button></div>`);
}
function runError(e, retry) {
  stopVideo();
  run && (run.retry = retry);
  setMsg(`<h2>${e.status === 401 ? 'Discogs needs your token' : 'Discogs didn’t answer'}</h2><p>${esc(e.message || String(e))}</p>
    <div class="row">${e.status === 401 ? '<button class="btn primary" type="button" data-a="settings">Settings</button>' : ''}<button class="btn" type="button" data-a="retry">Try again</button><button class="btn ghost" type="button" data-a="home">Your digs</button></div>`);
}
function setMsg(html) {
  $('#home').hidden = true; $('#run').hidden = false;
  $('#stage').hidden = true;
  const m = $('#runMsg'); m.hidden = false; m.innerHTML = html;
  drawVerdict();
}
$('#runMsg').addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  if (a === 'home') { stopRun(); showView('dig'); }
  else if (a === 'retry' && run && run.retry) run.retry();
  else if (a === 'settings') settingsSheet();
  else if (a === 'sweep' && run) { const id = run.id; run.dig.plan = null; run.dig.done = false; run.dig.cur = { si: 0, pg: 1, ix: 0 }; openDig(id); }
});

/* ---------- the record on screen ---------- */
function showCard(it) {
  const d = it.d;
  $('#runMsg').hidden = true; $('#stage').hidden = false; $('#home').hidden = true; $('#run').hidden = false;
  const ic = $('#info');
  ic.classList.remove('fly-l', 'fly-r'); ic.style.transform = '';
  ic.innerHTML = infoHtml(it);
  pl = { vids: d.vids.map(v => ({ ...v })), vi: -1, it };
  drawVids();
  if (pl.vids.length) playVid(0, prefs.auto);
  else { stopVideo(); noVideos(it, false); }
  drawVerdict(); drawRunHead();
}
function infoHtml(it) {
  const d = it.d, h = it.h;
  const cover = d.img || h.th;
  const artists = d.ar.length ? d.ar : [{ id: 0, n: h.a }];
  const who = artists.map((a, i) => {
    const sep = i < artists.length - 1 ? (a.j && a.j !== ',' ? ` ${esc(a.j)} ` : ', ') : '';
    const name = a.id && !VARIOUS.test(a.n) ? `<button type="button" class="star${isFav('a', a.id) ? ' on' : ''}" data-fav="a" data-id="${a.id}" data-n="${esc(a.n)}" title="Favourite this artist">${esc(a.n)}</button>` : esc(a.n);
    return name + sep;
  }).join('');
  const labels = d.lb.length
    ? d.lb.map(l => `<button type="button" class="star${isFav('l', l.id) ? ' on' : ''}" data-fav="l" data-id="${l.id}" data-n="${esc(l.n)}" title="Favourite this label">${esc(l.n)}</button>${l.cat && !/^none$/i.test(l.cat) ? ' ' + esc(l.cat) : ''}`).join(', ')
    : esc((h.lb || []).join(', '));
  const lh = libHits(artists.map(a => a.n), d.lb.length ? d.lb.map(l => l.n) : (h.lb || []));
  const favTags = [];
  artists.forEach(a => { if (favNames.has('a:' + nkey(a.n))) favTags.push(a.n); });
  (d.lb.length ? d.lb.map(l => l.n) : (h.lb || [])).forEach(n => { if (favNames.has('l:' + nkey(n))) favTags.push(n); });
  const tags = [
    ...[...new Set(favTags)].map(n => `<span class="tag fav">★ ${esc(n)}</span>`),
    ...(d.fresh ? [`<span class="tag fresh">Another version of one you’ve had · new: ${esc(d.fresh.slice(0, 3).join(', '))}${d.fresh.length > 3 ? '…' : ''}</span>`] : []),
    ...lh.map(x => `<span class="tag lib">In your rekordbox: ${esc(x.n)} · ${fmtN(x.c)}</span>`),
    ...(d.st || []).map(s => `<span class="tag">${esc(s)}</span>`),
  ].join('');
  const stats = [
    d.want != null ? `${fmtN(d.want)} want` : '', d.have != null ? `${fmtN(d.have)} have` : '',
    d.rid ? (d.sale ? `<a href="https://www.discogs.com/sell/release/${d.rid}" target="_blank" rel="noopener">${fmtN(d.sale)} for sale ↗</a>` : 'none for sale') : '',
  ].filter(Boolean).join(' · ');
  const aLine = artistLine(artists);
  const links = [
    d.rid ? `<a class="btn" href="https://www.discogs.com/release/${d.rid}" target="_blank" rel="noopener" title="The Discogs page lists the user lists this record is on">In lists ↗</a>` : '',
    ...listenLinks(aLine, d.t).map(([n, u]) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`),
  ].join('');
  const firstLabel = d.lb.find(l => !GENERIC_LABEL.test(l.n));
  const firstArtist = artists.find(a => a.id && !VARIOUS.test(a.n));
  const more = [
    `<button class="btn ghost" type="button" data-menu="1" aria-label="Favourite or never show this label or artist">⋯ Favourite or hide</button>`,
    firstLabel ? `<button class="btn ghost" type="button" data-dig="label" data-id="${firstLabel.id}" data-n="${esc(firstLabel.n)}">Dig all of ${esc(firstLabel.n)}</button>` : '',
    firstArtist ? `<button class="btn ghost" type="button" data-dig="artist" data-id="${firstArtist.id}" data-n="${esc(firstArtist.n)}">Dig all of ${esc(firstArtist.n)}</button>` : '',
    run && run.dig.src && run.dig.src.kind === 'list' && run.dig.src.user ? `<button class="btn ghost" type="button" data-user="${esc(run.dig.src.user)}">More lists by ${esc(run.dig.src.user)}</button>` : '',
  ].join('');
  const tl = d.tr.length ? `<details class="tl"><summary>Tracklist · ${d.tr.length}</summary><ol>${d.tr.map(t => `<li><span class="p">${esc(t.p)}</span><span>${esc(t.t)}</span><span class="d">${esc(t.d)}</span></li>`).join('')}</ol></details>` : '';
  return `<div class="ihead">
      ${cover ? `<img class="cv" src="${esc(safe(cover))}" alt="" loading="eager" referrerpolicy="no-referrer">` : '<div class="cv"></div>'}
      <div>
        <p class="who">${who}</p>
        <h2 class="ttl">${d.u ? `<a href="${esc(d.u)}" target="_blank" rel="noopener">${esc(d.t)}</a>` : esc(d.t)}</h2>
        <p class="imeta">${labels}</p>
        <p class="imeta">${esc([d.y && String(d.y) !== '0' ? d.y : '', d.c].filter(Boolean).join(' · '))}</p>
        <p class="imeta">${esc(d.f)}</p>
      </div>
    </div>
    ${tags ? `<div class="tags">${tags}</div>` : ''}
    ${stats ? `<p class="stats">${stats}</p>` : ''}
    ${h.cm ? `<p class="cmt">${esc(h.cm)}</p>` : ''}
    <div class="links">${links}</div>
    ${more ? `<div class="more-acts">${more}</div>` : ''}
    ${tl}`;
}
$('#info').addEventListener('click', e => {
  const f = e.target.closest('[data-fav]');
  if (f) { toggleFav(f.dataset.fav, +f.dataset.id, f.dataset.n); return; }
  const g = e.target.closest('[data-dig]');
  if (g) { digFrom({ kind: g.dataset.dig, id: +g.dataset.id, n: g.dataset.n }); return; }
  if (e.target.closest('[data-menu]')) { recordMenu(); return; }
  const u = e.target.closest('[data-user]');
  if (u) { showView('lists'); $('#luIn').value = u.dataset.user; userLists(u.dataset.user); }
});
function toggleFav(t, id, n) {
  const k = t + id;
  if (val('fav', k)) { put('fav', k, null); toast(`Removed ${n} from favourites`); }
  else { put('fav', k, { t, id, n }); toast(`★ ${n} added to favourites`); }
  rebuildFavs();
  document.querySelectorAll(`#info [data-fav="${t}"][data-id="${id}"]`).forEach(b => b.classList.toggle('on', isFav(t, id)));
  if (view === 'favs') drawFavs();
}
function recordMenu() {
  const it = run && run.front;
  if (!it) return;
  const d = it.d;
  const opts = [
    ...d.lb.filter(l => l.id && !GENERIC_LABEL.test(l.n)).map(l => ({ t: 'l', id: l.id, n: l.n })),
    ...d.ar.filter(a => a.id && !VARIOUS.test(a.n)).map(a => ({ t: 'a', id: a.id, n: a.n })),
  ];
  if (!opts.length) { toast('No label or artist on this one'); return; }
  const what = o => (o.t === 'l' ? 'label' : 'artist');
  sheet(`<h2>Favourite</h2>
    <div class="hide-opts">${opts.map((o, i) => `<button type="button" class="btn" data-f="${i}">${isFav(o.t, o.id) ? `★ Remove ${what(o)} <b>${esc(o.n)}</b> from favourites` : `☆ Add ${what(o)} <b>${esc(o.n)}</b> to favourites`}</button>`).join('')}</div>
    <h2 class="sheet-h2">Never show me…</h2>
    <div class="hide-opts">${opts.map((o, i) => `<button type="button" class="btn" data-x="${i}">${o.t === 'l' ? 'Anything on' : 'Anything by'} <b>${esc(o.n)}</b></button>`).join('')}</div>
    <p class="muted">Leaves them out of every dig, list and label from now on. They're listed under Favourites → Not for me, where you can bring them back.</p>
    <div class="row"><button class="btn ghost" value="close">Cancel</button></div>`);
  $('#sheetBody').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { const o = opts[+b.dataset.f]; $('#sheet').close(); toggleFav(o.t, o.id, o.n); });
  $('#sheetBody').querySelectorAll('[data-x]').forEach(b => b.onclick = () => { $('#sheet').close(); dislike(opts[+b.dataset.x], it); });
}
function dislike(o, it) {
  const k = 'x' + o.t + o.id;
  put('fav', k, { t: 'x' + o.t, id: o.id, n: o.n }); rebuildDislikes();
  if (view === 'favs') drawFavs();
  const r = run, onFront = r && it && r.front === it;
  if (onFront) { recordLeft(it, 'disliked'); r.left++; pass(); advance(); }
  toast(`Never showing ${o.t === 'l' ? 'anything on' : 'anything by'} ${o.n}`, { label: 'Undo', fn: () => {
    put('fav', k, null); rebuildDislikes();
    if (view === 'favs') drawFavs();
    if (onFront && run === r) { it.stay = true; r.queue.unshift(it); if (r.left) r.left--; advance(); }
  } });
}
function favFirst(t) {
  const b = $(`#info [data-fav="${t}"]`);
  if (b) b.click();
}

/* ---------- YouTube ---------- */
let pl = { vids: [], vi: -1, it: null }, yt = null, ytReady = false, ytPending = null, ytPlaying = false, ytApiP = null, plain = false, dragging = false;
function ytApi() {
  return ytApiP ||= new Promise((res, rej) => {
    if (window.YT && window.YT.Player) { res(window.YT); return; }
    const t = setTimeout(() => rej(new Error('YouTube didn’t load')), 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(t); res(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
    s.onerror = () => { clearTimeout(t); rej(new Error('YouTube didn’t load')); };
    document.head.appendChild(s);
  });
}
function startFor(v) {
  const d = v.d || 0;
  let s = prefs.start === 'q' ? d * 0.25 : (+prefs.start || 0);
  if (d && s > d - 15) s = 0;
  return Math.floor(s);
}
async function playVid(i, auto = true) {
  const v = pl.vids[i];
  if (!v) return;
  pl.vi = i; drawVids();
  $('#ytMsg').hidden = true;
  const start = startFor(v), forIt = pl.it;
  let YT;
  try { YT = await ytApi(); } catch { plainEmbed(v, start, auto); return; }
  if (pl.it !== forIt || pl.vi !== i) return;
  if (!yt || plain) {
    plain = false;
    const f = document.createElement('iframe');
    f.id = 'ytf'; f.title = 'YouTube player';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.src = `https://www.youtube.com/embed/${encodeURIComponent(v.id)}?enablejsapi=1&playsinline=1&rel=0&autoplay=${auto ? 1 : 0}&start=${start}&origin=${encodeURIComponent(location.origin)}`;
    $('#yt').replaceChildren(f);
    ytReady = false; ytPending = null;
    yt = new YT.Player('ytf', {
      events: {
        onReady: () => { ytReady = true; if (ytPending) { const p = ytPending; ytPending = null; p(); } },
        onStateChange: e => onYtState(e.data),
        onError: e => onYtError(e.data),
      },
    });
    return;
  }
  const go = () => { try { auto ? yt.loadVideoById({ videoId: v.id, startSeconds: start }) : yt.cueVideoById({ videoId: v.id, startSeconds: start }); } catch { /* player not ready */ } };
  if (ytReady) go(); else ytPending = go;
}
function plainEmbed(v, start, auto) {
  plain = true; yt = null; ytReady = false;
  $('#yt').innerHTML = `<iframe title="YouTube player" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen src="https://www.youtube.com/embed/${encodeURIComponent(v.id)}?playsinline=1&rel=0&autoplay=${auto ? 1 : 0}&start=${start}"></iframe>`;
  paintSeek(0, 0);
}
function stopVideo() {
  ytPending = null;
  if (yt && ytReady) { try { yt.stopVideo(); } catch { /* ignore */ } }
  if (plain) $('#yt').innerHTML = '';
  ytPlaying = false; $('#cPlayIc').setAttribute('d', PLAY);
  paintSeek(0, 0);
}
const nextLive = i => { for (let j = i + 1; j < pl.vids.length; j++) if (!pl.vids[j].dead) return j; return -1; };
const prevLive = i => { for (let j = i - 1; j >= 0; j--) if (!pl.vids[j].dead) return j; return -1; };
function onYtState(s) {
  ytPlaying = s === 1 || s === 3;
  $('#cPlayIc').setAttribute('d', ytPlaying ? PAUSE : PLAY);
  $('#cPlay').setAttribute('aria-label', ytPlaying ? 'Pause' : 'Play');
  if (s === 0) { const n = nextLive(pl.vi); if (n >= 0) playVid(n, true); }
}
function onYtError() {
  const v = pl.vids[pl.vi];
  if (v) v.dead = true;
  drawVids();
  const n = nextLive(pl.vi);
  if (n >= 0) { playVid(n, true); return; }
  const first = pl.vids.findIndex(x => !x.dead);
  if (first >= 0) { playVid(first, true); return; }
  noVideos(pl.it, true);
}
function noVideos(it, dead) {
  if (!it) return;
  const d = it.d || {}, a = d.ar && d.ar.length ? artistLine(d.ar) : it.h.a;
  const m = $('#ytMsg');
  m.hidden = false;
  m.innerHTML = `<p>${dead ? 'None of this record’s videos will play outside YouTube.' : 'Nobody has added a video for this one on Discogs.'}</p>
    <div class="row">${listenLinks(a, d.t || it.h.t).map(([n, u]) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join('')}</div>
    ${run && !run.single ? '<button class="btn ghost" type="button" id="toNoClips">Move to No clips</button>' : ''}`;
  const b = $('#toNoClips');
  if (b) b.onclick = () => verdict('n');
  if (dead && prefs.skip && run && run.front === it && !run.single && !it.stay) verdict('n');
}
function drawVids() {
  $('#vids').innerHTML = pl.vids.map((v, i) => `<li><button type="button" class="trk${i === pl.vi ? ' on' : ''}${v.dead ? ' dead' : ''}" data-vi="${i}"><span class="ic"><svg viewBox="0 0 24 24"><path d="${PLAY}"/></svg></span><span class="nm">${esc(v.t || 'Video ' + (i + 1))}</span><span class="d">${v.d ? fmtT(v.d) : ''}</span></button></li>`).join('');
}
$('#vids').addEventListener('click', e => { const b = e.target.closest('[data-vi]'); if (b) playVid(+b.dataset.vi, true); });
const dur = () => { try { return (yt && ytReady && yt.getDuration()) || (pl.vids[pl.vi] || {}).d || 0; } catch { return 0; } };
const nowT = () => { try { return (yt && ytReady && yt.getCurrentTime()) || 0; } catch { return 0; } };
const canSeek = () => !!(yt && ytReady && dur() > 0);
function paintSeek(t, d) {
  const f = d > 0 ? Math.min(1, Math.max(0, t / d)) : 0;
  $('#prog').style.width = (f * 100) + '%';
  $('#seekKnob').style.left = (f * 100) + '%';
  $('#tNow').textContent = fmtT(t);
  $('#tEnd').textContent = d > 0 ? fmtT(d) : '–:––';
  const s = $('#seek');
  s.classList.toggle('off', !(d > 0));
  s.setAttribute('aria-valuemax', Math.floor(d || 0)); s.setAttribute('aria-valuenow', Math.floor(t || 0)); s.setAttribute('aria-valuetext', fmtT(t));
}
setInterval(() => { if (yt && ytReady && !dragging && !document.hidden && run && run.front) paintSeek(nowT(), dur()); }, 250);
function seekTo(s) {
  if (!canSeek()) return;
  const d = dur();
  s = Math.max(0, Math.min(s, d - 1));
  try { yt.seekTo(s, true); if (!ytPlaying) yt.playVideo(); } catch { /* ignore */ }
  paintSeek(s, d);
}
const jump = delta => seekTo(nowT() + delta);
const needle = n => { if (n === 0) seekTo(0); else seekTo(dur() * n / 10); };
function togglePlay() {
  if (!yt || !ytReady) { if (pl.vids.length) playVid(Math.max(0, pl.vi), true); return; }
  try { ytPlaying ? yt.pauseVideo() : yt.playVideo(); } catch { /* ignore */ }
}
const seekEl = $('#seek');
const frac = e => { const r = seekEl.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
seekEl.addEventListener('pointerdown', e => { if (!canSeek()) return; dragging = true; seekEl.setPointerCapture(e.pointerId); seekEl.classList.add('drag'); paintSeek(frac(e) * dur(), dur()); });
seekEl.addEventListener('pointermove', e => { if (dragging) paintSeek(frac(e) * dur(), dur()); });
seekEl.addEventListener('pointerup', e => { if (!dragging) return; dragging = false; seekEl.classList.remove('drag'); seekTo(frac(e) * dur()); });
seekEl.addEventListener('pointercancel', () => { dragging = false; seekEl.classList.remove('drag'); });
$('#cPlay').onclick = togglePlay;
$('#cBack').onclick = () => jump(-10);
$('#cFwd').onclick = () => jump(10);
$('#cFwd30').onclick = () => jump(30);
$('#cNext').onclick = () => { const n = nextLive(pl.vi); if (n >= 0) playVid(n, true); };
$('#cPrev').onclick = () => { const n = prevLive(pl.vi); if (n >= 0) playVid(n, true); else seekTo(0); };
$('#needles').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-n="${n}" title="Jump to ${n * 10}% (key ${n})">${n * 10}%</button>`).join('');
$('#needles').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) needle(+b.dataset.n); });

/* ---------- deciding: buttons, keys, swipes ---------- */
$('#vKeep').onclick = () => verdict('k');
$('#vBin').onclick = () => verdict('d');
$('#vLater').onclick = () => verdict('l');
function drawVerdict() { $('#verdict').hidden = !(view === 'dig' && run && run.front); }
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || $('#sheet').open) return;
  if (view !== 'dig' || !run) return;
  const k = e.key;
  if (k === 'u' || k === 'U' || k === 'z' || k === 'Z') { undo(); e.preventDefault(); return; }
  if (!run.front) return;
  if (k === 'k' || k === 'K') verdict('k');
  else if (k === 'x' || k === 'X' || k === 'd' || k === 'D' || k === 'Backspace' || k === 'Delete') verdict('d');
  else if (k === 'l' || k === 'L') verdict('l');
  else if (k === ' ') togglePlay();
  else if (k === 'ArrowLeft') jump(e.shiftKey ? -30 : -10);
  else if (k === 'ArrowRight') jump(e.shiftKey ? 30 : 10);
  else if (k === 'ArrowUp') $('#cPrev').click();
  else if (k === 'ArrowDown') $('#cNext').click();
  else if (k === 'a' || k === 'A') favFirst('a');
  else if (k === 'f' || k === 'F') favFirst('l');
  else if (/^[0-9]$/.test(k)) needle(+k);
  else return;
  e.preventDefault();
});
{
  const ic = $('#info');
  let sw = null;
  const reset = () => { ic.style.transform = ''; };
  ic.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || !run || !run.front || e.target.closest('a,button,summary')) return; sw = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0 }; });
  ic.addEventListener('pointermove', e => {
    if (!sw || e.pointerId !== sw.id) return;
    sw.dx = e.clientX - sw.x;
    const dy = e.clientY - sw.y;
    if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(sw.dx)) { sw = null; reset(); return; }
    if (Math.abs(sw.dx) > 8) ic.style.transform = `translateX(${sw.dx}px) rotate(${sw.dx / 50}deg)`;
  });
  ic.addEventListener('pointerup', () => { if (!sw) return; const dx = sw.dx; sw = null; reset(); if (dx > 90) verdict('k'); else if (dx < -90) verdict('d'); });
  ic.addEventListener('pointercancel', () => { sw = null; reset(); });
}

/* ---------- run header ---------- */
function drawRunHead() {
  if (!run) return;
  const g = run.dig;
  $('#runName').textContent = g.name;
  const tot = g.total || 0, pos = digPos(g);
  $('#runBar').style.width = (run.single ? 0 : tot ? Math.min(100, pos / tot * 100) : 0) + '%';
  drawRunMeta();
}
/* Split digs go over some records twice (the catch-up passes), so they show a percentage of
   the number Discogs gives rather than a count that could pass it. */
function progressText(g) {
  const tot = g.total || 0, pos = digPos(g), pct = tot ? Math.floor(pos / tot * 100) : 0;
  const split = g.plan && g.plan.some(s => s.sweep || s.capped);
  if (!tot) return '';
  if (g.done) return `All ${split ? '≈' + fmtN(g.real || tot) : fmtN(tot)} done`;
  return split ? `${pct}% through ≈${fmtN(g.real || tot)} releases` : `${fmtN(pos)} of ${fmtN(tot)} · ${pct}%`;
}
function drawRunMeta() {
  if (!run) return;
  const g = run.dig;
  const bits = [];
  if (run.single) bits.push('Listening again');
  else if (g.total) bits.push(progressText(g));
  if (!run.single && g.kept) bits.push(`${fmtN(g.kept)} kept`);
  if (run.autos) bits.push(`${fmtN(run.autos)} with no videos set aside`);
  if (run.left) bits.push(`${fmtN(run.left)} left out`);
  if (run.vers) bits.push(`${fmtN(run.vers)} other version${run.vers === 1 ? '' : 's'} skipped`);
  if (waitNote) bits.push(waitNote);
  $('#runMeta').textContent = bits.join(' · ');
}
$('#backBtn').onclick = () => { if (run && run.single) { backFromOne(); return; } stopRun(); showView('dig'); };

/* ---------- the toggles at the top: leave kinds of release out ---------- */
function drawSkips() {
  $('#skipBar').innerHTML = '<span class="skip-lbl">Leave out</span>' + KINDS.map(k => `<button type="button" class="chip" data-skip="${k.key}" aria-pressed="${!!prefs[k.key]}">${esc(k.label)}</button>`).join('');
}
$('#skipBar').addEventListener('click', e => {
  const b = e.target.closest('[data-skip]');
  if (!b) return;
  const k = b.dataset.skip;
  prefs[k] = !prefs[k]; savePrefs(); drawSkips();
  const kind = KINDS.find(x => x.key === k);
  toast(prefs[k] ? `Leaving out ${kind.label.toLowerCase()} from now on` : `${kind.label} are back in`);
  if (run && run.front && prefs[k] && leftOut(run.front.d.f, artistLine(run.front.d.ar), run.front.d.lb.map(l => l.n).join(', '))) { run.left++; pass(); advance(); }
  else if (run && run.front && k === 'noMajor' && prefs[k]) {
    const f = run.front;
    majorOf(f.d.lb, { lane: 'now', tag: '' }).then(m => { f.d.major = m; if (m && run && run.front === f) { run.left++; pass(); advance(); } }).catch(() => {});
  }
});
drawSkips();

/* ---------- home: new dig and your digs ---------- */
$('#presets').innerHTML = PRESETS.map(s => `<button type="button" class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('');
$('#presets').addEventListener('click', e => {
  const b = e.target.closest('[data-s]');
  if (!b) return;
  $('#fStyle').value = b.dataset.s;
  if (!$('#fY1').value) $('#fY1').focus();
});
$('#fGenre').insertAdjacentHTML('beforeend', GENRES.map(g => `<option>${esc(g)}</option>`).join(''));
/* every Discogs style and country, from dig-data.js (the short lists above are a fallback) */
const ALL_STYLES = Array.isArray(window.DIG_STYLES) && window.DIG_STYLES.length ? window.DIG_STYLES : STYLES;
const ALL_COUNTRIES = Array.isArray(window.DIG_COUNTRIES) && window.DIG_COUNTRIES.length ? window.DIG_COUNTRIES : COUNTRIES;
$('#styleList').innerHTML = ALL_STYLES.map(s => `<option value="${esc(s)}">`).join('');
$('#countryList').innerHTML = ALL_COUNTRIES.map(s => `<option value="${esc(s)}">`).join('');
$('#browseStyle').textContent = `Browse all ${fmtN(ALL_STYLES.length)} styles`;
function browse(kind) {
  const list = kind === 'style' ? ALL_STYLES : ALL_COUNTRIES, input = kind === 'style' ? $('#fStyle') : $('#fCountry');
  sheet(`<h2>${kind === 'style' ? 'All Discogs styles' : 'Countries'}</h2>
    <input id="pickQ" class="field" type="search" placeholder="Search ${fmtN(list.length)} ${kind === 'style' ? 'styles' : 'countries and regions'}" autocomplete="off">
    <div class="pick" id="pickList"></div>
    <div class="row"><button class="btn ghost" value="close">Close</button></div>`);
  const draw = () => {
    const q = nkey($('#pickQ').value);
    const hits = q ? list.filter(x => nkey(x).includes(q)) : list;
    $('#pickList').innerHTML = hits.length ? hits.map(x => `<button type="button" class="chip" data-v="${esc(x)}" aria-pressed="${x === input.value}">${esc(x)}</button>`).join('') : '<p class="muted">Nothing matches that.</p>';
  };
  draw();
  $('#pickQ').addEventListener('input', draw);
  $('#pickList').addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    input.value = b.dataset.v;
    $('#sheet').close();
    if (kind === 'style' && !$('#fY1').value) $('#fY1').focus();
  });
}
document.querySelectorAll('[data-browse]').forEach(b => { b.onclick = () => browse(b.dataset.browse); });

/* Shuffle: a random style and year, sometimes a country or a format, checked with Discogs so it
   never lands on an empty dig (small ones are welcome). It fills the form; Start digging takes it. */
const NOT_MUSIC = /^(audiobook|comedy|dialogue|education|interview|monolog|poetry|political|public broadcast|radioplay|religious|speech|spoken word|technical|therapy|story|fairy tale|nursery rhymes|health-fitness|erotic)$/i;
const SHUFFLE_COUNTRIES = ['UK', 'US', 'Germany', 'Netherlands', 'Italy', 'Belgium', 'France', 'Spain', 'Japan', 'Canada', 'Sweden', 'Australia', 'Jamaica', 'Brazil', 'South Africa', 'Nigeria', 'Ghana', 'Greece', 'Poland', 'Portugal', 'Finland', 'Denmark', 'Norway', 'Switzerland', 'Austria', 'Ireland', 'Russia', 'Yugoslavia', 'USSR', 'Lithuania', 'Hungary', 'Czechoslovakia', 'Mexico', 'Argentina', 'Colombia', 'Cuba', 'Turkey', 'India', 'Indonesia', 'Thailand', 'Israel', 'Egypt', 'New Zealand'];
const pickOne = a => a[Math.floor(Math.random() * a.length)];
let shuffling = false;
$('#shuffleBtn').onclick = async () => {
  if (!token) { toast('Connect Discogs first'); $('#tokIn').focus(); return; }
  if (shuffling) return;
  shuffling = true;
  const btn = $('#shuffleBtn'), note = $('#shuffleNote');
  btn.disabled = true; note.hidden = false; note.textContent = 'Shuffling…';
  const pool = ALL_STYLES.filter(s => !NOT_MUSIC.test(s));
  const thisYear = new Date().getFullYear();
  try {
    for (let i = 0; i < 8; i++) {
      const q = { style: pickOne(pool), year: 1960 + Math.floor(Math.random() * (thisYear - 1960)), country: '', format: '' };
      if (i < 5 && Math.random() < 0.35) q.country = pickOne(SHUFFLE_COUNTRIES);
      if (Math.random() < 0.2) q.format = 'Vinyl';
      note.textContent = `Trying ${[q.style, q.year, q.country, q.format].filter(Boolean).join(' · ')}…`;
      const n = await count({ style: q.style, year: q.year, country: q.country, format: q.format });
      if (n >= 1) {
        $('#fStyle').value = q.style; $('#fGenre').value = ''; $('#fY1').value = q.year; $('#fY2').value = q.year;
        $('#fCountry').value = q.country; $('#fFormat').value = q.format; $('#fLabel').value = ''; $('#fArtist').value = '';
        note.textContent = `${q.style}, ${q.year}${q.country ? ', ' + q.country : ''}${q.format ? ', vinyl only' : ''}: ${fmtN(n)} release${n === 1 ? '' : 's'} on Discogs. Start digging, or shuffle again.`;
        return;
      }
    }
    note.textContent = 'Discogs had nothing for any of those. Shuffle again.';
  } catch (e) { note.textContent = e.message || 'Discogs didn’t answer. Try again.'; }
  finally { shuffling = false; btn.disabled = false; }
};
$('#nd').addEventListener('submit', e => {
  e.preventDefault();
  if (!token) { toast('Connect Discogs first'); $('#tokIn').focus(); return; }
  const v = s => $(s).value.trim();
  const q = { style: v('#fStyle'), genre: v('#fGenre'), label: v('#fLabel'), artist: v('#fArtist'), country: v('#fCountry'), format: v('#fFormat') };
  let y1 = parseInt(v('#fY1'), 10) || 0, y2 = parseInt(v('#fY2'), 10) || 0;
  if (!y1 && y2) y1 = y2;
  if (y1 && !y2) y2 = y1;
  if (y2 < y1) [y1, y2] = [y2, y1];
  if (y1 && (y1 < 1890 || y2 > 2100)) { toast('Check the years'); return; }
  if (y2 - y1 > 60) { toast('Pick up to 60 years at a time'); return; }
  if (!q.style && !q.genre && !q.label && !q.artist && !y1) { toast('Pick a style, genre, label, artist or year'); return; }
  const ids = [];
  if (y1 && y2 > y1 && $('#fSplit').checked) for (let y = y1; y <= y2; y++) ids.push(makeDig({ ...q, y1: y, y2: y }));
  else ids.push(makeDig({ ...q, y1, y2 }));
  if (ids.length > 1) toast(`Made ${ids.length} digs, one for each year`);
  drawDigs();
  openDig(ids[0]);
});
function drawDigs() {
  const list = Object.entries(D.digs).filter(([, e]) => e.v).map(([id, e]) => ({ id, g: e.v })).sort((a, b) => (b.g.used || 0) - (a.g.used || 0));
  $('#digSum').textContent = list.length ? `${list.length} dig${list.length === 1 ? '' : 's'}` : '';
  $('#digList').innerHTML = list.length ? list.map(({ id, g }) => {
    const tot = g.total || 0, pos = digPos(g), pct = tot ? Math.floor(pos / tot * 100) : 0;
    const sm = !g.plan ? 'Not started' : progressText(g) || 'Nothing on Discogs for this';
    return `<li class="dig${g.done ? ' done' : ''}" data-id="${esc(id)}">
      <p class="nm">${esc(g.name)}</p>
      <div class="acts"><button class="btn primary" type="button" data-a="open">${!g.plan || !pos ? 'Start' : g.done ? 'Open' : 'Resume'}</button><button class="btn ghost only" type="button" data-a="del" aria-label="Delete this dig"><svg viewBox="0 0 24 24"><path d="M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4L12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg></button></div>
      <div class="meter"><span style="width:${g.done ? 100 : pct}%"></span></div>
      <p class="sm">${sm}${g.kept ? ` · ${fmtN(g.kept)} kept` : ''}</p>
    </li>`;
  }).join('') : '<li class="empty-note">No digs yet. Pick a style and a year above, or tap one of the quick styles.</li>';
}
$('#digList').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'), li = e.target.closest('[data-id]');
  if (!b || !li) return;
  const id = li.dataset.id;
  if (b.dataset.a === 'open') openDig(id);
  else if (b.dataset.a === 'del') {
    const was = D.digs[id] && D.digs[id].v;
    put('digs', id, null); drawDigs();
    toast(`Deleted ${was ? was.name : 'dig'}. What you kept stays kept`, { label: 'Undo', fn: () => { put('digs', id, was); drawDigs(); } });
  }
});
$('#tokForm').addEventListener('submit', async e => {
  e.preventDefault();
  const t = $('#tokIn').value.trim();
  if (!t) return;
  await setToken(t);
});
async function setToken(t) {
  const old = token;
  token = t;
  try {
    await dget('/database/search', { q: 'test', per_page: 1 }, 'now');
    ls.set('token', t);
    $('#connect').hidden = true; $('#tokIn').value = '';
    toast('Connected to Discogs');
    return true;
  } catch (err) {
    token = old;
    toast(err.status === 401 ? 'Discogs didn’t accept that token' : err.message);
    return false;
  }
}

/* ---------- kept, later, no clips ---------- */
let pileTab = 'k', pileLimit = 100;
let counts = { k: 0, l: 0, n: 0, d: 0 };
function recount() {
  counts = { k: 0, l: 0, n: 0, d: 0 };
  for (const k in D.seen) { const v = D.seen[k].v; if (v && counts[v.x] != null) counts[v.x]++; }
}
function drawCounts() {
  $('#nKeep').textContent = counts.k ? fmtN(counts.k) : '';
  if (view === 'kept') drawPileSeg();
}
function drawPileSeg() {
  const tabs = [['k', 'Keep'], ['l', 'Later'], ['n', 'No clips']];
  $('#pileSeg').innerHTML = tabs.map(([x, n]) => `<button type="button" class="chip" data-p="${x}" aria-pressed="${pileTab === x}">${n} <span class="n">${fmtN(counts[x])}</span></button>`).join('')
    + `<span class="chip-sep"></span><span class="muted" style="align-self:center;white-space:nowrap">${fmtN(counts.d)} binned</span>`;
}
$('#pileSeg').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { pileTab = b.dataset.p; pileLimit = 100; drawPiles(); } });
function pileItems() {
  const q = nkey($('#pileQ').value);
  return Object.entries(D.seen)
    .filter(([, e]) => e.v && e.v.x === pileTab)
    .map(([k, e]) => ({ k, m: e.m, r: e.v.r || {} }))
    .filter(it => !q || nkey(`${it.r.a} ${it.r.t} ${it.r.l} ${it.r.cat}`).includes(q))
    .sort((a, b) => b.m - a.m);
}
function drawPiles() {
  drawPileSeg();
  const items = pileItems();
  $('#pileNote').textContent = {
    k: 'Records you kept. Copy the list and paste it to Claude to hunt for digital copies, or use Find digital on each one.',
    l: 'Records you weren’t sure about. They stay out of your digs until you decide.',
    n: 'Records with no video that plays here. Look them up elsewhere, then keep or bin them.',
  }[pileTab];
  $('#pile').innerHTML = items.length ? items.slice(0, pileLimit).map(({ k, r }) => {
    const meta = [r.l, r.cat, r.y && String(r.y) !== '0' ? r.y : '', r.c].filter(Boolean).join(' · ');
    const moves = [pileTab !== 'k' ? ['k', 'Keep'] : null, pileTab !== 'l' ? ['l', 'Later'] : null, ['d', 'Bin']].filter(Boolean);
    return `<li class="pitem" data-k="${esc(k)}">
      ${r.th ? `<img class="cv" src="${esc(safe(r.th))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="cv"></div>'}
      <p class="who">${esc(r.a)} <span class="t">– ${esc(r.t)}</span></p>
      <p class="meta">${esc(meta)}${r.g ? ` · <span title="Found in">${esc(r.g)}</span>` : ''}</p>
      ${r.note ? `<p class="pnote" data-a="note" title="Edit note">${esc(r.note)}</p>` : ''}
      <div class="acts">
        <button class="btn" type="button" data-a="listen">${r.v ? 'Listen' : 'Open'}</button>
        <button class="btn" type="button" data-a="digital">Find digital</button>
        ${r.u ? `<a class="btn" href="${esc(safe(r.u))}" target="_blank" rel="noopener">Discogs ↗</a>` : ''}
        ${pileTab === 'n' ? `<a class="btn" href="${esc(listenLinks(r.a, r.t)[0][1])}" target="_blank" rel="noopener">YouTube ↗</a>` : ''}
        <button class="btn ghost" type="button" data-a="note">${r.note ? 'Edit note' : 'Note'}</button>
        ${moves.map(([x, n]) => `<button class="btn ghost" type="button" data-a="mv" data-x="${x}">${n}</button>`).join('')}
      </div>
    </li>`;
  }).join('') : `<li class="empty-note">${$('#pileQ').value ? 'Nothing matches that.' : 'Nothing here yet.'}</li>`;
  $('#pileMore').hidden = items.length <= pileLimit;
}
$('#pileQ').addEventListener('input', () => { pileLimit = 100; drawPiles(); });
$('#pileMore').onclick = () => { pileLimit += 200; drawPiles(); };
$('#pile').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'), li = e.target.closest('[data-k]');
  if (!b || !li) return;
  const k = li.dataset.k, entry = val('seen', k);
  if (!entry) return;
  const r = entry.r || {};
  if (b.dataset.a === 'listen') openOne(k, r);
  else if (b.dataset.a === 'note') {
    sheet(`<h2>Note</h2><p class="muted">${esc(r.a)} – ${esc(r.t)}</p>
      <textarea id="noteIn" class="notein" maxlength="600" placeholder="Which track, where to play it, what to check…">${esc(r.note || '')}</textarea>
      <div class="row"><button class="btn primary" type="button" id="noteSave">Save note</button>${r.note ? '<button class="btn ghost" type="button" id="noteDel">Delete note</button>' : ''}<button class="btn ghost" value="close">Cancel</button></div>`);
    const done = v => {
      const cur = val('seen', k); if (!cur) return;
      const nr = { ...(cur.r || {}) };
      if (v) nr.note = v; else delete nr.note;
      put('seen', k, { ...cur, r: nr }); drawPiles(); $('#sheet').close();
    };
    $('#noteSave').onclick = () => done($('#noteIn').value.trim().slice(0, 600));
    if ($('#noteDel')) $('#noteDel').onclick = () => done('');
    setTimeout(() => { const t = $('#noteIn'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 60);
  }
  else if (b.dataset.a === 'digital') {
    sheet(`<h2>Find a digital copy</h2><p>${esc(r.a)} – ${esc(r.t)}</p>
      <div class="row">${digitalLinks(r.a, r.t).map(([n, u]) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join('')}</div>
      <div class="row"><button class="btn ghost" value="close">Close</button></div>`);
  } else if (b.dataset.a === 'mv') {
    const x = b.dataset.x, prev = entry;
    put('seen', k, x === 'd' ? { x } : { ...entry, x });
    recount(); drawCounts(); drawPiles();
    toast(x === 'k' ? 'Moved to Keep' : x === 'l' ? 'Moved to Later' : 'Binned', { label: 'Undo', fn: () => { put('seen', k, prev); recount(); drawCounts(); drawPiles(); } });
  }
});
$('#copyPile').onclick = async () => {
  const items = pileItems();
  if (!items.length) { toast('Nothing to copy'); return; }
  const head = pileTab === 'k' ? 'Records I kept while digging on Discogs. Please look for digital copies (Bandcamp, 7digital, Beatport, Qobuz):' : pileTab === 'l' ? 'Records I saved for later while digging on Discogs:' : 'Records I couldn’t hear while digging on Discogs:';
  const text = [head, '', ...items.map(({ r }) => `${r.a} – ${r.t} [${[r.l, r.cat, r.y].filter(Boolean).join(', ')}]${r.rid ? ' https://www.discogs.com/release/' + r.rid : r.u ? ' ' + r.u : ''}${r.note ? `\n  note: ${r.note.replace(/\s*\n\s*/g, ' / ')}` : ''}`)].join('\n');
  try { await navigator.clipboard.writeText(text); toast(`Copied ${fmtN(items.length)} records`); }
  catch { sheet(`<h2>Copy this list</h2><textarea readonly>${esc(text)}</textarea><div class="row"><button class="btn ghost" value="close">Close</button></div>`); }
};

/* ---------- favourites ---------- */
function digOf(kind, id) { const e = Object.values(D.digs).find(x => x.v && x.v.sig === `src:${kind}:${id}`); return e ? e.v : null; }
function favRow(f) {
  const kind = f.t === 'l' ? 'label' : 'artist', g = digOf(kind, f.id);
  const sub = g ? (g.done ? 'Dug through' : g.plan ? `${fmtN(digPos(g))} of ${fmtN(g.total)} heard` : '') : '';
  return `<li class="rrow" data-t="${f.t}" data-id="${f.id}" data-n="${esc(f.n)}"><span class="nm">★ ${esc(f.n)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>
    <button class="btn primary" type="button" data-a="dig">${g && g.plan ? 'Resume' : 'Dig'}</button>
    <a class="btn ghost" href="https://www.discogs.com/${kind}/${f.id}" target="_blank" rel="noopener">↗</a>
    <button class="btn ghost" type="button" data-a="unfav" aria-label="Remove from favourites">✕</button></li>`;
}
function drawFavs() {
  const favs = Object.values(D.fav).filter(e => e.v).sort((a, b) => b.m - a.m).map(e => e.v);
  const L = favs.filter(f => f.t === 'l'), A = favs.filter(f => f.t === 'a');
  $('#favL').innerHTML = L.length ? L.map(favRow).join('') : '<li class="empty-note">Tap ☆ next to a label on any record.</li>';
  $('#favA').innerHTML = A.length ? A.map(favRow).join('') : '<li class="empty-note">Tap ☆ next to an artist on any record.</li>';
  const here = new Set(favs.map(f => f.t + ':' + nkey(f.n)));
  const F = feedFavs().filter(h => !here.has(h.t + ':' + nkey(h.n))).sort((a, b) => (a.t === b.t ? a.n.localeCompare(b.n) : a.t === 'l' ? -1 : 1));
  $('#favFeedBox').hidden = !F.length;
  const X = Object.values(D.fav).filter(e => e.v && (e.v.t === 'xl' || e.v.t === 'xa')).sort((a, b) => b.m - a.m).map(e => e.v);
  const fh = feedHidden().length;
  $('#favX').innerHTML = (X.length ? X.map(x => `<li class="rrow" data-k="${esc(x.t + x.id)}"><span class="nm">${esc(x.n)}<small>${x.t === 'xl' ? 'Label' : 'Artist'}</small></span><button class="btn ghost" type="button" data-a="undislike">Show again</button></li>`).join('') : '<li class="empty-note">Nothing yet. Use ⋯ on a record to never see a label or artist again.</li>')
    + (fh ? `<li class="empty-note">Plus ${fmtN(fh)} hidden from the feed with “Never show me…”, which Dig leaves out too. Bring those back from Hidden in the feed’s filters.</li>` : '');
  $('#favF').innerHTML = F.map(h => `<li class="rrow" data-t="${h.t}" data-n="${esc(h.n)}"><span class="nm">★ ${esc(h.n)}<small>${h.t === 'l' ? 'Label' : 'Artist'}</small></span><button class="btn primary" type="button" data-a="libdig">Dig</button></li>`).join('');
}
$('#favX').addEventListener('click', e => {
  const b = e.target.closest('[data-a="undislike"]'), li = e.target.closest('[data-k]');
  if (!b || !li) return;
  const x = val('fav', li.dataset.k);
  put('fav', li.dataset.k, null); rebuildDislikes(); drawFavs();
  if (x) toast(`${x.n} is back in your digs`);
});
$('#favF').addEventListener('click', e => {
  const b = e.target.closest('[data-a="libdig"]'), li = e.target.closest('[data-n]');
  if (b && li) libDig(li.dataset.t, li.dataset.n);
});
function favClick(e) {
  const b = e.target.closest('[data-a]'), li = e.target.closest('[data-id]');
  if (!b || !li) return;
  const t = li.dataset.t, id = +li.dataset.id, n = li.dataset.n;
  if (b.dataset.a === 'dig') digFrom({ kind: t === 'l' ? 'label' : 'artist', id, n });
  else if (b.dataset.a === 'unfav' || b.dataset.a === 'fav') { toggleFav(t, id, n); drawFavs(); if (li.closest('#favRes')) b.textContent = isFav(t, id) ? '★' : '☆'; }
}
$('#favL').addEventListener('click', favClick);
$('#favA').addEventListener('click', favClick);
$('#favRes').addEventListener('click', favClick);
$('#favFind').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('#favQ').value.trim(), type = $('#favT').value;
  if (!q) return;
  if (!token) { toast('Connect Discogs first'); return; }
  $('#favRes').innerHTML = '<li class="empty-note"><span class="spin"></span>Searching Discogs…</li>';
  try {
    const j = await dget('/database/search', { type, q, per_page: 8 }, 'now');
    const t = type === 'label' ? 'l' : 'a';
    const res = (j && j.results) || [];
    $('#favRes').innerHTML = res.length ? res.map(r => `<li class="rrow" data-t="${t}" data-id="${r.id}" data-n="${esc(clean(r.title))}"><span class="nm">${esc(r.title)}</span>
      <button class="btn ghost" type="button" data-a="fav" aria-label="Favourite">${isFav(t, r.id) ? '★' : '☆'}</button>
      <button class="btn primary" type="button" data-a="dig">Dig</button></li>`).join('') : '<li class="empty-note">Nothing found on Discogs.</li>';
  } catch (err) { $('#favRes').innerHTML = `<li class="empty-note">${esc(err.message)}</li>`; }
});

/* ---------- lists ---------- */
$('#lsForm').addEventListener('submit', async e => {
  e.preventDefault();
  const s = $('#lsIn').value.trim();
  const m = /\/lists\/(?:[^/?#]*\/)?(\d+)/.exec(s) || /^(\d+)$/.exec(s);
  if (!m) { toast('Paste a Discogs list link, like discogs.com/lists/…/123456'); return; }
  if (!token) { toast('Connect Discogs first'); return; }
  try {
    const j = await getList(+m[1], 'now');
    if (!j) { toast('That list isn’t public or doesn’t exist'); return; }
    digFrom({ kind: 'list', id: +m[1], n: j.name || `List ${m[1]}`, user: j.user ? j.user.username : '' });
    $('#lsIn').value = '';
  } catch (err) { toast(err.message); }
});
$('#luForm').addEventListener('submit', e => { e.preventDefault(); const u = $('#luIn').value.trim(); if (u) userLists(u); });
async function userLists(u) {
  if (!token) { toast('Connect Discogs first'); return; }
  $('#luRes').innerHTML = '<li class="empty-note"><span class="spin"></span>Fetching lists…</li>';
  try {
    const j = await dget(`/users/${encodeURIComponent(u)}/lists`, { per_page: 100 }, 'now');
    const ls2 = (j && j.lists) || [];
    $('#luRes').innerHTML = ls2.length ? ls2.map(l => {
      const g = digOf('list', l.id);
      return `<li class="rrow" data-id="${l.id}" data-n="${esc(l.name)}" data-u="${esc(u)}"><span class="nm">${esc(l.name)}${l.description ? `<small>${esc(String(l.description).slice(0, 140))}</small>` : ''}${g && g.plan ? `<small>${g.done ? 'Dug through' : fmtN(digPos(g)) + ' of ' + fmtN(g.total) + ' heard'}</small>` : ''}</span>
      <button class="btn primary" type="button" data-a="dig">${g && g.plan ? 'Resume' : 'Dig'}</button></li>`;
    }).join('') : `<li class="empty-note">${j ? 'No public lists.' : 'No Discogs user by that name.'}</li>`;
  } catch (err) { $('#luRes').innerHTML = `<li class="empty-note">${esc(err.message)}</li>`; }
}
$('#luRes').addEventListener('click', e => {
  const b = e.target.closest('[data-a="dig"]'), li = e.target.closest('[data-id]');
  if (b && li) digFrom({ kind: 'list', id: +li.dataset.id, n: li.dataset.n, user: li.dataset.u });
});

/* ---------- rekordbox ---------- */
let libLimit = { l: 30, a: 30 };
const unxml = s => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => e[0] === '#'
  ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e.toLowerCase()]);
const attr = (s, name) => { const r = new RegExp('\\b' + name + '="([^"]*)"').exec(s); return r ? unxml(r[1]).trim() : ''; };
function parseRekordbox(text) {
  const A = {}, L = {};
  let n = 0, m;
  const add = (M, name) => { const k = nkey(name); if (k.length < 2) return; const e = M[k]; if (e) e[1]++; else M[k] = [name, 1]; };
  const re = /<TRACK\s([^>]*?)\/?>/g;
  while ((m = re.exec(text))) {
    const s = m[1];
    if (!/\bTrackID="/.test(s)) continue; // tracks inside playlists only carry Key=
    n++;
    new Set([...artistParts(attr(s, 'Artist')), ...artistParts(attr(s, 'Remixer'))]).forEach(p => add(A, p));
    const lb = attr(s, 'Label');
    if (lb && !GENERIC_LABEL.test(lb)) add(L, lb);
  }
  return { a: A, l: L, n };
}
$('#libFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  $('#libSum').textContent = 'Reading your collection…';
  try {
    const p = parseRekordbox(await f.text());
    if (!p.n) throw new Error('No tracks in that file. It should be the XML from File → Export Collection in xml format.');
    put('meta', 'lib', { ...p, at: Date.now(), file: f.name });
    libLoad(); libLimit = { l: 30, a: 30 }; drawLib();
    toast(`Imported ${fmtN(p.n)} tracks`);
  } catch (err) { $('#libSum').textContent = err.message; }
  e.target.value = '';
});
function drawLib() {
  if (!lib) { $('#libSum').textContent = 'Not imported yet.'; $('#libLists').hidden = true; return; }
  const when = val('meta', 'lib').at;
  $('#libSum').textContent = `${fmtN(lib.n)} tracks · ${fmtN(Object.keys(lib.a).length)} artists · ${fmtN(Object.keys(lib.l).length)} labels · imported ${new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Import again any time to refresh it.`;
  $('#libLists').hidden = false;
  const row = (t, [n, c]) => {
    const kind = t === 'l' ? 'label' : 'artist', fav = Object.values(D.fav).find(e => e.v && e.v.t === t && nkey(e.v.n) === nkey(n));
    const g = fav ? digOf(kind, fav.v.id) : null;
    return `<li class="rrow" data-t="${t}" data-n="${esc(n)}"><span class="nm">${fav ? '★ ' : ''}${esc(n)}<small>${fmtN(c)} track${c === 1 ? '' : 's'} in rekordbox${g && g.plan ? ` · ${g.done ? 'dug through' : fmtN(digPos(g)) + ' of ' + fmtN(g.total) + ' heard'}` : ''}</small></span>
      <button class="btn primary" type="button" data-a="libdig">Dig</button></li>`;
  };
  const top = (M, t) => Object.values(M).sort((a, b) => b[1] - a[1]).slice(0, libLimit[t]).map(x => row(t, x)).join('');
  $('#libL').innerHTML = top(lib.l, 'l') || '<li class="empty-note">No labels filled in on your tracks.</li>';
  $('#libA').innerHTML = top(lib.a, 'a');
  $('#libLMore').hidden = Object.keys(lib.l).length <= libLimit.l;
  $('#libAMore').hidden = Object.keys(lib.a).length <= libLimit.a;
}
$('#libLMore').onclick = () => { libLimit.l += 50; drawLib(); };
$('#libAMore').onclick = () => { libLimit.a += 50; drawLib(); };
async function libDig(t, name) {
  if (!token) { toast('Connect Discogs first'); return; }
  toast(`Looking up ${name} on Discogs…`);
  try {
    const j = await dget('/database/search', { type: t === 'l' ? 'label' : 'artist', q: name, per_page: 10 }, 'now');
    const res = (j && j.results) || [];
    const best = res.find(r => nkey(clean(r.title)) === nkey(name)) || res[0];
    if (!best) { toast(`Couldn’t find ${name} on Discogs`); return; }
    digFrom({ kind: t === 'l' ? 'label' : 'artist', id: best.id, n: clean(best.title) });
  } catch (err) { toast(err.message); }
}
['#libL', '#libA'].forEach(s => $(s).addEventListener('click', e => {
  const b = e.target.closest('[data-a="libdig"]'), li = e.target.closest('[data-n]');
  if (b && li) libDig(li.dataset.t, li.dataset.n);
}));

/* ---------- sync (uses the code set up in Crate's Sync) ---------- */
const syncCode = () => { try { const s = JSON.parse(localStorage.getItem('crate.sync') || 'null'); return s && s.code ? s.code : ''; } catch { return ''; } };
let sy = ls.get('sync', { code: '', since: 0, dirty: {} });
let syBusy = false, syAgain = false, syTimer = 0, syErr = '', syAt = 0;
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
  const upload = SyncGate.may('dig', why);
  if (why === 'leave' && !(upload && isDirty())) return;
  syBusy = true;
  if (sy.code !== code) { // first time on this code: send everything
    sy = { code, since: 0, dirty: {} };
    NAMES.forEach(n => { sy.dirty[n] = {}; Object.keys(D[n]).forEach(k => { sy.dirty[n][k] = 1; }); });
  }
  const changes = {}, sent = {};
  if (upload) NAMES.forEach(n => {
    for (const k in (sy.dirty[n] || {})) {
      const e = D[n][k];
      if (!e) { delete sy.dirty[n][k]; continue; }
      (changes[n] ||= {})[k] = { m: e.m, v: e.v };
      (sent[n] ||= {})[k] = e.m;
    }
  });
  const body = JSON.stringify({ code, since: sy.since || 0, changes });
  const uploading = upload && Object.keys(changes).length > 0;
  if (uploading) SyncGate.tried('dig');
  else if (isDirty()) uploadLater();
  try {
    const res = await fetch('api/digsync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: why === 'leave' && new Blob([body]).size < 60000 });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `The server answered ${res.status}`);
    for (const n in sent) for (const k in sent[n]) if (D[n][k] && D[n][k].m === sent[n][k]) delete sy.dirty[n][k];
    const touched = new Set();
    NAMES.forEach(n => {
      for (const [k, e] of Object.entries((j.changes && j.changes[n]) || {})) {
        const cur = D[n][k];
        if (run && n === 'digs' && k === run.id) continue; // the dig on screen is the newest version
        if (!cur || e.m > cur.m) { D[n][k] = e; touched.add(n); }
      }
    });
    sy.since = j.seq || sy.since;
    syErr = ''; syAt = Date.now();
    touched.forEach(n => save(n));
    if (touched.size) {
      if (touched.has('meta')) libLoad();
      if (touched.has('fav')) { rebuildFavs(); rebuildDislikes(); }
      if (touched.has('seen')) rebuildSigs();
      recount(); drawCounts(); drawDigs();
      if (view === 'kept') drawPiles(); else if (view === 'favs') drawFavs(); else if (view === 'rekordbox') drawLib();
    }
  } catch (e) {
    syErr = e instanceof TypeError ? 'No connection' : String(e.message || e);
  } finally {
    ls.set('sync', sy);
    syBusy = false;
    if (isDirty()) uploadLater();
    if (syAgain) { const w = syAgain; syAgain = false; setTimeout(() => runSync(w), 500); }
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') scheduleSync(300);
  else { flush(); saveDig(true); runSync('leave'); }
});
window.addEventListener('pagehide', () => { saveDig(true); flush(); });

/* ---------- settings, sheet, toast, views ---------- */
function syncLine() {
  if (!syncCode()) return 'Turn on Sync in the Crate tab and your digs, piles and favourites follow you between devices too.';
  if (syErr) return `Sync problem: ${syErr}`;
  if (!syAt) return 'Syncing with the same code as the rest of the app.';
  const m = Math.round((Date.now() - syAt) / 60000);
  return m < 1 ? 'Synced just now.' : `Synced ${m} min ago.`;
}
function settingsSheet() {
  const ck = b => (b ? 'checked' : '');
  sheet(`<h2>Dig settings</h2>
    <h3 class="sheet-sub">Discogs</h3>
    <p class="muted">${token ? 'Connected with your token.' : 'Not connected yet.'} Get a token at <a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener">discogs.com/settings/developers</a>.</p>
    <div class="row"><input id="sTok" class="field" type="password" placeholder="Paste a new token" autocomplete="off" spellcheck="false"><button class="btn" type="button" id="sTokSave">Save</button></div>
    <h3 class="sheet-sub">Digging</h3>
    <label class="check"><input type="checkbox" id="sSkip" ${ck(prefs.skip)}> Skip records with no playable video (they go to No clips)</label>
    <label class="check"><input type="checkbox" id="sMaster" ${ck(prefs.master)}> One card per record, not per pressing (hides represses and other versions)</label>
    <label class="check"><input type="checkbox" id="sAuto" ${ck(prefs.auto)}> Play each record as it comes up</label>
    <label class="check"><input type="checkbox" id="sLib" ${ck(prefs.libFirst)}> Put records by artists and labels from your rekordbox first</label>
    <label class="check">Start each video at <select id="sStart" class="field small">
      <option value="0">the beginning</option><option value="30">0:30</option><option value="60">1:00</option><option value="q">a quarter of the way in</option></select></label>
    <h3 class="sheet-sub">Sync</h3>
    <p class="muted" id="sSyncLine">${esc(syncLine())}</p>
    ${syncCode() ? '<div class="row"><button class="btn" type="button" id="sSync">Sync now</button></div>' : ''}
    <div class="row"><button class="btn ghost" value="close">Close</button></div>`);
  $('#sStart').value = prefs.start;
  const bind = (id, key) => { $(id).onchange = e => { prefs[key] = e.target.checked; savePrefs(); }; };
  bind('#sSkip', 'skip'); bind('#sMaster', 'master'); bind('#sAuto', 'auto'); bind('#sLib', 'libFirst');
  $('#sStart').onchange = e => { prefs.start = e.target.value; savePrefs(); };
  $('#sTokSave').onclick = async () => { const t = $('#sTok').value.trim(); if (t && await setToken(t)) $('#sheet').close(); };
  const s = $('#sSync');
  if (s) s.onclick = async () => { $('#sSyncLine').textContent = 'Syncing…'; await runSync('now'); $('#sSyncLine').textContent = syncLine(); };
}
$('#setBtn').onclick = settingsSheet;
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
const VIEWS = { dig: '#vDig', kept: '#vKept', favs: '#vFavs', lists: '#vLists', rekordbox: '#vRekordbox' };
function showView(v) {
  if (!VIEWS[v]) v = 'dig';
  const changed = v !== view;
  view = v;
  for (const [k, s] of Object.entries(VIEWS)) $(s).hidden = k !== v;
  document.querySelectorAll('#sub [data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  if (v === 'dig') { $('#home').hidden = !!run; $('#run').hidden = !run; if (!run) drawDigs(); }
  if (v === 'kept') drawPiles();
  if (v === 'favs') { rebuildFavs(); rebuildDislikes(); drawFavs(); }
  if (v === 'rekordbox') drawLib();
  drawVerdict();
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
  if (changed) window.scrollTo({ top: 0 });
}
document.querySelectorAll('#sub [data-v]').forEach(b => { b.onclick = () => showView(b.dataset.v); });
window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

async function init() {
  const got = await Promise.all(NAMES.map(n => idb.get(n)));
  NAMES.forEach((n, i) => { if (got[i] && typeof got[i] === 'object') D[n] = got[i]; });
  libLoad(); rebuildFavs(); rebuildDislikes(); rebuildSigs(); recount(); drawCounts();
  $('#connect').hidden = !!token;
  showView(location.hash.slice(1) || 'dig');
  let open = null;
  try { open = sessionStorage.getItem('dig.open'); } catch { /* blocked */ }
  if (open && view === 'dig' && token && D.digs[open] && D.digs[open].v) openDig(open); // back where you were after a refresh
  if (syncCode()) scheduleSync(300);
}
init();
}
