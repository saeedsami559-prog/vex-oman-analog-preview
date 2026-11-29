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
