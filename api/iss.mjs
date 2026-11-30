// The International Space Station's current two-line elements, for "Spot the Station". CelesTrak first (the
// reference source), then ARISS and wheretheiss.at as fallbacks. Cached at the edge for an hour (the TLE changes
// a few times a day); nothing about the visitor is stored. Vercel Function.

const SOURCES = [
  { name: 'CelesTrak', url: 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE', kind: 'tle' },
  { name: 'ARISS', url: 'https://live.ariss.org/iss.txt', kind: 'tle' },
  { name: 'wheretheiss.at', url: 'https://api.wheretheiss.at/v1/satellites/25544/tles', kind: 'json' },
];
const ok = (l1, l2) => /^1 25544U/.test(l1 || '') && /^2 25544 /.test(l2 || '');

export async function GET() {
  for (const s of SOURCES) {
    try {
      const r = await fetch(s.url, { signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'Oman Analog Explorer (ISS pass predictions)' } });
      if (!r.ok) continue;
      let l1, l2;
      if (s.kind === 'json') { const j = await r.json(); l1 = j.line1; l2 = j.line2; }
      else { const lines = (await r.text()).split(/\r?\n/).map((x) => x.trim()).filter(Boolean); l1 = lines.find((x) => x.startsWith('1 25544')); l2 = lines.find((x) => x.startsWith('2 25544')); }
      if (!ok(l1, l2)) continue;
      return new Response(JSON.stringify({ source: s.name, line1: l1, line2: l2, fetched: new Date().toISOString() }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400' },
      });
    } catch { /* try the next source */ }
  }
  return new Response(JSON.stringify({ error: 'unavailable' }), { status: 502, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}
