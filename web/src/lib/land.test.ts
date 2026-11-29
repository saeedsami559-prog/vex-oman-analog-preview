import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { binOf, cellAt, landChecks, logitOf, nearestTown, parseLatLon, scoreLand, type LandModel, type PlotFeatures } from './land';

const model = JSON.parse(readFileSync(new URL('../../public/data/land_model.json', import.meta.url), 'utf-8')) as LandModel;

describe('land model parity with the Python pipeline', () => {
  it('reproduces every check logit written by land_model.py', () => {
    expect(model.checks.length).toBeGreaterThan(5);
    for (const c of model.checks) expect(logitOf(model, c.x)).toBeCloseTo(c.logit, 3);
  });
  it('bins like numpy searchsorted(side="right")', () => {
    expect(binOf([1, 2, 3], 0.5)).toBe(0);
    expect(binOf([1, 2, 3], 1)).toBe(1);
    expect(binOf([1, 2, 3], 2.5)).toBe(2);
    expect(binOf([1, 2, 3], 9)).toBe(3);
  });
  it('scores raw features with the drain transform and returns one contribution per feature', () => {
    const raw = { slope: 1, relief: 10, tpi: 0, drain: 0.05, water: 0, elev: 120, heat: 55, town: 3, paved: 0.5, track: 0.3 };
    const s = scoreLand(model, raw);
    const x = model.features.map((f) => (f.transform ? Math.log10((raw as Record<string, number>)[f.name] + 0.01) : (raw as Record<string, number>)[f.name]));
    expect(s.logit).toBeCloseTo(logitOf(model, x), 6);
    expect(s.contributions).toHaveLength(model.features.length);
    expect(s.percentile).toBeGreaterThanOrEqual(0);
    expect(s.percentile).toBeLessThanOrEqual(100);
  });
  it('ranks a plot near a town and a road above a remote one', () => {
    const near = scoreLand(model, { slope: 1, relief: 10, tpi: 0, drain: 0.05, water: 0, elev: 120, heat: 52, town: 1, paved: 0.2, track: 0.1 });
    const far = scoreLand(model, { slope: 1, relief: 10, tpi: 0, drain: 0.05, water: 0, elev: 120, heat: 52, town: 40, paved: 25.5, track: 25.5 });
    expect(near.percentile).toBeGreaterThan(far.percentile);
  });
  it('reports its validation honestly', () => {
    expect(model.validation.auc_gam_mean).toBeGreaterThan(0.6);
    expect(model.validation.auc_boosting_mean).toBeGreaterThan(0.6);
  });
});

describe('rules', () => {
  const f = (over: Partial<PlotFeatures>): PlotFeatures => ({ slope: 2, relief: 10, tpi: 0, drain: 0.05, water: 0, elev: 100, heat: 50, town: 2, paved: 0.4, track: 0.2, row: 0, col: 0, ...over });
  it('vetoes a wadi channel even when everything else is fine', () => {
    expect(landChecks(f({ drain: 30 }), { wadiM: 0 }).find((c) => c.key === 'flood')?.level).toBe('bad');
  });
  it('warns about a nearby wadi and seasonal water', () => {
    expect(landChecks(f({}), { wadiM: 200 }).find((c) => c.key === 'flood')?.code).toBe('wadiNear');
    expect(landChecks(f({ water: 12 }), { wadiM: null }).find((c) => c.key === 'flood')?.code).toBe('water');
  });
  it('grades slope and road access', () => {
    expect(landChecks(f({ slope: 20 }), { wadiM: null }).find((c) => c.key === 'slope')?.level).toBe('bad');
    expect(landChecks(f({ paved: 8, track: 0.5 }), { wadiM: null }).find((c) => c.key === 'access')?.code).toBe('track');
    expect(landChecks(f({ paved: 25.5, track: 25.5 }), { wadiM: null }).find((c) => c.key === 'access')?.level).toBe('bad');
  });
});

describe('locations', () => {
  it('reads coordinates and Google Maps links', () => {
    expect(parseLatLon('23.62, 57.56')).toEqual([23.62, 57.56]);
    expect(parseLatLon('23.62 57.56')).toEqual([23.62, 57.56]);
    expect(parseLatLon('https://www.google.com/maps/@23.5859,58.4059,15z')).toEqual([23.5859, 58.4059]);
    expect(parseLatLon('https://maps.google.com/?q=23.1,57.2')).toEqual([23.1, 57.2]);
    expect(parseLatLon('hello')).toBeNull();
  });
  it('finds the cell holding a point and nothing outside the grid', () => {
    const cells = [{ lat: 23.625, lon: 57.625 }, { lat: 23.375, lon: 57.625 }];
    expect(cellAt(cells, 23.6, 57.6)).toBe(cells[0]);
    expect(cellAt(cells, 30, 50)).toBeNull();
  });
  it('finds the nearest town', () => {
    const n = nearestTown([['A', null, 23, 57, 1], ['B', null, 24, 58, 1]], 23.01, 57.0);
    expect(n?.town[0]).toBe('A');
    expect(n!.km).toBeCloseTo(1.11, 1);
  });
});
