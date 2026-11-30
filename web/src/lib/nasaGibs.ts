/**
 * Live NASA imagery from GIBS (Global Imagery Browse Services, https://gibs.earthdata.nasa.gov), free and with no
 * key: today's MODIS Terra true colour, GPM IMERG daily rain, VIIRS Black Marble night lights (2016) and the
 * Landsat WELD/GLS annual true-colour mosaics (1985-2000) for the time machine. Layer names, tile matrix sets
 * and dates were checked against the GIBS WMTS capabilities. Tested in nasaGibs.test.ts.
 */
import { IMERG_CLASSES } from './imergColors';

export const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';

export type NasaMode = 'off' | 'today' | 'rain' | 'lights' | 'past';
export interface GibsLayer { id: string; tms: string; ext: 'jpg' | 'png'; maxNative: number; credit: string }

export const LAYERS: Record<Exclude<NasaMode, 'off'>, GibsLayer> = {
  today: { id: 'MODIS_Terra_CorrectedReflectance_TrueColor', tms: 'GoogleMapsCompatible_Level9', ext: 'jpg', maxNative: 9, credit: 'NASA GIBS · MODIS Terra (250 m)' },
  rain: { id: 'IMERG_Precipitation_Rate', tms: 'GoogleMapsCompatible_Level6', ext: 'png', maxNative: 6, credit: 'NASA GIBS · GPM IMERG daily rain (~10 km)' },
  lights: { id: 'VIIRS_Black_Marble', tms: 'GoogleMapsCompatible_Level8', ext: 'png', maxNative: 8, credit: 'NASA GIBS · VIIRS Black Marble 2016 (500 m)' },
  past: { id: 'Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual', tms: 'GoogleMapsCompatible_Level12', ext: 'jpg', maxNative: 12, credit: 'NASA GIBS · Landsat WELD/GLS annual (30 m)' },
};
/** Years of the Landsat annual mosaics available in GIBS (time stamp YYYY-12-01). */
export const PAST_YEARS = [1985, 1990, 1995, 2000];

export function tileUrl(l: GibsLayer, time: string): string {
  return `${GIBS}/${l.id}/default/${time}/${l.tms}/{z}/{y}/{x}.${l.ext}`;
}

/** A UTC day as YYYY-MM-DD, `daysAgo` before `now`. */
export function isoDay(daysAgo: number, now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - daysAgo * 86400000);
  return d.toISOString().slice(0, 10);
}

/** Web-Mercator tile holding (lat, lon) at zoom z, and the pixel inside the 256 px tile. */
export function tileOf(lat: number, lon: number, z: number) {
  const n = 2 ** z;
  const fx = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const x = Math.floor(fx), y = Math.floor(fy);
  return { x, y, px: Math.min(255, Math.floor((fx - x) * 256)), py: Math.min(255, Math.floor((fy - y) * 256)) };
}

/** Rain rate (mm/h) of an IMERG pixel by its colour class; 0 for no rain or no data (transparent). */
export function rateFromRgba(r: number, g: number, b: number, a: number): number {
  if (a < 128) return 0;
  let best = 0, bd = Infinity;
  for (const [cr, cg, cb, lo] of IMERG_CLASSES) {
    const d = (cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2;
    if (d < bd) { bd = d; best = lo; }
  }
  return bd <= 300 ? best : 0;
}

/**
 * The most recent day in the last `days` with IMERG rain at (lat, lon), or null. `pixel` returns the RGBA of
 * the point on a given day's tile (fetched by the caller). Looks at each day's pixel and the 8 around it
 * (~10 km pixels), so a storm over the wadi's catchment counts.
 */
export async function lastRain(lat: number, lon: number, pixel: (day: string, t: ReturnType<typeof tileOf>) => Promise<Uint8ClampedArray | null>, days = 30, now = new Date()): Promise<{ day: string; daysAgo: number; mmh: number } | null> {
  const t = tileOf(lat, lon, 6);
  for (let k = 1; k <= days; k++) {
    const day = isoDay(k, now);
    const px = await pixel(day, t).catch(() => null);
    if (!px) continue;
    let mmh = 0;
    for (let i = 0; i < px.length; i += 4) mmh = Math.max(mmh, rateFromRgba(px[i], px[i + 1], px[i + 2], px[i + 3]));
    if (mmh >= 0.1) return { day, daysAgo: k, mmh };
  }
  return null;
}

/** Browser pixel reader for lastRain: the 3x3 pixels around the point on that day's IMERG tile. */
export function imergPixel(day: string, t: ReturnType<typeof tileOf>): Promise<Uint8ClampedArray | null> {
  const l = LAYERS.rain;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        resolve(g.getImageData(Math.max(0, t.px - 1), Math.max(0, t.py - 1), 3, 3).data);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = `${GIBS}/${l.id}/default/${day}/${l.tms}/6/${t.y}/${t.x}.png`;
  });
}
