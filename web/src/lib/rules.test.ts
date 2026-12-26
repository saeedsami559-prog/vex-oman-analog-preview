import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import FILE from '../data/rules.json';
import { checkRules, rv, rule, RULES, asPct, CRITERION_RULE } from './rules';
import { decide, preScreen, ranksFor, slopeClass, type Body, type ScoutCell, type ScoutGrid } from './scout';
import { aiLevel } from './scoutAi';
import VERDICTS from './__fixtures__/verdicts.json';

const cell = (o: Partial<ScoutCell> = {}): ScoutCell => ({
  id: 'x', lat: 23, lon: 57, land_frac: 1, slope_deg: 5, roughness_m: 1, relief_m: 100, elev_min: 0, elev_max: 1, elev_mean: 1,
  built_pct: 0, crop_pct: 0, km_muscat: 100, mars: {}, mars_best: null, mars_score: null, moon_score: null, heightmap: null, ...o,
});
const level = (key: string, d: ReturnType<typeof decide>) => d.criteria.find((c) => c.key === key)?.level;
const EPS = 1e-6;

describe('rules file', () => {
  it('is valid: ids, values, units, meanings in both languages, honest basis', () => {
    expect(checkRules(FILE)).toEqual([]);
    expect(RULES.length).toBeGreaterThanOrEqual(8);
    for (const id of Object.values(CRITERION_RULE)) expect(rule(id).id).toBe(id);
  });
  it('rejects a broken file', () => {
    expect(checkRules({ version: 1, rules: [{ id: 'R-X', values: {}, unit: '', meaning: { en: 'a' }, basis: 'sourced' }] }).length).toBeGreaterThan(2);
    expect(checkRules({ version: 1, rules: [{ id: 'R-X', values: { a: 1 }, unit: 'u', meaning: { en: 'a', ar: 'ب' }, basis: 'team_assumption', source: { title: 't', url: 'https://x' } }] })).toEqual(['R-X: an assumption must not carry a source']);
    expect(() => rv('R-SCI', 'nope')).toThrow();
    expect(() => rule('R-NOPE')).toThrow();
  });
  it('shows shares as whole percentages', () => { expect(asPct(0.15)).toBe(15); expect(asPct(0.4)).toBe(40); });
});

describe('each threshold at, just below and just above its limit', () => {
  const N = 1000;
  it('R-SCI: rank share', () => {
    const at = (share: number) => level('science', decide(cell(), Math.round(share * N), N, 1));
    expect(at(rv('R-SCI', 'pass'))).toBe('pass');
    expect(at(rv('R-SCI', 'pass') + 0.001)).toBe('warn');
    expect(at(rv('R-SCI', 'pass') - 0.001)).toBe('pass');
    expect(at(rv('R-SCI', 'warn'))).toBe('warn');
    expect(at(rv('R-SCI', 'warn') + 0.001)).toBe('fail');
    expect(at(rv('R-SCI', 'warn') - 0.001)).toBe('warn');
    expect(level('science', decide(cell(), undefined, N, 1))).toBe('fail');
  });
  it('R-SAFE: safe ground share', () => {
    const at = (s: number) => level('safety', decide(cell(), 1, N, s));
    const p = rv('R-SAFE', 'pass'), w = rv('R-SAFE', 'warn');
    expect([at(p), at(p - EPS), at(p + EPS)]).toEqual(['pass', 'warn', 'pass']);
    expect([at(w), at(w - EPS), at(w + EPS)]).toEqual(['warn', 'fail', 'warn']);
  });
  it('R-FOOT: human footprint', () => {
    const at = (h: number) => level('pristine', decide(cell({ built_pct: h, crop_pct: 0 }), 1, N, 1));
    const p = rv('R-FOOT', 'pass'), w = rv('R-FOOT', 'warn');
    expect([at(p), at(p - EPS), at(p + EPS)]).toEqual(['warn', 'pass', 'warn']);
    expect([at(w), at(w - EPS), at(w + EPS)]).toEqual(['fail', 'warn', 'fail']);
    expect(level('pristine', decide(cell({ built_pct: null }), 1, N, 1))).toBe('warn');
  });
  it('R-ACCESS: distance from Muscat (never a fail)', () => {
    const at = (km: number) => level('access', decide(cell({ km_muscat: km }), 1, N, 1));
    const p = rv('R-ACCESS', 'pass');
    expect([at(p), at(p - 1), at(p + 1), at(5000)]).toEqual(['pass', 'pass', 'warn', 'warn']);
  });
  it('R-FLOOD: seasonal water', () => {
    const at = (w: number | null) => level('flood', decide(cell(), 1, N, 1, w));
    const v = rv('R-FLOOD', 'warn');
    expect([at(v), at(v - EPS), at(v + EPS), at(null)]).toEqual(['warn', 'pass', 'warn', undefined]);
  });
  it('R-SLOPE: slope classes', () => {
    const s = rv('R-SLOPE', 'safe'), h = rv('R-SLOPE', 'hazard');
    expect([slopeClass(s - EPS), slopeClass(s), slopeClass(s + EPS)]).toEqual(['pass', 'warn', 'warn']);
    expect([slopeClass(h - EPS), slopeClass(h), slopeClass(h + EPS)]).toEqual(['warn', 'fail', 'fail']);
  });
  it('R-AI-BAND: AI opinion bands', () => {
    const hi = rv('R-AI-BAND', 'high'), lo = rv('R-AI-BAND', 'low');
    expect([aiLevel(hi - EPS), aiLevel(hi), aiLevel(hi + EPS)]).toEqual(['mid', 'high', 'high']);
    expect([aiLevel(lo - EPS), aiLevel(lo), aiLevel(lo + EPS)]).toEqual(['low', 'mid', 'mid']);
  });
});

describe('moving the numbers changed nothing', () => {
  it("every cell's pre-screen verdict is the same as before, for the Moon and Mars", () => {
    const g = JSON.parse(readFileSync('public/data/oman_grid.json', 'utf8')) as ScoutGrid;
    const L = JSON.parse(readFileSync('public/data/cell_layers.json', 'utf8'));
    const before = VERDICTS as Record<string, Record<string, string | null>>;
    for (const body of ['moon', 'mars'] as Body[]) {
      const r = ranksFor(g.cells, body, null);
      const n = g.cells.filter((c) => r.has(c.id)).length;
      let same = 0;
      for (const c of g.cells) {
        const v = preScreen(c, r.get(c.id), n, L.cells[c.id]?.water_seasonal_pct ?? null)?.verdict ?? null;
        expect(v, `${body} ${c.id}`).toBe(before[body][c.id]);
        same++;
      }
      expect(same).toBe(Object.keys(before[body]).length);
    }
  });
  it('no copy of the thresholds is left in the decision code', () => {
    for (const f of ['src/lib/scout.ts', 'src/lib/scoutAi.ts']) {
      const code = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
      for (const lit of [/<= ?0\.15/, /<= ?0\.5\b/, />= ?0\.4\b/, />= ?0\.15/, /< ?1 \?/, /< ?5 \?/, /<= ?450/, /= ?0\.03/, /= 10;/, /= 25;/, /= 60;/, /= 35;/, /= 0\.5;/, /= 0\.8;/, /safe_pct < (15|40)/]) {
        expect(lit.test(code), `${f} ${lit}`).toBe(false);
      }
    }
  });
});
