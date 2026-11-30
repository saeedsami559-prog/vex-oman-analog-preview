/**
 * Map layers for the land and tower maps, drawn from the same cell data and with the same rules as VEX Scout's
 * lenses: terrain (NASADEM height with hillshade), hazard (slope and roughness, wadi channels from JRC surface
 * water), slope classes, and ESA WorldCover ground cover. Pure: returns RGBA pixels, row 0 = north, like the
 * heightmap. Tested in mapLayers.test.ts.
 */
import { HAZARD_DEG, SAFE_DEG } from './scout';

export type MapLayer = 'satellite' | 'relief' | 'hazard' | 'slope' | 'cover';
export const MAP_LAYERS: MapLayer[] = ['satellite', 'relief', 'hazard', 'slope', 'cover'];

export interface LayerInput {
  heights: Float32Array;
  slope: Float32Array;
  n: number;
  res: number;
  layers?: { cover: Uint8Array; water: Uint8Array } | null;
  coverRgb?: Record<number, [number, number, number]>;
}

type C3 = [number, number, number];
const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Hazard colour on Scout's scale: 0 safest (blue) -> green -> yellow -> 1 red. */
export function hazardColor(hz: number): C3 {
  if (hz < 0.2) return mix([0.16, 0.42, 0.9], [0.2, 0.7, 0.45], hz / 0.2);
  if (hz < 0.4) return mix([0.2, 0.7, 0.45], [0.98, 0.82, 0.25], (hz - 0.2) / 0.2);
  return mix([0.98, 0.82, 0.25], [0.92, 0.18, 0.18], clamp01((hz - 0.4) / 0.6));
}

/** Height range over ~650 m around each pixel (the roughness Scout's hazard lens uses). */
export function roughness(h: Float32Array, n: number, res: number): Float32Array {
  const rr = Math.max(1, Math.round(217 / res));
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let lo = Infinity, hi = -Infinity;
    for (let dy = -rr; dy <= rr; dy += rr) for (let dx = -rr; dx <= rr; dx += rr) {
      const v = h[Math.min(n - 1, Math.max(0, y + dy)) * n + Math.min(n - 1, Math.max(0, x + dx))];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out[y * n + x] = hi - lo;
  }
  return out;
}

/** RGBA pixels of one layer; null for the satellite base (nothing to draw over it). */
export function layerPixels(kind: MapLayer, d: LayerInput): Uint8ClampedArray | null {
  if (kind === 'satellite') return null;
  const { heights: h, slope, n, res, layers } = d;
  const px = new Uint8ClampedArray(n * n * 4);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n * n; i++) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i]; }
  const rough = kind === 'hazard' ? roughness(h, n, res) : null;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    // hillshade from the north-west, as on a printed relief map
    const dzx = (h[y * n + Math.min(n - 1, x + 1)] - h[y * n + Math.max(0, x - 1)]) / (2 * res);
    const dzy = (h[Math.min(n - 1, y + 1) * n + x] - h[Math.max(0, y - 1) * n + x]) / (2 * res);
    // a slope facing north-west rises to the east and the south (y grows southwards)
    const sh = 0.55 + 0.45 * clamp01(0.6 + 1.6 * (dzx + dzy));
    const w = layers?.water[i] ?? 0;
    let c: C3, a = 0.62;
    if (kind === 'relief') {
      const t = clamp01((h[i] - lo) / Math.max(1, hi - lo));
      c = t < 0.33 ? mix([0.86, 0.76, 0.56], [0.74, 0.58, 0.4], t / 0.33) : t < 0.66 ? mix([0.74, 0.58, 0.4], [0.56, 0.45, 0.36], (t - 0.33) / 0.33) : mix([0.56, 0.45, 0.36], [0.86, 0.85, 0.83], (t - 0.66) / 0.34);
      c = [c[0] * sh, c[1] * sh, c[2] * sh];
      if (w >= 75) c = [0.12, 0.33, 0.58];
      a = 0.9;
    } else if (kind === 'slope') {
      c = slope[i] < SAFE_DEG ? [0.27, 0.67, 0.37] : slope[i] < HAZARD_DEG ? [0.88, 0.71, 0.24] : [0.84, 0.29, 0.24];
      a = 0.55;
    } else if (kind === 'hazard') {
      const hz = Math.max(clamp01(slope[i] / HAZARD_DEG), clamp01(rough![i] / 160));
      c = hazardColor(hz);
      if (w >= 10 && w < 75) c = [0.62, 0.32, 0.92];
      if (w >= 75) c = [0.1, 0.3, 0.62];
      a = 0.62;
    } else {
      if (!layers) return null;
      c = d.coverRgb?.[layers.cover[i]] ?? [0.55, 0.55, 0.55];
      if (w > 0) c = mix(c, [0.1, 0.45, 0.95], clamp01(0.25 + w / 100));
      a = 0.7;
    }
    px[i * 4] = c[0] * 255; px[i * 4 + 1] = c[1] * 255; px[i * 4 + 2] = c[2] * 255; px[i * 4 + 3] = a * 255;
  }
  return px;
}

export interface Probe { elev: number; slope: number; level: 'safest' | 'safe' | 'caution' | 'hazard'; cover: number | null; water: number | null }

/** What the cell data says at one heightmap pixel: the same numbers the layers are drawn from. */
export function probeAt(d: LayerInput, col: number, row: number): Probe | null {
  const { heights: h, slope, n, res, layers } = d;
  const c = Math.round(col), r = Math.round(row);
  if (c < 0 || r < 0 || c >= n || r >= n) return null;
  const i = r * n + c;
  const rr = Math.max(1, Math.round(217 / res));
  let lo = Infinity, hi = -Infinity;
  for (let dy = -rr; dy <= rr; dy += rr) for (let dx = -rr; dx <= rr; dx += rr) {
    const v = h[Math.min(n - 1, Math.max(0, r + dy)) * n + Math.min(n - 1, Math.max(0, c + dx))];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const hz = Math.max(clamp01(slope[i] / HAZARD_DEG), clamp01((hi - lo) / 160));
  return {
    elev: h[i], slope: slope[i],
    level: hz < 0.2 ? 'safest' : hz < 0.4 ? 'safe' : hz < 0.7 ? 'caution' : 'hazard',
    cover: layers ? layers.cover[i] : null, water: layers ? layers.water[i] : null,
  };
}
