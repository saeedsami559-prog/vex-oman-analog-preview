/**
 * VEX Land: screen a plot of land from the browser.
 *
 * Two separate opinions, never mixed:
 *  - the AI model (analysis/src/analog/land_model.py): a generalised additive model of where people in Oman have
 *    actually built, trained on 615,453 mapped buildings. It answers "does this land look like land people build on?"
 *    and shows how much each feature pushed the answer up or down;
 *  - transparent rules for flood, slope, access and heat, which can veto what the model likes (people do build in
 *    wadis, so the model alone would not warn about floods).
 *
 * Feature code here must match land_model.py: same windows, same edges, same units.
 */
import { atlasUrl, decodeTerrarium, type ScoutCell } from './scout';
import type { Town } from './places';

export const LAND_MODEL_URL = `${import.meta.env.BASE_URL}data/land_model.json`;
const M = 111320;

export type FeatureName = 'slope' | 'relief' | 'tpi' | 'drain' | 'water' | 'elev' | 'heat' | 'town' | 'paved' | 'track';
export type Group = 'terrain' | 'flood' | 'climate' | 'access';

export interface ModelFeature {
  name: FeatureName;
  group: Group;
  unit: string;
  en: string;
  ar: string;
  transform: string | null;
  bins: number[];
  weights: number[];
  importance: number;
}

export interface LandModel {
  about: string;
  features: ModelFeature[];
  intercept: number;
  percentile_edges: number[];
  validation: { method: string; auc_gam_mean: number; auc_boosting_mean: number; pixels: number; built_pixels: number; auc_gam: number[] };
  pixel_m: number;
  checks: { x: number[]; logit: number }[];
}

export async function loadLandModel(): Promise<LandModel | null> {
  try {
    const r = await fetch(LAND_MODEL_URL);
    return r.ok ? ((await r.json()) as LandModel) : null;
  } catch {
    return null;
  }
}

/** Index of the bin `x` falls in (numpy searchsorted, side='right'). */
export function binOf(edges: number[], x: number): number {
  let lo = 0, hi = edges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (edges[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface Contribution { feature: ModelFeature; value: number; points: number }
export interface Score { logit: number; percentile: number; contributions: Contribution[] }

/** Model score for one feature vector, in the model's feature order (`x` holds raw values; drain in km2). */
export function scoreLand(model: LandModel, raw: Partial<Record<FeatureName, number>>): Score {
  let logit = model.intercept;
  const contributions: Contribution[] = [];
  for (const f of model.features) {
    const v = raw[f.name];
    if (v == null || !Number.isFinite(v)) continue;
    const x = f.transform ? Math.log10(v + 0.01) : v;
    const w = f.weights[binOf(f.bins, x)];
    logit += w;
    contributions.push({ feature: f, value: v, points: w });
  }
  // percentile: numpy searchsorted(edges, s) (side='left'), clipped 0..100
  const e = model.percentile_edges;
  let lo = 0, hi = e.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (e[mid] < logit) lo = mid + 1;
    else hi = mid;
  }
  return { logit, percentile: Math.min(100, lo), contributions };
}

/** The same model on an already-transformed vector (as stored in land_model.json `checks`). */
export function logitOf(model: LandModel, x: number[]): number {
  return model.features.reduce((s, f, j) => s + f.weights[binOf(f.bins, x[j])], model.intercept);
}

// ---------------------------------------------------------------- atlas reading
const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string): Promise<HTMLImageElement> {
  if (!imgCache.has(url)) {
    imgCache.set(url, new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => res(im);
      im.onerror = () => { imgCache.delete(url); rej(new Error(url)); };
      im.src = url;
    }));
  }
  return imgCache.get(url)!;
}

/** RGBA pixels of one cell in an atlas (`prefix_NN.png`, same layout as the heightmap atlases). */
export async function cellPixels(cell: ScoutCell, prefix: string, px: number): Promise<Uint8ClampedArray | null> {
  const hm = cell.heightmap;
  if (!hm) return null;
  try {
    const im = await loadImage(atlasUrl(hm.atlas.replace('atlas_', `${prefix}_`)));
    const c = document.createElement('canvas');
    c.width = px; c.height = px;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingEnabled = false;
    g.drawImage(im, hm.col * px, hm.row * px, px, px, 0, 0, px, px);
    return g.getImageData(0, 0, px, px).data;
  } catch {
    return null;
  }
}

