/**
 * Where VEX Scout starts: the square and the spot the drone takes off from. By default Muscat (23.5752° N,
 * 58.3633° E), chosen by the team; a visitor (or VEX, when asked) can move it, and the choice is kept in this
 * browser only. Pure apart from localStorage; tested in scoutStart.test.ts.
 */
import { inOman } from './vexActions';

export interface Start { lat: number; lon: number; name?: string }
export const DEFAULT_START: Start = { lat: 23.5752, lon: 58.3633 };
const KEY = 'vex-scout-start';

export function loadStart(): Start {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Start | null;
    if (s && Number.isFinite(s.lat) && Number.isFinite(s.lon) && inOman(s.lat, s.lon)) return s;
  } catch { /* storage unavailable or broken: the default */ }
  return DEFAULT_START;
}
export function saveStart(s: Start | null) {
  try {
    if (s && inOman(s.lat, s.lon)) localStorage.setItem(KEY, JSON.stringify({ lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), ...(s.name ? { name: s.name.slice(0, 60) } : {}) }));
    else localStorage.removeItem(KEY);
  } catch { /* ignore */ }
}
export const isDefaultStart = (s: Start) => s.lat === DEFAULT_START.lat && s.lon === DEFAULT_START.lon;

/** The square nearest a point (the grid covers Oman's land; a point at sea takes the nearest square). */
export function nearestCell<T extends { lat: number; lon: number }>(cells: T[], lat: number, lon: number): { cell: T | null; deg: number } {
  let cell: T | null = null, deg = Infinity;
  for (const c of cells) { const d = Math.max(Math.abs(c.lat - lat), Math.abs(c.lon - lon)); if (d < deg) { deg = d; cell = c; } }
  return { cell, deg };
}
