/**
 * Flatten the ground under built-up areas for drawing.
 *
 * NASADEM and the SRTM-based tiles are surface models: in a dense city the radar saw roofs, so the "ground"
 * has lumps where the blocks stand, and drawn buildings then sink into them or sit on bumps. Where mapped
 * footprints cover a good share of a grid node's area, the height is replaced by a morphological opening
 * (local minimum, then local maximum, over a 3 x 3 window): lumps narrower than the window go, real slopes
 * and hills stay. Blended by built density, so open ground is untouched. Drawing only: every number the
 * site shows still comes from the original heights.
 */
export interface Grid { h: Float32Array; n: number; res: number; x0: number; z0: number }

/** Built share (0..1) per node from footprints [x, z, length, width, ...] (6 numbers per building, metres). */
export function builtDensity(g: Grid, buildings: Float32Array): Float32Array {
  const d = new Float32Array(g.n * g.n);
  const cellA = g.res * g.res;
  for (let i = 0; i < buildings.length / 6; i++) {
    const c = Math.round((buildings[i * 6] - g.x0) / g.res), r = Math.round((buildings[i * 6 + 1] - g.z0) / g.res);
    if (c < 0 || r < 0 || c >= g.n || r >= g.n) continue;
    d[r * g.n + c] += (buildings[i * 6 + 2] * buildings[i * 6 + 3]) / cellA;
  }
  // a node also counts half of its busiest neighbour: a node's area overlaps its neighbours'
  const out = new Float32Array(g.n * g.n);
  for (let r = 0; r < g.n; r++) for (let c = 0; c < g.n; c++) {
    let m = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if ((dr || dc) && rr >= 0 && cc >= 0 && rr < g.n && cc < g.n) m = Math.max(m, d[rr * g.n + cc]);
    }
    out[r * g.n + c] = Math.min(1, Math.max(d[r * g.n + c], m * 0.5));
  }
  return out;
}

const pass = (h: Float32Array, n: number, f: (a: number, b: number) => number) => {
  const o = new Float32Array(h.length);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let v = h[r * n + c];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < n && cc < n) v = f(v, h[rr * n + cc]);
    }
    o[r * n + c] = v;
  }
  return o;
};

/** Heights with building lumps removed where the ground is built up (returns a new array; `h` is not changed). */
export function flattenBuilt(g: Grid, buildings: Float32Array | null | undefined, full = 0.25): Float32Array {
  if (!buildings || !buildings.length) return g.h;
  const dens = builtDensity(g, buildings);
  let any = false;
  for (let i = 0; i < dens.length; i++) if (dens[i] > 0.02) { any = true; break; }
  if (!any) return g.h;
  const opened = pass(pass(g.h, g.n, Math.min), g.n, Math.max);
  const out = new Float32Array(g.h.length);
  for (let i = 0; i < out.length; i++) {
    const w = Math.min(1, dens[i] / full);
    out[i] = g.h[i] + (Math.min(g.h[i], opened[i]) - g.h[i]) * w;
  }
  return out;
}
