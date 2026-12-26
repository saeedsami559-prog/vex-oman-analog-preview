import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { beatsModel, METHODS, type AiEval } from './aiEval';

const E = JSON.parse(readFileSync('public/data/ai_eval.json', 'utf8')) as AiEval;

describe('AI test with baselines', () => {
  it('has every method for both bodies, with ten hidden sites each', () => {
    for (const b of ['moon', 'mars'] as const) {
      for (const m of METHODS) expect(E.bodies[b].methods[m].n).toBe(10);
      expect(Object.keys(E.bodies[b].sites)).toHaveLength(10);
    }
  });
  it('the published leave-one-out uses the honest folds', () => {
    const g = JSON.parse(readFileSync('public/data/oman_grid.json', 'utf8'));
    for (const b of ['moon', 'mars'] as const) {
      for (const r of g.ai.validation[b].leave_one_out) expect(r.beats_pct).toBe(E.bodies[b].sites[r.id].model);
    }
  });
  it('names the baselines that beat the model', () => {
    const row = (c: number, m: number) => ({ n: 10, median_pct: m, top10_share: c / 10, top10_count: c, median_ci95: [0, 0] as [number, number], top10_ci95: [0, 0] as [number, number] });
    expect(beatsModel({ model: row(3, 50), model_before: row(3, 40), terrain_only: row(1, 60), climate_only: row(5, 70), nearest_one: row(3, 51), random: row(1, 30) })).toEqual(['climate_only', 'nearest_one']);
  });
});
