/* Fallback route to the Discogs API for the Dig tab. The page normally talks to Discogs straight
   from your browser (so the rate limit is counted against your own connection); if a browser
   refuses that, it comes through here instead. Only read-only database paths are passed on.
   The token comes from the page (your own, pasted in Dig's settings) or DISCOGS_TOKEN on Vercel. */
const ALLOWED = /^\/(database\/search|releases\/\d+|masters\/\d+|labels\/\d+(\/releases)?|artists\/\d+(\/releases)?|lists\/\d+|users\/[A-Za-z0-9._-]{1,64}\/lists)$/;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ message: 'Use GET' });
  const raw = String((req.query && req.query.p) || '');
  let url;
  try { url = new URL(raw, 'https://api.discogs.com'); } catch { return res.status(400).json({ message: 'Bad path' }); }
  if (url.origin !== 'https://api.discogs.com' || !ALLOWED.test(url.pathname)) return res.status(400).json({ message: 'That path isn’t allowed' });
  url.searchParams.delete('token');
  const token = String(req.headers['x-discogs-token'] || process.env.DISCOGS_TOKEN || '').trim();
  const headers = { 'User-Agent': 'CrateDig/1.0 +https://crate-wh.vercel.app', Accept: 'application/vnd.discogs.v2.discogs+json' };
  if (token) headers.Authorization = `Discogs token=${token}`;
  try {
    const r = await fetch(url, { headers });
    for (const h of ['x-discogs-ratelimit', 'x-discogs-ratelimit-remaining', 'x-discogs-ratelimit-used', 'retry-after']) {
      const v = r.headers.get(h); if (v) res.setHeader(h, v);
    }
    res.setHeader('Access-Control-Expose-Headers', 'x-discogs-ratelimit-remaining, retry-after');
    const text = await r.text();
    res.status(r.status).setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.send(text || '{}');
  } catch (e) {
    console.error(e);
    return res.status(502).json({ message: 'Couldn’t reach Discogs' });
  }
}
