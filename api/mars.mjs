// Perseverance's newest raw images (NASA/JPL mars.nasa.gov feed), passed through for "Today on Mars": browsers
// cannot read the feed directly. Cached at the edge for 30 minutes; nothing about the visitor is stored.
const FEED = 'https://mars.nasa.gov/rss/api/?feed=raw_images&category=mars2020&feedtype=json&num=24&order=sol+desc&extended=sample_type::full,';

export async function GET() {
  try {
    const r = await fetch(FEED, { signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Oman Analog Explorer (Today on Mars)' } });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    const images = (j.images ?? []).map((i) => ({
      imageid: i.imageid, sol: i.sol, camera: { instrument: i.camera?.instrument }, image_files: i.image_files,
      date_taken_utc: i.date_taken_utc, link: i.link, credit: i.credit, sample_type: i.sample_type,
    }));
    return new Response(JSON.stringify({ images }), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400' } });
  } catch {
    return new Response(JSON.stringify({ error: 'unavailable' }), { status: 502, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
}
