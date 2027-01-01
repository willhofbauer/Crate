/* Keeps Dig the same across devices, using the same sync code as the rest of Crate.
   Each device sends only what changed since it last synced. Every entry carries the time it was
   changed (newest wins) and the server stamps it with a running number, so a device asks for
   "everything after number N" and never misses a change because of a wrong clock.
   Stored privately in Vercel Blob under a hash of the sync code. */
import { createHash } from 'node:crypto';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

const CODE = /^[0-9A-HJKMNP-TV-Z]{16}$/;
export const NAMES = ['seen', 'fav', 'digs', 'meta'];
/* each part of the app syncs its own space (a separate file), so the Games tab doesn't download Dig's piles */
const SPACES = { dig: { names: NAMES, dir: 'dig-sync' }, games: { names: ['gseen', 'gfav'], dir: 'games-sync' } };
const MAX_IN = 4_000_000;

export function merge(stored, changes, names = NAMES) {
  const doc = stored && typeof stored === 'object' ? stored : {};
  const out = { v: 1, seq: Number.isFinite(doc.seq) ? doc.seq : 0 };
  for (const n of names) out[n] = doc[n] && typeof doc[n] === 'object' && !Array.isArray(doc[n]) ? doc[n] : {};
  const seq = out.seq + 1;
  let changed = false;
  for (const n of names) {
    const side = changes && changes[n];
    if (!side || typeof side !== 'object' || Array.isArray(side)) continue;
    for (const k of Object.keys(side)) {
      if (k.length > 200) continue;
      const e = side[k];
      if (!e || typeof e !== 'object' || typeof e.m !== 'number' || !('v' in e)) continue;
      const cur = out[n][k];
      if (cur && cur.m >= e.m) continue;
      out[n][k] = { m: e.m, v: e.v, s: seq };
      changed = true;
    }
  }
  if (changed) out.seq = seq;
  return { doc: out, changed };
}

export function after(doc, since, names = NAMES) {
  const res = {};
  for (const n of names) {
    const m = {};
    for (const [k, e] of Object.entries((doc && doc[n]) || {})) if (e && e.s > since) m[k] = { m: e.m, v: e.v };
    res[n] = m;
  }
  return res;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const code = String((body && body.code) || '').toUpperCase();
  if (!CODE.test(code)) return res.status(400).json({ error: 'That sync code isn’t right' });
  if (JSON.stringify(body.changes || {}).length > MAX_IN) return res.status(413).json({ error: 'Too much to sync at once' });
  const since = Number.isFinite(body.since) ? body.since : 0;
  const sp = SPACES[body.space] || SPACES.dig;
  const path = `${sp.dir}/${createHash('sha256').update(sp.dir + ':' + code).digest('hex')}.json`;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      let stored = null, etag = null;
      const got = await get(path, { access: 'private', useCache: false }).catch(e => (e?.name === 'BlobNotFoundError' ? null : Promise.reject(e)));
      if (got && got.statusCode === 200 && got.stream) {
        try { stored = JSON.parse(await new Response(got.stream).text()); } catch { stored = null; }
        etag = got.blob.etag;
      }
      const { doc, changed } = merge(stored, body.changes, sp.names);
      if (changed) {
        try {
          await put(path, JSON.stringify(doc), {
            access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60,
            ...(etag ? { ifMatch: etag } : { allowOverwrite: true }),
          });
        } catch (e) {
          if (e instanceof BlobPreconditionFailedError || e?.name === 'BlobPreconditionFailedError') continue;
          throw e;
        }
      }
      return res.status(200).json({ seq: doc.seq, changes: after(doc, since, sp.names) });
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
