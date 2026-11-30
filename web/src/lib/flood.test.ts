import { describe, expect, it } from 'vitest';
import { accumulation, computeHand, floodMask, receivers } from './flood';

// a valley running north to south along column 4, sloping down to the south; the sides rise 5 m per column
const n = 9;
const h = new Float32Array(n * n);
for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = 100 - r + 5 * Math.abs(c - 4);

describe('flash-flood illustration (HAND)', () => {
  it('sends water down the steepest slope and gathers it in the valley', () => {
    const rec = receivers(h, n);
    expect(rec[0 * n + 2]).toBe(0 * n + 3); // from the side, straight towards the valley (5 m drop beats 4.2 m diagonally)
    const acc = accumulation(h, n, rec);
    expect(acc[(n - 1) * n + 4]).toBeGreaterThan(acc[0 * n + 4]);
  });
  it('measures each pixel against the wadi bed it drains into', () => {
    const f = computeHand(h, n, { minArea: 6 });
    expect(f.channel[(n - 1) * n + 4]).toBe(1);
    expect(f.hand[(n - 1) * n + 4]).toBe(0);
    expect(f.hand[6 * n + 6]).toBeGreaterThan(f.hand[6 * n + 5]);
    expect(f.hand[6 * n + 5]).toBeGreaterThan(0);
  });
  it('floods more ground as the water rises, deepest in the bed', () => {
    const f = computeHand(h, n, { minArea: 6 });
    const low = floodMask(f, 2), high = floodMask(f, 12);
    expect(high.areaPx).toBeGreaterThan(low.areaPx);
    expect(low.data[(n - 1) * n + 4]).toBe(255);
    expect(floodMask(f, 0).areaPx).toBe(0);
  });
  it('takes surface water seen by Landsat as a wadi bed', () => {
    const water = new Uint8Array(n * n); water[2 * n + 0] = 40;
    expect(computeHand(h, n, { minArea: 1000, water }).channel[2 * n + 0]).toBe(1);
  });
});
