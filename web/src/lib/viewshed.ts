/**
 * Line-of-sight coverage (viewshed) of a tower over a height grid, for the "Tower siting" tool.
 *
 * Radial sweep: rays leave the tower every ~1/8 pixel of arc at the grid's edge; along each ray the terrain's
 * elevation angle seen from the antenna is tracked, and a point is in sight when a receiver standing on it
 * (`targetH` metres up) rises above every earlier horizon. Earth curvature with standard atmospheric
 * refraction (effective radius k * R, k = 4/3) lowers distant points by d² / (2 k R).
 * This is geometric line of sight only, not a radio propagation model (no Fresnel zones, clutter or power).
 */
export const EARTH_R = 6_371_000;
export const K_REFRACTION = 4 / 3;

export interface ViewshedInput {
  heights: Float32Array; // n x n metres, row 0 = north
  n: number;
  res: number; // metres per pixel
  col: number; // tower position in pixels (may be fractional)
  row: number;
  towerH: number; // antenna height above ground (m)
  targetH?: number; // receiver height above ground (m), 2 m = a phone held up / a house roof edge
  k?: number;
}

const bilinear = (h: Float32Array, n: number, x: number, y: number) => {
  const x0 = Math.max(0, Math.min(n - 2, Math.floor(x))), y0 = Math.max(0, Math.min(n - 2, Math.floor(y)));
  const fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0));
  const a = h[y0 * n + x0], b = h[y0 * n + x0 + 1], c = h[(y0 + 1) * n + x0], d = h[(y0 + 1) * n + x0 + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
};

/** 1 where the tower sees a receiver standing on that pixel, else 0. */
export function viewshed({ heights, n, res, col, row, towerH, targetH = 2, k = K_REFRACTION }: ViewshedInput): Uint8Array {
  const out = new Uint8Array(n * n);
  const eye = bilinear(heights, n, col, row) + towerH;
  const ci = Math.round(col), ri = Math.round(row);
  if (ci >= 0 && ci < n && ri >= 0 && ri < n) out[ri * n + ci] = 1;
  const rays = Math.ceil(2 * Math.PI * n * 1.5);
  const twoKR = 2 * k * EARTH_R;
  const step = 0.5;
  for (let r = 0; r < rays; r++) {
    const a = (r / rays) * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
    let maxTan = -Infinity;
    for (let t = step; ; t += step) {
      const x = col + dx * t, y = row + dy * t;
      if (x < 0 || y < 0 || x > n - 1 || y > n - 1) break;
      const d = t * res;
      const drop = (d * d) / twoKR;
      const g = bilinear(heights, n, x, y) - drop;
      const tanT = (g + targetH - eye) / d;
      if (tanT >= maxTan) out[Math.round(y) * n + Math.round(x)] = 1;
      const tanG = (g - eye) / d;
      if (tanG > maxTan) maxTan = tanG;
    }
  }
  return out;
}

/** Distance to the radio horizon over smooth ground (km), antenna and receiver heights in metres. */
export function horizonKm(towerH: number, targetH = 2, k = K_REFRACTION): number {
  return (Math.sqrt(2 * k * EARTH_R * towerH) + Math.sqrt(2 * k * EARTH_R * targetH)) / 1000;
}

/** Share (0..1) of points (pixel coords) that fall on visible pixels. */
export function shareInSight(mask: Uint8Array, n: number, pts: [number, number][]): { seen: number; total: number } {
  let seen = 0, total = 0;
  for (const [c, r] of pts) {
    const ci = Math.round(c), ri = Math.round(r);
    if (ci < 0 || ri < 0 || ci >= n || ri >= n) continue;
    total++;
    seen += mask[ri * n + ci];
  }
  return { seen, total };
}

// ---------------------------------------------------------------- planning helpers for towers
/** Weight (e.g. buildings) seen by a mask. */
export function weightSeen(mask: Uint8Array, weights: Float32Array): number {
  let s = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) s += weights[i];
  return s;
}

/**
 * Search the grid for the best tower sites: try a candidate every `step` pixels, compute its viewshed and
 * score it by the weights it sees that `already` does not cover (buildings not yet in sight). Returns the
 * `top` best, at least `minSep` pixels apart.
 */
export function bestSites(o: {
  heights: Float32Array; n: number; res: number; towerH: number; weights: Float32Array; step: number; top: number; minSep: number; already?: Uint8Array | null;
}): { col: number; row: number; score: number }[] {
  const { heights, n, res, towerH, weights, step, top, minSep, already } = o;
  const w = already ? weights.map((v, i) => (already[i] ? 0 : v)) : weights;
  const cands: { col: number; row: number; score: number }[] = [];
  for (let r = Math.floor(step / 2); r < n; r += step) for (let c = Math.floor(step / 2); c < n; c += step) {
    const m = viewshed({ heights, n, res, col: c, row: r, towerH });
    cands.push({ col: c, row: r, score: weightSeen(m, w) });
  }
  cands.sort((a, b) => b.score - a.score);
  const out: typeof cands = [];
  for (const c of cands) {
    if (out.length >= top) break;
    if (c.score <= 0) break;
    if (out.every((o2) => Math.hypot(o2.col - c.col, o2.row - c.row) >= minSep)) out.push(c);
  }
  return out;
}