export interface LandCellData {
  cell: ScoutCell;
  hd: Float32Array; // 256 x 256 heights (m)
  layers: Uint8ClampedArray; // 128 x 128 RGBA: R WorldCover class, G water occurrence %
  roads: Uint8ClampedArray | null; // R paved / 100 m, G any road / 100 m
  land: Uint8ClampedArray | null; // R score percentile x 2.55, G drainage code
  heat: number; // hottest month land-surface temperature (°C)
}

export async function loadLandCell(cell: ScoutCell, heat: number): Promise<LandCellData | null> {
  const [hdRgba, layers, roads, land] = await Promise.all([
    cellPixels(cell, 'hd', 256), cellPixels(cell, 'layers', 128), cellPixels(cell, 'roads', 128), cellPixels(cell, 'land', 128),
  ]);
  if (!hdRgba || !layers) return null;
  return { cell, hd: decodeTerrarium(hdRgba, 256 * 256), layers, roads, land, heat };
}

// ---------------------------------------------------------------- geometry
/** The cell whose 0.25° footprint holds (lat, lon). */
export function cellAt<T extends { lat: number; lon: number }>(cells: T[], lat: number, lon: number): T | null {
  let best: T | null = null, bd = Infinity;
  for (const c of cells) {
    const d = Math.max(Math.abs(c.lat - lat), Math.abs(c.lon - lon));
    if (d < bd) { bd = d; best = c; }
  }
  return best && bd <= 0.1251 ? best : null;
}

/** Cell metres (x east, z south) of a point, and its pixel on the 128 grid. */
export function locate(cell: ScoutCell, lat: number, lon: number) {
  const size = cell.heightmap!.size_km * 1000;
  const x = (lon - cell.lon) * M * Math.cos((cell.lat * Math.PI) / 180);
  const z = -(lat - cell.lat) * M;
  const step = size / 128;
  const col = Math.min(127, Math.max(0, Math.floor((x + size / 2) / step)));
  const row = Math.min(127, Math.max(0, Math.floor((z + size / 2) / step)));
  return { x, z, row, col, step, size };
}

/** Cell metres of the centre of a 128-grid pixel. */
export const pixelCentre = (cell: ScoutCell, row: number, col: number) => {
  const size = cell.heightmap!.size_km * 1000, step = size / 128;
  return { x: -size / 2 + (col + 0.5) * step, z: -size / 2 + (row + 0.5) * step };
};

export const toLatLonCell = (cell: ScoutCell, x: number, z: number): [number, number] =>
  [cell.lat - z / M, cell.lon + x / (M * Math.cos((cell.lat * Math.PI) / 180))];

// ---------------------------------------------------------------- features (must match land_model.py)
/** scipy.ndimage 'reflect' boundary: d c b a | a b c d | d c b a */
const reflect = (i: number, n: number) => {
  let k = i;
  while (k < 0 || k >= n) k = k < 0 ? -k - 1 : 2 * n - k - 1;
  return k;
};

