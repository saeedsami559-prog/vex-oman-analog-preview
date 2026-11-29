import { describe, expect, it } from 'vitest';
import { landTour, nearestNeighbours, towerTour } from './tours';

const say = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`;
const bld = (pts: [number, number][]) => new Float32Array(pts.flatMap(([x, z]) => [x, z, 10, 10, 0, 6]));

describe('tours', () => {
  it('finds the neighbours beyond the plot', () => {
    const b = bld([[10, 0], [200, 0], [210, 10], [220, -10], [900, 0]]);
    const n = nearestNeighbours(b, 0, 0)!;
    expect(n.count).toBe(3);
    expect(Math.round(n.x)).toBe(210);
    expect(nearestNeighbours(null, 0, 0)).toBeNull();
    expect(nearestNeighbours(bld([[10, 0]]), 0, 0)).toBeNull();
  });
  it('plans a land tour that circles the plot low and ends over the house', () => {
    const t = landTour({ x: 0, z: 0 }, [{ kind: 'road', x: 300, z: 0, m: 300 }, { kind: 'wadi', x: 0, z: 500, m: 500 }], bld([[200, 0]]), say);
    expect(t[0].orbit).toBeGreaterThan(0);
    expect(t.map((p) => p.label.split('{')[0])).toEqual(['tour.land.plot', 'tour.land.neighbours', 'tour.land.wadi', 'tour.land.road', 'tour.land.house']);
    expect(t[t.length - 1].agl).toBeLessThan(40);
    expect(t.every((p) => (p.agl ?? 0) <= 140)).toBe(true);
  });
  it('plans a tower tour: antenna, the farthest town in sight, the nearest hidden one', () => {
    const t = towerTour({ x: 0, z: 0, h: 45 }, [{ name: 'Near', x: 100, z: 0 }, { name: 'Far', x: 5000, z: 0 }], [{ name: 'Hid', x: 2000, z: 0 }, { name: 'Hid2', x: 9000, z: 0 }], say);
    expect(t[0].agl).toBe(65);
    expect(t[1].label).toContain('Far');
    expect(t[2].label).toContain('"Hid"');
    expect(t).toHaveLength(4);
  });
});
