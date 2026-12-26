import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compareOpinions, differs, tier } from './opinions';
import { ranksFor, type ScoutCell, type ScoutGrid } from './scout';

const F = ['slope', 'roughness', 'relief', 'aridity', 'dry_air', 'thermal_swing'];
const cell = (aiRank: number | null, z = [0.1, 0.2, 0.1, 2.5, -1.2, 0.3]): ScoutCell => ({
  id: 'x', lat: 23, lon: 57, land_frac: 1, slope_deg: 5, roughness_m: 1, relief_m: 100, elev_min: 0, elev_max: 1, elev_mean: 1, built_pct: 0, crop_pct: 0,
  km_muscat: 100, mars: {}, mars_best: null, mars_score: null, moon_score: null, heightmap: null,
  ai: aiRank == null ? undefined : { moon: { p: 20, nn: [], z, rank: aiRank } },
});

describe('why the two opinions differ', () => {
  it('tiers', () => { expect([tier(0.15), tier(0.16), tier(0.5), tier(0.51)]).toEqual(['strong', 'middle', 'middle', 'weak']); });
  it('agreement both ways', () => {
    expect(compareOpinions(cell(10), 'moon', F, 5, 400, 400).state).toBe('agree_high');
    expect(compareOpinions(cell(390), 'moon', F, 300, 400, 400).state).toBe('agree_low');
    expect(compareOpinions(cell(150), 'moon', F, 5, 400, 400).state).toBe('mixed');
  });
  it('disagreement in both directions, with the biggest differences first and checks for them', () => {
    const a = compareOpinions(cell(300), 'moon', F, 4, 449, 449);
    expect(a.state).toBe('differ_terrain');
    expect(a.facts.map((f) => f.feature)).toEqual(['aridity', 'dry_air']);
    expect(a.facts[0].group).toBe('climate');
    expect(a.close.map((f) => f.feature)).toEqual(['slope', 'roughness', 'relief']);
    expect(a.checks).toEqual(['aridity', 'dry_air']);
    expect(differs(a.state)).toBe(true);
    expect(compareOpinions(cell(3), 'moon', F, 400, 449, 449).state).toBe('differ_ai');
  });
  it('missing AI data or rank', () => {
    expect(compareOpinions(cell(null), 'moon', F, 4, 449, 449).state).toBe('no_ai');
    expect(compareOpinions(cell(5), 'moon', F, undefined, 449, 449).state).toBe('no_rank');
    expect(differs('no_ai')).toBe(false);
  });
  it('Jebel Shams: #4 of 449 on terrain for the Moon, #301 in the AI, flagged from its stored values', () => {
    const g = JSON.parse(readFileSync('public/data/oman_grid.json', 'utf8')) as ScoutGrid;
    const r = ranksFor(g.cells, 'moon', null);
    const c = g.cells.find((x) => x.id === 'cn2312_05738')!;
    const aiTotal = g.cells.filter((x) => x.ai?.moon).length;
    const o = compareOpinions(c, 'moon', g.ai!.features, r.get(c.id), r.size, aiTotal);
    expect([o.terrainRank, o.terrainTotal, o.aiRank]).toEqual([4, 449, 301]);
    expect(o.state).toBe('differ_terrain');
    expect(o.facts.length).toBeGreaterThan(0);
  });
});
