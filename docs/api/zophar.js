/* The tracks of one game on Zophar's Domain, for the Games tab: read from the game's page when it
   comes up in the app, and kept in Vercel's cache for a month so each page is fetched rarely.
   Only game pages in Zophar's music sections; only audio and cover addresses on fi.zophar.net. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const text = h => String(h || '').replace(/<[^>]*>/g, ' ')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e.toLowerCase()] ?? m))
  .replace(/\s+/g, ' ').trim();
const fi = u => (/^https:\/\/fi\.zophar\.net\/[^"'<>\s]+$/.test(u) ? u : '');

export function parseGame(html) {
  const tracks = [];
  for (const m of html.matchAll(/<tr[^>]*\btrackrow\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = m[1];
    const u = fi((row.match(/href="([^"]+\.mp3)"/i) || [])[1] || '');
    if (!u) continue;
    tracks.push({
      no: text((row.match(/<td[^>]*class="number"[^>]*>([\s\S]*?)<\/td>/i) || [])[1]).replace(/\.$/, ''),
      n: text((row.match(/<td[^>]*class="name"[^>]*>([\s\S]*?)<\/td>/i) || [])[1]),
      d: text((row.match(/<td[^>]*class="length"[^>]*>([\s\S]*?)<\/td>/i) || [])[1]),
      u,
    });
  }
  const info = {};
  for (const m of html.matchAll(/<span[^>]*class="infoname"[^>]*>([\s\S]*?)<\/span>\s*<span[^>]*class="infodata"[^>]*>([\s\S]*?)<\/span>/gi)) {
    const k = text(m[1]).replace(/:$/, '').toLowerCase();
    if (k) info[k] = text(m[2]);
  }
  const title = text((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]).replace(/\s+-\s+[^-]+?\s+Music\s+-\s+Zophar.*$/i, '');
  const cover = fi((html.match(/src="(https:\/\/fi\.zophar\.net\/soundcovers\/[^"]+)"/i) || [])[1] || '');
  const zips = [];
  for (const m of html.matchAll(/<a[^>]*href="(https:\/\/fi\.zophar\.net\/soundfiles\/[^"]+\.zip)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const u = fi(m[1]);
    if (u) zips.push({ label: text(m[2]), u });
  }
  return { t: title, info, cover, zips, tracks };
}

export default async function handler(req, res) {
  const s = String((req.query && req.query.s) || ''), g = String((req.query && req.query.g) || '');
  if (!SLUG.test(s) || !SLUG.test(g)) { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ error: 'Bad game' }); }
  try {
    const r = await fetch(`https://www.zophar.net/music/${s}/${g}`, { headers: { 'User-Agent': 'CrateGames/1.0 (+https://crate-wh.vercel.app)', Accept: 'text/html' } });
    if (r.status === 404) { res.setHeader('Cache-Control', 'public, s-maxage=86400'); return res.status(404).json({ error: 'Not on Zophar any more' }); }
    if (!r.ok) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: `Zophar answered ${r.status}` }); }
    const out = parseGame(await r.text());
    res.setHeader('Cache-Control', out.tracks.length ? 'public, s-maxage=2592000, stale-while-revalidate=604800' : 'public, s-maxage=3600');
    return res.status(200).json({ s, g, ...out });
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Couldn’t reach Zophar' });
  }
}
