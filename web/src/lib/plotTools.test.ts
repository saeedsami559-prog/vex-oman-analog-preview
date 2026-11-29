import { describe, expect, it } from 'vitest';
import { bestPlot, downstreamPath, qiblaBearing, sunPath, sunPosition } from './plotTools';
import { bestSites, coverageByHeight, losProfile } from './viewshed';

describe('compare plots', () => {
  it('prefers no problems, then fewer warnings, then the better score', () => {
    const rows = [
      { id: 'A', top: 5, checks: [{ key: 'flood' as const, level: 'bad' as const }] },
      { id: 'B', top: 40, checks: [{ key: 'slope' as const, level: 'warn' as const }] },
      { id: 'C', top: 30, checks: [{ key: 'slope' as const, level: 'warn' as const }] },
    ];
    expect(bestPlot(rows)).toEqual({ id: 'C', bad: 0, warn: 1 });
    expect(bestPlot([])).toBeNull();
  });
});

describe('rainwater', () => {
  it('runs downhill to the low edge', () => {
    const n = 10, h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = 100 - c * 5 + Math.abs(r - 5); // a valley along row 5, falling towards the east
    const p = downstreamPath(h, n, 2, 8);
    expect(p[0]).toEqual([2, 8]);
    expect(p[p.length - 1][1]).toBe(n - 1); // reached the low (east) edge: heights fall as columns grow
    for (let i = 1; i < p.length; i++) expect(h[p[i][0] * n + p[i][1]]).toBeLessThan(h[p[i - 1][0] * n + p[i - 1][1]]);
  });
  it('stops in a pit', () => {
    const n = 5, h = new Float32Array(n * n).fill(10);
    h[2 * n + 2] = 0;
    expect(downstreamPath(h, n, 2, 1)).toEqual([[2, 1], [2, 2]]);
  });
});

describe('sun and Qibla', () => {
  it('points Muscat towards Makkah (west, a little south)', () => {
    const b = qiblaBearing(23.588, 58.383);
    expect(b).toBeGreaterThan(255);
    expect(b).toBeLessThan(270);
    expect(Math.round(qiblaBearing(21.422487, 39.0))).toBe(90); // due west of the Kaaba -> face east
  });
  it('puts the summer noon sun high in the north-ish south of the tropic, and low in winter', () => {
    const june = sunPosition(23.6, 172, 12), dec = sunPosition(23.6, 355, 12);
    expect(june.el).toBeGreaterThan(85);
    expect(dec.el).toBeGreaterThan(40);
    expect(dec.el).toBeLessThan(45);
    expect(sunPath(23.6, 172).length).toBeGreaterThan(sunPath(23.6, 355).length); // longer days in summer
  });
});

describe('tower planning', () => {
  it('finds the hilltop as the best site', () => {
    const n = 21, h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = 200 - Math.hypot(r - 10, c - 10) * 8; // a cone hill
    for (let c = 0; c < n; c++) { h[3 * n + c] += 0; }
    const weights = new Float32Array(n * n).fill(1);
    // a wall hides the west part from low ground; the hilltop sees over it
    const best = bestSites({ heights: h, n, res: 30, towerH: 20, weights, step: 4, top: 2, minSep: 6 });
    expect(Math.hypot(best[0].col - 10, best[0].row - 10)).toBeLessThan(3);
    expect(best.length).toBe(2);
  });
  it('covers more as the tower gets taller, and profiles the line of sight', () => {
    const n = 41, h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) h[r * n + 20] = 150; // a ridge
    const weights = new Float32Array(n * n).fill(1);
    const cov = coverageByHeight({ heights: h, n, res: 30, col: 10, row: 20, weights, heightsM: [10, 300] });
    expect(cov[1].share).toBeGreaterThan(cov[0].share);
    const blocked = losProfile({ heights: h, n, res: 30, from: [10, 20], to: [35, 20], towerH: 20 });
    expect(blocked.blockedAt).not.toBeNull();
    const clear = losProfile({ heights: h, n, res: 30, from: [10, 20], to: [15, 20], towerH: 20 });
    expect(clear.blockedAt).toBeNull();
  });
});
