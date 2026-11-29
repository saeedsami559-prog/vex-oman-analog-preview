import { describe, expect, it } from 'vitest';
import { builtDensity, flattenBuilt } from './terrainCity';

const grid = (n: number, f: (c: number, r: number) => number) => {
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = f(c, r);
  return { h, n, res: 30, x0: 0, z0: 0 };
};

describe('flattenBuilt', () => {
  it('removes a roof lump where buildings stand', () => {
    const g = grid(9, (c, r) => (c === 4 && r === 4 ? 112 : 100));
    const b = new Float32Array([120, 120, 25, 25, 0, 0]); // one big block on node (4, 4)
    const out = flattenBuilt(g, b);
    expect(out[4 * 9 + 4]).toBeCloseTo(100, 0);
  });
  it('leaves open ground and real slopes alone', () => {
    const g = grid(9, (c) => 100 + c * 5); // a steady slope
    expect(flattenBuilt(g, new Float32Array([]))).toBe(g.h);
    const b = new Float32Array([120, 120, 25, 25, 0, 0]);
    const out = flattenBuilt(g, b);
    for (let i = 0; i < out.length; i++) expect(out[i]).toBeCloseTo(g.h[i], 3);
    expect(out[0]).toBe(100);
  });
  it('measures built density', () => {
    const g = grid(5, () => 0);
    const d = builtDensity(g, new Float32Array([60, 60, 30, 30, 0, 0]));
    expect(d[2 * 5 + 2]).toBeGreaterThan(0.4);
    expect(d[0]).toBe(0);
  });
});
