/**
 * Live NASA feeds for the "NASA live" page and VEX's news: natural events from EONET (Earth Observatory Natural
 * Event Tracker, https://eonet.gsfc.nasa.gov) around Oman, and Perseverance's latest raw images (mars.nasa.gov).
 * Both are public, keyless and allow browsers to read them. Pure helpers here, tested in nasaLive.test.ts.
 */
export const EONET_URL = 'https://eonet.gsfc.nasa.gov/api/v3/events?bbox=35,35,75,5&days=60&status=all';
export const MARS_URL = 'https://mars.nasa.gov/rss/api/?feed=raw_images&category=mars2020&feedtype=json&num=40&order=sol+desc&extended=sample_type::full,';
export const MUSCAT: [number, number] = [23.588, 58.383];

export interface EonetEvent { id: string; title: string; categories: { id: string; title: string }[]; link: string; geometry: { date: string; type: string; coordinates: unknown }[] }
export interface NearEvent { id: string; title: string; cat: string; date: string; lat: number; lon: number; km: number; link: string }

const ICON: Record<string, string> = { wildfires: '🔥', dustHaze: '🌫️', severeStorms: '🌀', floods: '🌊', volcanoes: '🌋', drought: '☀️', earthquakes: '🌐', landslides: '⛰️', seaLakeIce: '🧊', tempExtremes: '🌡️', snow: '❄️', waterColor: '🟢', manmade: '🏭' };
export const eventIcon = (cat: string) => ICON[cat] ?? '🛰️';

export function kmBetween(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** A representative [lon, lat] of a GeoJSON point or polygon (its first vertex is enough at this scale). */
function lonLatOf(c: unknown): [number, number] | null {
  let v = c;
  while (Array.isArray(v) && Array.isArray(v[0])) v = v[0];
  return Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : null;
}

/** The latest position of each event, nearest-first within the newest week, then by date. One row per title. */
export function nearEvents(events: EonetEvent[], home: [number, number] = MUSCAT, max = 8): NearEvent[] {
  const rows: NearEvent[] = [];
  const seen = new Set<string>();
  for (const e of events) {
    const g = [...e.geometry].sort((a, b) => b.date.localeCompare(a.date))[0];
    const ll = g && lonLatOf(g.coordinates);
    if (!ll) continue;
    const key = e.title.replace(/\s+\d+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ id: e.id, title: e.title.replace(/\s+\d{5,}$/, ''), cat: e.categories[0]?.id ?? 'other', date: g.date, lat: ll[1], lon: ll[0], km: kmBetween(home, [ll[1], ll[0]]), link: e.link });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, max);
}

export interface MarsImage { id: string; sol: number; camera: string; url: string; thumb: string; date: string; link: string; credit: string }
interface RawImage { imageid: string; sol: number; camera: { instrument: string }; image_files: { medium?: string; small?: string; large?: string }; date_taken_utc: string; link: string; credit: string; sample_type?: string }

const NICE = /NAVCAM|MCZ|FRONT_HAZCAM|REAR_HAZCAM|SUPERCAM/;
/** The newest full-frame pictures of the ground (navigation, Mastcam-Z, hazard cameras), not the sky or calibration. */
export function pickMars(images: RawImage[], n = 4): MarsImage[] {
  const per: Record<string, number> = {};
  return images
    .filter((i) => NICE.test(i.camera?.instrument ?? '') && (i.image_files?.medium || i.image_files?.large) && (i.sample_type ?? 'Full') === 'Full')
    .filter((i) => { const c = cameraName(i.camera.instrument); per[c] = (per[c] ?? 0) + 1; return per[c] <= 2; }) // a mix of cameras
    .slice(0, n)
    .map((i) => ({ id: i.imageid, sol: i.sol, camera: i.camera.instrument, url: i.image_files.large ?? i.image_files.medium!, thumb: i.image_files.small ?? i.image_files.medium!, date: i.date_taken_utc, link: i.link, credit: i.credit }));
}

/** Camera names in plain words. */
export function cameraName(id: string): string {
  if (id.startsWith('NAVCAM')) return 'Navcam';
  if (id.startsWith('MCZ')) return 'Mastcam-Z';
  if (id.includes('HAZCAM')) return 'Hazcam';
  if (id.startsWith('SUPERCAM')) return 'SuperCam';
  return id;
}

/** Perseverance's feed through /api/mars (browsers may not read mars.nasa.gov directly), then straight as a fallback. */
export async function loadMars(): Promise<MarsImage[]> {
  for (const u of ['/api/mars', MARS_URL]) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(9000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (Array.isArray(j.images)) return pickMars(j.images);
    } catch { /* next */ }
  }
  throw new Error('mars feed unavailable');
}
