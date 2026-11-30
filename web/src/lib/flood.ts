/**
 * "Simulate a flash flood": an illustration of which ground a wadi reaches as the water rises, by the HAND
 * method (Height Above Nearest Drainage, Rennó et al. 2008; Nobre et al. 2011): water flows down the steepest
 * neighbour (D8), cells that drain a large enough area are the wadi beds, and each pixel's HAND is its height
 * above the bed it drains into. Ground with HAND below the water level is under water. This is a picture of the
 * terrain's exposure, not a flood forecast: real floods depend on the rain, the soil and the channel.
 * Tested in flood.test.ts.
 */
export interface Hand { hand: Float32Array; channel: Uint8Array; n: number }

/** Steepest-descent receiver of each pixel (-1 at a pit or where the water leaves the cell). */
export function receivers(h: Float32Array, n: number): Int32Array {
  const rec = new Int32Array(n * n).fill(-1);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let best = 0, bi = -1;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const drop = (h[r * n + c] - h[rr * n + cc]) / (dr && dc ? Math.SQRT2 : 1);
      if (drop > best) { best = drop; bi = rr * n + cc; }
    }
    rec[r * n + c] = bi;
  }
  return rec;
}

/** Number of pixels draining through each pixel, itself included. */
export function accumulation(h: Float32Array, n: number, rec: Int32Array): Float32Array {
  const acc = new Float32Array(n * n).fill(1);
  const order = Array.from({ length: n * n }, (_, i) => i).sort((a, b) => h[b] - h[a]);
  for (const i of order) if (rec[i] >= 0) acc[rec[i]] += acc[i];
  return acc;
}

/**
 * HAND per pixel. A wadi bed drains at least `minArea` pixels (or holds surface water seen by Landsat); pixels
 * that reach no bed inside the cell get Infinity (never shown as flooded).
 */
export function computeHand(h: Float32Array, n: number, opts: { minArea?: number; water?: Uint8Array | null } = {}): Hand {
  const minArea = opts.minArea ?? 40;
  const rec = receivers(h, n);
  const acc = accumulation(h, n, rec);
  const channel = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (acc[i] >= minArea || (opts.water && opts.water[i] >= 10 && opts.water[i] < 75)) channel[i] = 1;
  const bed = new Float32Array(n * n).fill(NaN);
  const hand = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    if (!Number.isNaN(bed[i])) continue;
    const path: number[] = [];
    let j = i, b = NaN;
    for (let s = 0; s < n * 4; s++) {
      if (channel[j]) { b = h[j]; break; }
      if (!Number.isNaN(bed[j])) { b = bed[j]; break; }
      path.push(j);
      if (rec[j] < 0) break;
      j = rec[j];
    }
    if (channel[j] && !path.length) bed[j] = h[j];
    for (const k of path) bed[k] = b;
    if (channel[i]) bed[i] = h[i];
  }
  for (let i = 0; i < n * n; i++) hand[i] = Number.isNaN(bed[i]) ? Infinity : Math.max(0, h[i] - bed[i]);
  return { hand, channel, n };
}

/** Mask of the ground under water at `level` metres above the beds: 0 dry, 60..255 shallow to deep. */
export function floodMask(f: Hand, level: number): { data: Uint8Array; n: number; areaPx: number } {
  const data = new Uint8Array(f.n * f.n);
  let areaPx = 0;
  if (level <= 0) return { data, n: f.n, areaPx };
  for (let i = 0; i < data.length; i++) {
    const d = level - f.hand[i];
    if (d > 0) { data[i] = Math.round(60 + 195 * Math.min(1, d / level)); areaPx++; }
  }
  return { data, n: f.n, areaPx };
}
