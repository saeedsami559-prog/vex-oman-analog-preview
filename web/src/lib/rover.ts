/**
 * Plan a rover traverse, as mission planners do for Perseverance: waypoints on the cell's slope map, the route's
 * length, its steepest point and how much of it crosses risky ground, the drive time at Perseverance's top speed
 * (0.152 km/h, NASA), and a safer route found with A* that avoids slopes over the hazard limit. Pure; tested in
 * rover.test.ts.
 */
import { HAZARD_DEG, SAFE_DEG } from './scout';

export const ROVER_MPH = 152; // metres per hour, Perseverance's top speed on flat ground (NASA)
export type Px = [number, number]; // [col, row] on the heightmap

/** Cells of the straight line between two pixels (Bresenham). */
export function line(a: Px, b: Px): Px[] {
  const out: Px[] = [];
  let [x0, y0] = a; const [x1, y1] = b;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}

export interface RouteStats { lengthM: number; maxSlope: number; riskyPct: number; hazardPct: number; hours: number }

export function routeStats(path: Px[], slope: Float32Array, n: number, res: number): RouteStats {
  let len = 0, max = 0, risky = 0, hazard = 0;
  for (let i = 0; i < path.length; i++) {
    const [c, r] = path[i];
    const s = slope[r * n + c];
    max = Math.max(max, s);
    if (s >= SAFE_DEG) risky++;
    if (s >= HAZARD_DEG) hazard++;
    if (i) len += Math.hypot(c - path[i - 1][0], r - path[i - 1][1]) * res;
  }
  const k = Math.max(1, path.length);
  return { lengthM: len, maxSlope: max, riskyPct: (risky / k) * 100, hazardPct: (hazard / k) * 100, hours: len / ROVER_MPH };
}

/** The straight route through the waypoints. */
export const straightRoute = (pts: Px[]): Px[] => pts.flatMap((p, i) => (i ? line(pts[i - 1], p).slice(1) : [p]));

/** The nearest pixel (within `r`) whose slope is under the hazard limit, or null. */
export function nearestSafe(p: Px, slope: Float32Array, n: number, r = 6): Px | null {
  let best: Px | null = null, bd = Infinity;
  for (let dr = -r; dr <= r; dr++) for (let dc = -r; dc <= r; dc++) {
    const c = p[0] + dc, w = p[1] + dr;
    if (c < 0 || w < 0 || c >= n || w >= n || slope[w * n + c] >= HAZARD_DEG) continue;
    const d = dc * dc + dr * dr;
    if (d < bd) { bd = d; best = [c, w]; }
  }
  return best;
}

/**
 * A* between two pixels on 8 neighbours, with a binary heap. Cost = distance x (1 + 4 when the slope is over the
 * safe limit); ground over the hazard limit is impassable. A waypoint on steep ground moves to the nearest safe
 * pixel. Returns null when no safe way exists.
 */
export function safePath(a0: Px, b0: Px, slope: Float32Array, n: number): Px[] | null {
  const a = nearestSafe(a0, slope, n), b = nearestSafe(b0, slope, n);
  if (!a || !b) return null;
  const cost = (i: number) => (slope[i] >= HAZARD_DEG ? Infinity : slope[i] >= SAFE_DEG ? 5 : 1);
  const g = new Float64Array(n * n).fill(Infinity);
  const from = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  const s = a[1] * n + a[0], goal = b[1] * n + b[0];
  const h = (i: number) => Math.hypot((i % n) - b[0], Math.floor(i / n) - b[1]);
  // binary min-heap of [f, index]
  const hf: number[] = [], hi: number[] = [];
  const push = (f: number, i: number) => {
    let k = hf.length; hf.push(f); hi.push(i);
    while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= hf[k]) break; [hf[p], hf[k]] = [hf[k], hf[p]]; [hi[p], hi[k]] = [hi[k], hi[p]]; k = p; }
  };
  const pop = () => {
    const top = hi[0], lf = hf.pop()!, li = hi.pop()!;
    if (hf.length) {
      hf[0] = lf; hi[0] = li;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < hf.length && hf[l] < hf[m]) m = l;
        if (r < hf.length && hf[r] < hf[m]) m = r;
        if (m === k) break;
        [hf[m], hf[k]] = [hf[k], hf[m]]; [hi[m], hi[k]] = [hi[k], hi[m]]; k = m;
      }
    }
    return top;
  };
  g[s] = 0; push(h(s), s);
  while (hf.length) {
    const cur = pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cc = cur % n, cr = Math.floor(cur / n);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nc = cc + dc, nr = cr + dr;
      if (nc < 0 || nr < 0 || nc >= n || nr >= n) continue;
      const ni = nr * n + nc;
      const w = cost(ni);
      if (w === Infinity || closed[ni]) continue;
      const ng = g[cur] + (dr && dc ? Math.SQRT2 : 1) * w;
      if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; push(ng + h(ni), ni); }
    }
  }
  if (!Number.isFinite(g[goal])) return null;
  const out: Px[] = [];
  for (let i = goal; i !== -1; i = from[i]) out.push([i % n, Math.floor(i / n)]);
  return out.reverse();
}

/** A safer route through all the waypoints, or null if one leg has no safe way. */
export function safeRoute(pts: Px[], slope: Float32Array, n: number): Px[] | null {
  const out: Px[] = [];
  for (let i = 1; i < pts.length; i++) {
    const leg = safePath(pts[i - 1], pts[i], slope, n);
    if (!leg) return null;
    out.push(...(i > 1 ? leg.slice(1) : leg));
  }
  return out.length ? out : null;
}
