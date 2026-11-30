/**
 * "Spot the Station", the NASA idea: when the International Space Station passes over you, and whether you can
 * see it. The orbit is the station's current two-line element set (CelesTrak, through /api/iss); positions come
 * from the standard SGP4 model (satellite.js). A pass is visible to the eye when the sky is dark at the observer
 * (sun below -6°) and the station is still in sunlight (outside the Earth's shadow, cylinder model).
 * Tested in iss.test.ts.
 */
import * as sat from 'satellite.js';

export interface Pass {
  start: Date; peak: Date; end: Date;
  maxEl: number; // degrees above the horizon
  startAz: number; peakAz: number; endAz: number; // degrees from north
  visible: boolean; // dark sky and the station in sunlight at the peak
}

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const AU_KM = 149597870.7, RE = 6378.137;

/** Unit vector to the Sun in the ECI frame (low-precision almanac formula, < 0.01° in the 2000s). */
export function sunEci(t: Date): [number, number, number] {
  const n = t.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) * D2R;
  const g = (357.528 + 0.9856003 * n) * D2R;
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const eps = (23.439 - 0.0000004 * n) * D2R;
  return [Math.cos(lam), Math.cos(eps) * Math.sin(lam), Math.sin(eps) * Math.sin(lam)];
}

/** Elevation of the Sun (degrees) for an observer. */
export function sunElevation(t: Date, latDeg: number, lonDeg: number): number {
  const s = sunEci(t);
  const gmst = sat.gstime(t);
  const ecf = sat.eciToEcf({ x: s[0] * AU_KM, y: s[1] * AU_KM, z: s[2] * AU_KM }, gmst);
  const look = sat.ecfToLookAngles({ latitude: latDeg * D2R, longitude: lonDeg * D2R, height: 0 }, ecf);
  return look.elevation * R2D;
}

/** Is a point (ECI km) in sunlight? Cylindrical shadow of the Earth. */
export function sunlit(r: { x: number; y: number; z: number }, t: Date): boolean {
  const s = sunEci(t);
  const d = r.x * s[0] + r.y * s[1] + r.z * s[2];
  if (d > 0) return true;
  const px = r.x - d * s[0], py = r.y - d * s[1], pz = r.z - d * s[2];
  return Math.hypot(px, py, pz) > RE;
}

/** Passes above `minEl` degrees in the next `hours`, from a TLE. */
export function findPasses(line1: string, line2: string, latDeg: number, lonDeg: number, from: Date, hours = 72, minEl = 10, stepSec = 20): Pass[] {
  const rec = sat.twoline2satrec(line1, line2);
  const obs = { latitude: latDeg * D2R, longitude: lonDeg * D2R, height: 0.05 };
  const look = (t: Date) => {
    const pv = sat.propagate(rec, t);
    if (!pv.position || typeof pv.position === 'boolean') return null;
    const p = pv.position as { x: number; y: number; z: number };
    const la = sat.ecfToLookAngles(obs, sat.eciToEcf(p, sat.gstime(t)));
    return { el: la.elevation * R2D, az: ((la.azimuth * R2D) % 360 + 360) % 360, p };
  };
  const out: Pass[] = [];
  let cur: { start: Date; startAz: number; peak: Date; peakAz: number; maxEl: number; peakP: { x: number; y: number; z: number } } | null = null;
  let lastAz = 0;
  for (let k = 0; k <= (hours * 3600) / stepSec; k++) {
    const t = new Date(from.getTime() + k * stepSec * 1000);
    const l = look(t);
    if (!l) continue;
    if (l.el >= minEl) {
      if (!cur) cur = { start: t, startAz: l.az, peak: t, peakAz: l.az, maxEl: l.el, peakP: l.p };
      if (l.el > cur.maxEl) { cur.maxEl = l.el; cur.peak = t; cur.peakAz = l.az; cur.peakP = l.p; }
      lastAz = l.az;
    } else if (cur) {
      const end = new Date(t.getTime() - stepSec * 1000);
      const visible = sunElevation(cur.peak, latDeg, lonDeg) < -6 && sunlit(cur.peakP, cur.peak);
      out.push({ start: cur.start, peak: cur.peak, end, maxEl: cur.maxEl, startAz: cur.startAz, peakAz: cur.peakAz, endAz: lastAz, visible });
      cur = null;
    }
  }
  return out;
}

/** 16-point compass name of an azimuth, for "appears in the NW". */
export const compass16 = (az: number) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(((az % 360) + 360) % 360 / 22.5) % 16];

/** The pass's path across the sky, for drawing: azimuth and elevation every few seconds. */
export function passTrack(line1: string, line2: string, latDeg: number, lonDeg: number, p: Pass, n = 40): { az: number; el: number }[] {
  const rec = sat.twoline2satrec(line1, line2);
  const obs = { latitude: latDeg * D2R, longitude: lonDeg * D2R, height: 0.05 };
  const t0 = p.start.getTime() - 20_000, t1 = p.end.getTime() + 20_000;
  const out: { az: number; el: number }[] = [];
  for (let k = 0; k <= n; k++) {
    const t = new Date(t0 + ((t1 - t0) * k) / n);
    const pv = sat.propagate(rec, t);
    if (!pv.position || typeof pv.position === 'boolean') continue;
    const la = sat.ecfToLookAngles(obs, sat.eciToEcf(pv.position as { x: number; y: number; z: number }, sat.gstime(t)));
    if (la.elevation * R2D > 0) out.push({ az: ((la.azimuth * R2D) % 360 + 360) % 360, el: la.elevation * R2D });
  }
  return out;
}

/** The TLE from /api/iss, or straight from wheretheiss.at if the function is not there (local preview). */
export async function loadIssTle(): Promise<{ line1: string; line2: string; source: string } | null> {
  for (const u of ['/api/iss', 'https://api.wheretheiss.at/v1/satellites/25544/tles']) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (j.line1 && j.line2) return { line1: j.line1, line2: j.line2, source: j.source ?? 'wheretheiss.at' };
    } catch { /* next */ }
  }
  return null;
}
