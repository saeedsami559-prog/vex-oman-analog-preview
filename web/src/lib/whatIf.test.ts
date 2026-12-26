import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyChanges, plan, run, type DecideInput } from './whatIf';
import { ranksFor, type Body, type ScoutCell, type ScoutGrid } from './scout';

const cell = (o: Partial<ScoutCell> = {}): ScoutCell => ({
  id: 'x', lat: 23, lon: 57, land_frac: 1, slope_deg: 5, roughness_m: 1, relief_m: 100, elev_min: 0, elev_max: 1, elev_mean: 1,
  built_pct: 0, crop_pct: 0, km_muscat: 100, mars: {}, mars_best: null, mars_score: null, moon_score: null, heightmap: null, ...o,
});

describe('what would change this decision', () => {
  it('a GO needs nothing', () => {
    const p = plan({ cell: cell(), rank: 1, total: 100, safe: 0.9 });
    expect(p).toMatchObject({ verdict: 'go', next: null, needed: [], gaps: [] });
  });
  it('NO-GO from steep ground: one changeable criterion, with value, limit and gap', () => {
    const p = plan({ cell: cell(), rank: 5, total: 100, safe: 0.1 });
    expect(p.verdict).toBe('nogo');
    expect(p.next).toBe('conditional');
    expect(p.needed).toEqual(['safety']);
    expect(p.blocked).toBe(false);
    expect(p.gaps[0]).toMatchObject({ key: 'safety', value: 10, limit: 15, gap: 5, to: 'warn', lever: 'another_spot' });
  });
  it('a low terrain rank is fixed: the way is another cell', () => {
    const p = plan({ cell: cell(), rank: 90, total: 100, safe: 0.9 });
    expect(p.needed).toEqual(['science']);
    expect(p.blocked).toBe(true);
    expect(p.gaps[0]).toMatchObject({ key: 'science', value: 90, limit: 50, gap: 40, lever: 'fixed' });
  });
  it('CONDITIONAL to GO needs every caution, including distance (access planning)', () => {
    const p = plan({ cell: cell({ km_muscat: 600 }), rank: 30, total: 100, safe: 0.9, water: 0.05 });
    expect(p.verdict).toBe('conditional');
    expect(p.needed.sort()).toEqual(['access', 'flood', 'science']);
    expect(p.gaps.find((g) => g.key === 'access')).toMatchObject({ value: 600, limit: 450, gap: 150, lever: 'access_plan' });
  });

  it('property: for every cell, Moon and Mars, the stated change gives the promised verdict, and nothing smaller does', () => {
    const g = JSON.parse(readFileSync('public/data/oman_grid.json', 'utf8')) as ScoutGrid;
    const L = JSON.parse(readFileSync('public/data/cell_layers.json', 'utf8'));
    let checked = 0;
    for (const body of ['moon', 'mars'] as Body[]) {
      const r = ranksFor(g.cells, body, null);
      for (const c of g.cells) {
        if (c.safe_pct == null) continue;
        const w = L.cells[c.id]?.water_seasonal_pct;
        const i: DecideInput = { cell: c, rank: r.get(c.id), total: r.size, safe: c.safe_pct / 100, water: w == null ? null : w / 100 };
        const p = plan(i);
        const d = run(i);
        expect(d.verdict).toBe(p.verdict);
        if (!p.next) continue;
        expect(run(applyChanges(i, d, p.needed)).verdict).toBe(p.next);
        for (const k of p.needed) expect(run(applyChanges(i, d, p.needed.filter((x) => x !== k))).verdict).toBe(p.verdict);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(700);
  });
});
