import { describe, expect, it } from 'vitest';
import { line, nearestSafe, routeStats, ROVER_MPH, safeRoute, straightRoute, type Px } from './rover';

const n = 10;
// flat ground with a steep wall down column 5, except a gap at row 8
const slope = new Float32Array(n * n);
for (let r = 0; r < n; r++) if (r !== 8) slope[r * n + 5] = 40;

describe('rover traverse planning', () => {
  it('draws straight legs cell by cell', () => {
    expect(line([0, 0], [3, 0])).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
    expect(straightRoute([[0, 0], [2, 0], [2, 2]] as Px[])).toHaveLength(5);
  });
  it('measures the route: length, steepest point, hazard share, drive time', () => {
    const s = routeStats(straightRoute([[0, 2], [9, 2]]), slope, n, 100);
    expect(s.lengthM).toBe(900);
    expect(s.maxSlope).toBe(40);
    expect(s.hazardPct).toBeCloseTo(10);
    expect(s.hours).toBeCloseTo(900 / ROVER_MPH);
  });
  it('finds a safer way round the wall, through the gap', () => {
    const r = safeRoute([[0, 2], [9, 2]], slope, n)!;
    expect(r).not.toBeNull();
    expect(routeStats(r, slope, n, 100).maxSlope).toBeLessThan(25);
    expect(r.some(([c, row]) => c === 5 && row === 8)).toBe(true);
  });
  it('moves a waypoint off steep ground to the nearest safe pixel', () => {
    expect(nearestSafe([5, 2], slope, n)).toEqual([4, 2]);
    expect(safeRoute([[5, 2], [9, 2]], slope, n)).not.toBeNull();
  });
  it('says when there is no safe way', () => {
    const wall = new Float32Array(n * n);
    for (let r = 0; r < n; r++) wall[r * n + 5] = 40;
    expect(safeRoute([[0, 2], [9, 2]], wall, n)).toBeNull();
  });
});