/** Coverage at several tower heights: share of the weights in sight and the area (pixels) for each. */
export function coverageByHeight(o: { heights: Float32Array; n: number; res: number; col: number; row: number; weights: Float32Array; heightsM: number[] }) {
  const total = o.weights.reduce((a, b) => a + b, 0) || 1;
  return o.heightsM.map((hm) => {
    const m = viewshed({ heights: o.heights, n: o.n, res: o.res, col: o.col, row: o.row, towerH: hm });
    let px = 0;
    for (let i = 0; i < m.length; i++) px += m[i];
    return { h: hm, share: weightSeen(m, o.weights) / total, pixels: px };
  });
}

/**
 * The terrain profile between the tower and a point, with Earth curvature (k = 4/3) and the straight line of
 * sight from the antenna to a receiver `targetH` above the far point. `blockedAt` is the first distance where the
 * ground rises above that line (null when the point is in sight).
 */
export function losProfile(o: { heights: Float32Array; n: number; res: number; from: [number, number]; to: [number, number]; towerH: number; targetH?: number; samples?: number }) {
  const { heights, n, res, from, to, towerH } = o;
  const targetH = o.targetH ?? 2, S = o.samples ?? 120;
  const hAt = (c: number, r: number) => {
    const x0 = Math.max(0, Math.min(n - 2, Math.floor(c))), y0 = Math.max(0, Math.min(n - 2, Math.floor(r)));
    const fx = Math.min(1, Math.max(0, c - x0)), fy = Math.min(1, Math.max(0, r - y0));
    return (heights[y0 * n + x0] * (1 - fx) + heights[y0 * n + x0 + 1] * fx) * (1 - fy) + (heights[(y0 + 1) * n + x0] * (1 - fx) + heights[(y0 + 1) * n + x0 + 1] * fx) * fy;
  };
  const L = Math.hypot(to[0] - from[0], to[1] - from[1]) * res;
  const eye = hAt(from[0], from[1]) + towerH;
  const twoKR = 2 * K_REFRACTION * EARTH_R;
  const pts: { d: number; ground: number; sight: number }[] = [];
  const endGround = hAt(to[0], to[1]) - (L * L) / twoKR;
  let blockedAt: number | null = null;
  for (let i = 0; i <= S; i++) {
    const t = i / S, d = t * L;
    const ground = hAt(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t) - (d * d) / twoKR;
    const sight = eye + (endGround + targetH - eye) * t;
    if (blockedAt == null && i > 0 && i < S && ground > sight) blockedAt = d;
    pts.push({ d, ground, sight });
  }
  return { pts, length: L, blockedAt };
}

/**
 * The "how we compute" demo: a tower of `towerH` m, a person 2 m tall `distKm` away, and one hill (Gaussian,
 * `hillH` m high, at `hillAt` of the way). Same rule as the viewshed: ground drops by d²/(2kR) with the Earth's
 * curve, and the line of sight must clear the ground everywhere between.
 */
export interface LosDemo { pts: { d: number; ground: number; sight: number; flat: number }[]; length: number; blockedAt: number | null; byHill: boolean; curveDropM: number; horizonKm: number }
export function losDemo(towerH: number, distKm: number, hillAt: number, hillH: number, targetH = 2, samples = 160): LosDemo {
  const L = distKm * 1000, twoKR = 2 * K_REFRACTION * EARTH_R, w = L / 12;
  const ground = (d: number) => hillH * Math.exp(-(((d - hillAt * L) / w) ** 2)) - (d * d) / twoKR;
  const end = ground(L) + targetH;
  const pts: { d: number; ground: number; sight: number; flat: number }[] = [];
  let blockedAt: number | null = null;
  for (let i = 0; i <= samples; i++) {
    const d = (i / samples) * L, g = ground(d), s = towerH + (end - towerH) * (i / samples);
    if (blockedAt == null && i > 0 && i < samples && g > s) blockedAt = d;
    pts.push({ d, ground: g, sight: s, flat: -(d * d) / twoKR });
  }
  // the hill is to blame only if the line would clear flat (curved) ground without it
  const byHill: boolean = blockedAt != null && hillH > 0 && losDemo(towerH, distKm, hillAt, 0, targetH, samples).blockedAt == null;
  return { pts, length: L, blockedAt, byHill, curveDropM: (L * L) / twoKR, horizonKm: horizonKm(towerH, targetH) };
}
