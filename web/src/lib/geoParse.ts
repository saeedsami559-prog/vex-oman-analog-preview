/**
 * Read a location from what people paste: coordinates in decimal or degrees-minutes-seconds, a geo: URI,
 * or a Google Maps link in any of its common shapes. Short links (maps.app.goo.gl, goo.gl/maps) hold no
 * coordinates; they are flagged so the page can resolve them through /api/resolve.
 */
export type GeoParse =
  | { kind: 'point'; lat: number; lon: number }
  | { kind: 'short'; url: string }
  | { kind: 'none' };

const ok = (lat: number, lon: number) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';

/** Degrees, minutes, seconds with N/S/E/W, e.g. 23°35'12.3"N 58°24'05.1"E. */
function dms(t: string): [number, number] | null {
  const re = /(\d{1,3})\s*°\s*(\d{1,2})?\s*['′]?\s*(\d{1,2}(?:\.\d+)?)?\s*["″]?\s*([NSEW])/gi;
  const parts: { v: number; h: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) parts.push({ v: Number(m[1]) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600, h: m[4].toUpperCase() });
  const la = parts.find((p) => p.h === 'N' || p.h === 'S');
  const lo = parts.find((p) => p.h === 'E' || p.h === 'W');
  if (!la || !lo) return null;
  return [la.h === 'S' ? -la.v : la.v, lo.h === 'W' ? -lo.v : lo.v];
}

export function parseLocation(text: string): GeoParse {
  const t = decodeURIComponent(text.trim().replace(/\+/g, ' '));
  if (!t) return { kind: 'none' };
  if (/^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(t)) return { kind: 'short', url: t.startsWith('http') ? t : `https://${t}` };
  const tries: RegExp[] = [
    new RegExp(`!3d${NUM}!4d${NUM}`), // the pin of a place link (more exact than the camera's @)
    new RegExp(`[?&](?:q|query|ll|sll|center|destination|daddr|viewpoint)=(?:loc:)?\\s*${NUM}\\s*,\\s*${NUM}`),
    new RegExp(`/(?:place|search|dir)/(?:[^/]*/)?${NUM}\\s*,\\s*${NUM}`),
    new RegExp(`@${NUM},\\s*${NUM}`),
    new RegExp(`^geo:${NUM},${NUM}`, 'i'),
  ];
  for (const re of tries) {
    const m = t.match(re);
    if (m && ok(Number(m[1]), Number(m[2]))) return { kind: 'point', lat: Number(m[1]), lon: Number(m[2]) };
  }
  const d = dms(t);
  if (d && ok(d[0], d[1])) return { kind: 'point', lat: d[0], lon: d[1] };
  // plain "23.62, 57.56", "23.62 57.56", also with Arabic comma
  const m = t.match(/(-?\d{1,2}\.\d+)\s*[,،\s]\s*(-?\d{1,3}\.\d+)/);
  if (m && ok(Number(m[1]), Number(m[2]))) return { kind: 'point', lat: Number(m[1]), lon: Number(m[2]) };
  return { kind: 'none' };
}
