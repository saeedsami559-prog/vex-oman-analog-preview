/**
 * Guided drone tours with a purpose. Each stop is a place worth seeing, flown low and circled with the camera
 * on it, and VEX says why it matters. Pure planning (tested in tours.test.ts); DroneView flies the stops.
 */
import type { TourPoint } from '../components/scout/DroneView';

export interface Neighbours { x: number; z: number; count: number; m: number }

/** The nearest group of buildings around (x, z), beyond the plot itself: where the neighbours are. */
export function nearestNeighbours(b: Float32Array | null, x: number, z: number, minM = 60, maxM = 1500): Neighbours | null {
  if (!b) return null;
  let best = -1, bd = Infinity;
  for (let i = 0; i < b.length / 6; i++) {
    const d = Math.hypot(b[i * 6] - x, b[i * 6 + 1] - z);
    if (d >= minM && d <= maxM && d < bd) { bd = d; best = i; }
  }
  if (best < 0) return null;
  const cx = b[best * 6], cz = b[best * 6 + 1];
  let sx = 0, sz = 0, n = 0;
  for (let i = 0; i < b.length / 6; i++) {
    if (Math.hypot(b[i * 6] - cx, b[i * 6 + 1] - cz) <= 120) { sx += b[i * 6]; sz += b[i * 6 + 1]; n++; }
  }
  return { x: sx / n, z: sz / n, count: n, m: Math.hypot(sx / n - x, sz / n - z) };
}

export type Say = (key: string, vars?: Record<string, string | number>) => string;

/** Land tour: circle the plot and the planned house, visit the neighbours, the wadi, the road and the steep ground, then come back low. */
export function landTour(
  plot: { x: number; z: number },
  pois: { kind: 'wadi' | 'road' | 'steep'; x: number; z: number; m: number }[],
  buildings: Float32Array | null,
  say: Say,
): TourPoint[] {
  const pts: TourPoint[] = [{ x: plot.x, z: plot.z, label: say('tour.land.plot'), agl: 60, orbit: 90, hold: 12 }];
  const nb = nearestNeighbours(buildings, plot.x, plot.z);
  if (nb) pts.push({ x: nb.x, z: nb.z, label: say('tour.land.neighbours', { n: nb.count, m: Math.round(nb.m / 10) * 10 }), agl: 55, orbit: 80, hold: 10 });
  const order: Record<string, number> = { wadi: 0, road: 1, steep: 2 };
  for (const p of [...pois].sort((a, b) => order[a.kind] - order[b.kind])) {
    const m = Math.round(p.m / 10) * 10;
    if (p.kind === 'wadi') pts.push({ x: p.x, z: p.z, label: say('tour.land.wadi', { m }), agl: 70, orbit: 110, hold: 10 });
    if (p.kind === 'road') pts.push({ x: p.x, z: p.z, label: say('tour.land.road', { m }), agl: 35, hold: 4 });
    if (p.kind === 'steep') pts.push({ x: p.x, z: p.z, label: say('tour.land.steep', { m }), agl: 110, orbit: 140, hold: 9 });
  }
  pts.push({ x: plot.x, z: plot.z, label: say('tour.land.house'), agl: 28, orbit: 45, hold: 12 });
  return pts;
}

/** Tower tour: circle the antenna, visit a town in sight and one hidden behind the hills, then come back. */
export function towerTour(
  tower: { x: number; z: number; h: number },
  seen: { name: string; x: number; z: number }[],
  hidden: { name: string; x: number; z: number }[],
  say: Say,
): TourPoint[] {
  const far = (l: { x: number; z: number }[]) => [...l].sort((a, b) => Math.hypot(b.x - tower.x, b.z - tower.z) - Math.hypot(a.x - tower.x, a.z - tower.z))[0];
  const near = (l: { x: number; z: number }[]) => [...l].sort((a, b) => Math.hypot(a.x - tower.x, a.z - tower.z) - Math.hypot(b.x - tower.x, b.z - tower.z))[0];
  const km = (p: { x: number; z: number }) => (Math.hypot(p.x - tower.x, p.z - tower.z) / 1000).toFixed(1);
  const pts: TourPoint[] = [{ x: tower.x, z: tower.z, label: say('tour.tower.antenna', { h: tower.h }), agl: tower.h + 20, orbit: 70, hold: 12 }];
  const s = far(seen) as { name: string; x: number; z: number } | undefined;
  if (s) pts.push({ x: s.x, z: s.z, label: say('tour.tower.seen', { town: s.name, km: km(s) }), agl: 90, orbit: 150, hold: 10 });
  const h = near(hidden) as { name: string; x: number; z: number } | undefined;
  if (h) pts.push({ x: h.x, z: h.z, label: say('tour.tower.hidden', { town: h.name, km: km(h) }), agl: 90, orbit: 150, hold: 10 });
  pts.push({ x: tower.x, z: tower.z + 250, label: say('tour.tower.back'), agl: tower.h + 40, hold: 5 });
  return pts;
}
