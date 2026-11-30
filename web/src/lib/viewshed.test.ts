import { describe, expect, it } from 'vitest';
import { horizonKm, shareInSight, viewshed, losDemo } from './viewshed';

const flat = (n: number, v = 0) => new Float32Array(n * n).fill(v);

describe('viewshed', () => {
  it('sees everything over small flat ground', () => {
    const n = 21;
    const m = viewshed({ heights: flat(n), n, res: 30, col: 10, row: 10, towerH: 30 });
    expect(m.reduce((a, b) => a + b, 0)).toBe(n * n);
  });
  it('a ridge hides what lies behind it', () => {
    const n = 41, h = flat(n);
    for (let r = 0; r < n; r++) h[r * n + 25] = 200; // a north-south wall east of the tower
    const m = viewshed({ heights: h, n, res: 30, col: 10, row: 20, towerH: 30 });
    expect(m[20 * n + 20]).toBe(1); // in front of the wall
    expect(m[20 * n + 25]).toBe(1); // the wall top itself
    expect(m[20 * n + 35]).toBe(0); // behind it
  });
  it('the curved Earth hides far ground beyond the radio horizon', () => {
    const n = 401, res = 100; // 40 km of flat ground
    const m = viewshed({ heights: flat(n), n, res, col: 0, row: 200, towerH: 30, targetH: 2 });
    const hz = horizonKm(30, 2); // ~28 km
    expect(hz).toBeGreaterThan(27);
    expect(hz).toBeLessThan(30);
    expect(m[200 * n + 200]).toBe(1); // 20 km: in sight
    expect(m[200 * n + 350]).toBe(0); // 35 km: below the horizon
  });
  it('counts points in sight', () => {
    const mask = new Uint8Array([1, 0, 0, 1]);
    expect(shareInSight(mask, 2, [[0, 0], [1, 0], [1, 1], [5, 5]])).toEqual({ seen: 2, total: 3 });
  });
});

describe('line-of-sight demo', () => {
  it('lets a tall tower see over flat ground within its horizon and not beyond', () => {
    expect(losDemo(45, 20, 0.5, 0).blockedAt).toBeNull(); // horizon ~33.5 km
    const far = losDemo(45, 45, 0.5, 0);
    expect(far.blockedAt).not.toBeNull();
    expect(far.byHill).toBe(false);
    expect(far.curveDropM).toBeCloseTo((45000 ** 2) / (2 * (4 / 3) * 6371000), 3);
  });
  it('is blocked by a hill in the way, and a taller tower clears it', () => {
    expect(losDemo(30, 10, 0.4, 80).byHill).toBe(true);
    expect(losDemo(120, 10, 0.4, 60).blockedAt).toBeNull(); // the line passes ~73 m up over the 60 m hill
  });
});
