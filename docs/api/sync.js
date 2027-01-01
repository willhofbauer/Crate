/* Keeps a crate the same across devices. Each device posts everything it has (with a time for
   each change); this merges it with what's stored, newest change winning, and sends the result back.
   Stored privately in Vercel Blob under a hash of the sync code, so the code itself is never kept. */
import { createHash } from 'node:crypto';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

const CODE = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const NAMES = ['crate', 'skipped', 'hidden', 'heard', 'favs'];
const KEEP_DELETED = 90 * 864e5;
const KEEP_HEARD = 150 * 864e5;
const MAX_BYTES = 3_000_000;

function cleanSide(doc, n) {
  const side = doc && typeof doc === 'object' ? doc[n] : null;
  return side && typeof side === 'object' && !Array.isArray(side) ? side : {};
}

export function merge(stored, incoming, now = Date.now()) {
  const out = { v: 1 };
  for (const n of NAMES) {
    const a = cleanSide(stored, n), b = cleanSide(incoming, n), m = {};
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (k.length > 400) continue;
      const x = a[k], y = b[k];
      const ok = e => e && typeof e === 'object' && typeof e.m === 'number' && 'v' in e;
      const pick = !ok(x) ? (ok(y) ? y : null) : !ok(y) ? x : (y.m > x.m ? y : x);
      if (!pick) continue;
      if (pick.v === null && now - pick.m > KEEP_DELETED) continue;
      if (n === 'heard' && now - pick.m > KEEP_HEARD) continue;
      m[k] = { m: pick.m, v: pick.v };
    }
    out[n] = m;
  }
  return out;
}

/* is there anything in the merged version that isn't stored yet? (dropping old entries can wait) */
function same(stored, merged) {
  return NAMES.every(n => { const a = cleanSide(stored, n); return Object.entries(merged[n]).every(([k, e]) => a[k] && a[k].m === e.m); });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const code = String(body?.code || '').toUpperCase();
  if (!CODE.test(code)) return res.status(400).json({ error: 'That sync code isn’t right' });
  const sent = JSON.stringify(body.doc || {});
  if (sent.length > MAX_BYTES) return res.status(413).json({ error: 'Too much to sync' });
  const path = `crate-sync/${createHash('sha256').update('crate-sync:' + code).digest('hex')}.json`;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      let stored = null, etag = null, storedText = '';
      const got = await get(path, { access: 'private', useCache: false }).catch(e => (e?.name === 'BlobNotFoundError' ? null : Promise.reject(e)));
      if (got && got.statusCode === 200 && got.stream) {
        storedText = await new Response(got.stream).text();
        try { stored = JSON.parse(storedText); } catch { stored = null; }
        etag = got.blob.etag;
      }
      const merged = merge(stored, body.doc);
      const text = JSON.stringify(merged);
      if (body.save === false) return res.status(200).json({ doc: merged, changed: false, pending: !same(stored, merged) }); // just looking: an upload counts towards Vercel's free allowance
      if (text === storedText) return res.status(200).json({ doc: merged, changed: false });
      try {
        await put(path, text, {
          access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60,
          ...(etag ? { ifMatch: etag } : { allowOverwrite: true }),
        });
        return res.status(200).json({ doc: merged, changed: true });
      } catch (e) {
        if (e instanceof BlobPreconditionFailedError || e?.name === 'BlobPreconditionFailedError') continue; // another device wrote first: merge again
        throw e;
      }
    }
    return res.status(409).json({ error: 'Busy, try again' });
  } catch (e) {
    const msg = String(e?.message || e);
    if (/credentials|BLOB_READ_WRITE_TOKEN|BLOB_STORE_ID|store.*not found/i.test(msg)) {
      return res.status(503).json({ error: 'Sync storage isn’t connected yet', setup: true });
    }
    if (/suspended|limit|quota|too many|\b(402|403|429)\b/i.test(`${e?.name} ${msg}`)) {
      return res.status(503).json({ error: 'Sync is paused, most likely because Vercel’s free allowance is used up. Everything is still saved on this device', paused: true });
    }
    console.error(e);
    return res.status(500).json({ error: 'Sync failed on the server' });
  }
}
