/**
 * Decision helpers for "Check my land": compare plots, follow rainwater, the sun and the Qibla.
 * Pure functions (tested in plotTools.test.ts); the page draws them.
 */
import type { Check } from './land';

// ---------------------------------------------------------------- compare plots
export interface PlotRow { id: string; top: number; checks: Pick<Check, 'key' | 'level'>[] }

/** The best plot of a comparison: fewest serious problems, then fewest warnings, then the better AI score (smaller top %). */
export function bestPlot(rows: PlotRow[]): { id: string; bad: number; warn: number } | null {
  if (!rows.length) return null;
  const k = (r: PlotRow) => ({ bad: r.checks.filter((c) => c.level === 'bad').length, warn: r.checks.filter((c) => c.level === 'warn').length });
  const sorted = [...rows].sort((a, b) => k(a).bad - k(b).bad || k(a).warn - k(b).warn || a.top - b.top);
  return { id: sorted[0].id, ...k(sorted[0]) };
}

// ---------------------------------------------------------------- where rainwater goes
/**
 * The path water takes from a point when it rains: steepest descent over the height grid (D8, the same idea as
 * the drainage model), stopping in a pit, at the grid edge, or after `maxSteps`. Returns [row, col] pixels.
 * It shows the route of runoff, not how much water or how deep.
 */
export function downstreamPath(h: Float32Array, n: number, row: number, col: number, maxSteps = 400): [number, number][] {
  const path: [number, number][] = [[row, col]];
  const seen = new Set<number>([row * n + col]);
  let r = row, c = col;
  for (let s = 0; s < maxSteps; s++) {
    let br = -1, bc = -1, bestDrop = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const drop = (h[r * n + c] - h[rr * n + cc]) / (dr && dc ? Math.SQRT2 : 1);
      if (drop > bestDrop) { bestDrop = drop; br = rr; bc = cc; }
    }
    if (br < 0 || seen.has(br * n + bc)) break; // a pit or flat ground: the water stops (or ponds) here
    r = br; c = bc;
    seen.add(r * n + c);
    path.push([r, c]);
    if (r === 0 || c === 0 || r === n - 1 || c === n - 1) break;
  }
  return path;
}

// ---------------------------------------------------------------- sun and Qibla
const D = Math.PI / 180;
export const KAABA = { lat: 21.422487, lon: 39.826206 };

/** Initial great-circle bearing (degrees from north, clockwise) from a point to the Kaaba in Makkah. */
export function qiblaBearing(lat: number, lon: number): number {
  const p1 = lat * D, p2 = KAABA.lat * D, dl = (KAABA.lon - lon) * D;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) / D) + 360) % 360;
}

/** Sun position (azimuth from north, elevation) at a local solar hour on a day of the year (NOAA approximation). */
export function sunPosition(lat: number, dayOfYear: number, solarHour: number): { az: number; el: number } {
  const g = (2 * Math.PI / 365) * (dayOfYear - 1 + (solarHour - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = (solarHour - 12) * 15 * D, phi = lat * D;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const el = Math.asin(Math.max(-1, Math.min(1, cosZ))) / D;
  let az = Math.acos(Math.max(-1, Math.min(1, (Math.sin(decl) - Math.sin(phi) * cosZ) / (Math.cos(phi) * Math.cos(Math.asin(cosZ)))))) / D;
  if (ha > 0) az = 360 - az;
  return { az, el };
}

/** The sun's path over a day (above the horizon), every 30 min. */
export function sunPath(lat: number, dayOfYear: number): { h: number; az: number; el: number }[] {
  const out: { h: number; az: number; el: number }[] = [];
  for (let h = 4; h <= 20; h += 0.5) {
    const p = sunPosition(lat, dayOfYear, h);
    if (p.el > 0) out.push({ h, ...p });
  }
  return out;
}
