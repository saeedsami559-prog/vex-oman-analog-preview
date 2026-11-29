// Resolve a Google Maps short link (maps.app.goo.gl/…) to the long link that holds the coordinates.
// Only Google hosts are followed, at most 5 redirects; nothing is stored. Vercel Function.

import { allowedShort, rateLimit } from './_lib/vex.mjs';

const hits = new Map();
const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function GET(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (!rateLimit(hits, ip, Date.now(), { limit: 20, windowMs: 60_000 }).ok) return json(429, { error: 'rate_limited' });
  let url = new URL(request.url).searchParams.get('u') || '';
  if (!allowedShort(url)) return json(400, { error: 'not_allowed' });
  try {
    for (let i = 0; i < 5; i++) {
      const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'Mozilla/5.0 (VEX link resolver)' } });
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        const next = new URL(loc, url).toString();
        // stop as soon as we leave the shortener: the long link holds the coordinates, no need to load the map page
        if (!/^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/.test(new URL(next).hostname)) return json(200, { url: next });
        url = next;
        continue;
      }
      return json(200, { url });
    }
    return json(200, { url });
  } catch {
    return json(502, { error: 'network' });
  }
}