function hdFeatures(hd: Float32Array, n: number, res: number, r: number, c: number) {
  const H = (y: number, x: number) => hd[y * n + x];
  const grad = (y: number, x: number) => {
    // numpy.gradient: central inside, one-sided at the edges
    const gy = y === 0 ? (H(1, x) - H(0, x)) / res : y === n - 1 ? (H(n - 1, x) - H(n - 2, x)) / res : (H(y + 1, x) - H(y - 1, x)) / (2 * res);
    const gx = x === 0 ? (H(y, 1) - H(y, 0)) / res : x === n - 1 ? (H(y, n - 1) - H(y, n - 2)) / res : (H(y, x + 1) - H(y, x - 1)) / (2 * res);
    return (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
  };
  const win = (y: number, x: number, size: number) => {
    const h = (size - 1) / 2;
    let mx = -Infinity, mn = Infinity, sum = 0;
    for (let dy = -h; dy <= h; dy++) for (let dx = -h; dx <= h; dx++) {
      const v = H(reflect(y + dy, n), reflect(x + dx, n));
      if (v > mx) mx = v;
      if (v < mn) mn = v;
      sum += v;
    }
    return { mx, mn, mean: sum / (size * size) };
  };
  let slope = 0, relief = -Infinity, tpi = 0, elev = 0;
  for (const [y, x] of [[2 * r, 2 * c], [2 * r, 2 * c + 1], [2 * r + 1, 2 * c], [2 * r + 1, 2 * c + 1]]) {
    slope += grad(y, x) / 4;
    const w7 = win(y, x, 7);
    relief = Math.max(relief, w7.mx - w7.mn);
    tpi += (H(y, x) - win(y, x, 29).mean) / 4;
    elev += H(y, x) / 4;
  }
  return { slope, relief, tpi, elev };
}

/** Upstream drainage area (km2) of a 128-grid pixel, from the land atlas (G = 20 log10(km2 + 0.01) + 40). */
export const drainAt = (land: Uint8ClampedArray | null, row: number, col: number) =>
  land ? 10 ** ((land[(row * 128 + col) * 4 + 1] - 40) / 20) - 0.01 : null;

const COS0 = Math.cos((21.5 * Math.PI) / 180);
export function nearestTown(towns: Town[], lat: number, lon: number): { town: Town; km: number } | null {
  let best: Town | null = null, bd = Infinity;
  const x = (lon - 57) * M * COS0, y = lat * M;
  for (const t of towns) {
    const d = Math.hypot((t[3] - 57) * M * COS0 - x, t[2] * M - y);
    if (d < bd) { bd = d; best = t; }
  }
  return best ? { town: best, km: bd / 1000 } : null;
}

export interface PlotFeatures extends Record<FeatureName, number> { row: number; col: number }

export function plotFeatures(d: LandCellData, towns: Town[], lat: number, lon: number): PlotFeatures {
  const { row, col } = locate(d.cell, lat, lon);
  const res = (d.cell.heightmap!.size_km * 1000) / 256;
  const t = hdFeatures(d.hd, 256, res, row, col);
  let water = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    water = Math.max(water, d.layers[(reflect(row + dy, 128) * 128 + reflect(col + dx, 128)) * 4 + 1]);
  }
  const k = (row * 128 + col) * 4;
  return {
    ...t,
    drain: drainAt(d.land, row, col) ?? 0,
    water,
    heat: d.heat,
    town: nearestTown(towns, lat, lon)?.km ?? NaN,
    paved: d.roads ? d.roads[k] / 10 : NaN,
    track: d.roads ? d.roads[k + 1] / 10 : NaN,
    row, col,
  };
}

// ---------------------------------------------------------------- transparent rules
export type CheckLevel = 'ok' | 'warn' | 'bad';
export type CheckKey = 'flood' | 'slope' | 'access' | 'heat';
export interface Check { key: CheckKey; level: CheckLevel; code: string; vars: Record<string, string | number> }

/** Our own transparent thresholds; they can veto what the model likes. */
export const RULES = { wadiKm2: 10, drainWarnKm2: 2, slopeWarn: 5, slopeBad: 15, pavedOk: 1, pavedFar: 5, trackOk: 1, heatWarn: 60 };

/** Distances below 100 m read as "<0.1" (the road raster has 100 m steps). */
export const kmText = (v: number) => (v < 0.1 ? '<0.1' : v >= 25.5 ? '25+' : v.toFixed(1));

