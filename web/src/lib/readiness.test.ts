import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { afternoon, rateMonth, readiness, type ClimateFile } from './readiness';
import { rv } from './rules';
import type { ScoutGrid } from './scout';

describe('readiness calendar', () => {
  it('afternoon temperature is the mean plus half the daily range', () => { expect(afternoon(30, 12)).toBe(36); });
  it('heat thresholds at, below and above', () => {
    const c = rv('R-CAL-HEAT', 'caution'), u = rv('R-CAL-HEAT', 'unsuitable');
    expect(rateMonth(0, c, 0, 1, 0).level).toBe('caution');
    expect(rateMonth(0, c - 0.1, 0, 1, 0).level).toBe('ok');
    expect(rateMonth(0, u, 0, 1, 0).level).toBe('no');
    expect(rateMonth(0, u - 0.1, 0, 1, 0).level).toBe('caution');
  });
  it('wind and rain, with every reason listed', () => {
    const r = rateMonth(5, 20, 0, rv('R-CAL-WIND', 'caution'), rv('R-CAL-RAIN', 'caution'));
    expect(r.level).toBe('caution');
    expect(r.reasons.map((x) => x.key)).toEqual(['wind', 'rain']);
    expect(rateMonth(5, 20, 0, rv('R-CAL-WIND', 'unsuitable'), 0).level).toBe('no');
    expect(rateMonth(5, 20, 0, 1, null).reasons).toEqual([]);
  });
  it('agrees with the existing "best months" text: the coolest window is never hotter than another month', () => {
    const g = JSON.parse(readFileSync('public/data/oman_grid.json', 'utf8')) as ScoutGrid;
    const clim = JSON.parse(readFileSync('public/data/cell_climate.json', 'utf8')) as ClimateFile;
    let n = 0;
    const rank = { ok: 0, caution: 1, no: 2 };
    for (const c of g.cells) {
      const m = readiness(c, clim.cells[c.id]);
      if (!m || !c.env) continue;
      n++;
      const heatLevel = (i: number) => rank[rateMonth(i, c.env!.t2m_monthly[i], clim.cells[c.id].t_range[i], 0, 0).level];
      const best = Math.max(...c.env.coolest.map(heatLevel));
      const worst = Math.max(...m.map((_, i) => heatLevel(i)));
      expect(best).toBeLessThanOrEqual(worst);
      expect(Math.min(...c.env.coolest.map(heatLevel))).toBe(Math.min(...m.map((_, i) => heatLevel(i))));
    }
    expect(n).toBeGreaterThan(400);
  });
});