export function landChecks(f: PlotFeatures, near: { wadiM: number | null }): Check[] {
  const out: Check[] = [];
  // flood: the model learned that people build near wadis, so the rules say it plainly
  if (f.drain >= RULES.wadiKm2) out.push({ key: 'flood', level: 'bad', code: 'inWadi', vars: { km2: Math.round(f.drain) } });
  else if (f.drain >= RULES.drainWarnKm2 || f.water > 0) out.push({ key: 'flood', level: 'warn', code: f.water > 0 ? 'water' : 'channel', vars: { km2: f.drain.toFixed(1), pct: f.water } });
  else if (near.wadiM != null && near.wadiM < 400) out.push({ key: 'flood', level: 'warn', code: 'wadiNear', vars: { m: Math.round(near.wadiM / 10) * 10 } });
  else out.push({ key: 'flood', level: 'ok', code: 'dry', vars: {} });
  // slope
  const sl = f.slope.toFixed(1);
  out.push(f.slope >= RULES.slopeBad ? { key: 'slope', level: 'bad', code: 'steep', vars: { deg: sl } }
    : f.slope >= RULES.slopeWarn ? { key: 'slope', level: 'warn', code: 'sloping', vars: { deg: sl } }
      : { key: 'slope', level: 'ok', code: 'flat', vars: { deg: sl } });
  // access by road
  if (!Number.isFinite(f.paved)) out.push({ key: 'access', level: 'warn', code: 'noData', vars: {} });
  else if (f.paved <= RULES.pavedOk) out.push({ key: 'access', level: 'ok', code: 'paved', vars: { km: kmText(f.paved) } });
  else if (f.track <= RULES.trackOk) out.push({ key: 'access', level: 'warn', code: 'track', vars: { km: kmText(f.paved), tkm: kmText(f.track) } });
  else if (f.paved <= RULES.pavedFar) out.push({ key: 'access', level: 'warn', code: 'pavedFar', vars: { km: kmText(f.paved) } });
  else out.push({ key: 'access', level: 'bad', code: 'remote', vars: { km: kmText(f.paved) } });
  // heat
  out.push(f.heat >= RULES.heatWarn ? { key: 'heat', level: 'warn', code: 'hot', vars: { c: Math.round(f.heat) } } : { key: 'heat', level: 'ok', code: 'normal', vars: { c: Math.round(f.heat) } });
  return out;
}

// ---------------------------------------------------------------- places of interest for the drone tour
export interface Poi { kind: 'wadi' | 'road' | 'steep'; row: number; col: number; m: number }

/** Nearest wadi channel, nearest paved road and the steepest ground around the plot (on the 128 grid). */
export function pointsOfInterest(d: LandCellData, row: number, col: number): Poi[] {
  const step = (d.cell.heightmap!.size_km * 1000) / 128;
  const best: Partial<Record<Poi['kind'], Poi>> = {};
  let steepest = RULES.slopeWarn;
  const res = (d.cell.heightmap!.size_km * 1000) / 256;
  const R = Math.ceil(3000 / step);
  for (let y = Math.max(0, row - R); y <= Math.min(127, row + R); y++) {
    for (let x = Math.max(0, col - R); x <= Math.min(127, col + R); x++) {
      const m = Math.hypot(y - row, x - col) * step;
      if (m > 3000) continue;
      const dr = drainAt(d.land, y, x);
      if (dr != null && dr >= RULES.wadiKm2 && m <= 2500 && (!best.wadi || m < best.wadi.m)) best.wadi = { kind: 'wadi', row: y, col: x, m };
      if (d.roads && d.roads[(y * 128 + x) * 4] === 0 && (!best.road || m < best.road.m)) best.road = { kind: 'road', row: y, col: x, m };
      if (m > 0 && m <= 1200) {
        const s = hdFeatures(d.hd, 256, res, y, x).slope;
        if (s >= steepest) { steepest = s; best.steep = { kind: 'steep', row: y, col: x, m }; }
      }
    }
  }
  const out: Poi[] = [];
  if (best.wadi) out.push(best.wadi);
  if (best.road && best.road.m > 150) out.push(best.road);
  if (best.steep) out.push(best.steep);
  return out;
}

/** Wadi channel distance (m) from the plot pixel, or null when none within 2.5 km. */
export const wadiDistance = (pois: Poi[]) => pois.find((p) => p.kind === 'wadi')?.m ?? null;

/** Parse "23.62, 57.56", "23.62 57.56" or a Google Maps link (…@23.62,57.56,… or …q=23.62,57.56). */
export function parseLatLon(text: string): [number, number] | null {
  const t = text.trim();
  const m = t.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || t.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || t.match(/(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon];
}
