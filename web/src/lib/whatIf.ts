import { rv } from './rules';
import { decide, type Criterion, type Decision, type Level, type ScoutCell, type Verdict } from './scout';

/**
 * "What would change this decision?" For each criterion that does not pass: its value, the limit and the gap,
 * then the smallest set of criteria that must change to reach the next verdict. Every statement is checked by
 * calling decide() on the changed inputs (no second copy of the rules). Tested in whatIf.test.ts, including a
 * property test over every cell.
 *
 * What a team can change: where it lands inside the cell (safety, flood) and how it plans access.
 * What it cannot: the terrain likeness rank and the human footprint of the place. Terrain is never "fixed".
 */
export interface DecideInput { cell: ScoutCell; rank: number | undefined; total: number; safe: number; water?: number | null }
export type Key = Criterion['key'];
export type Lever = 'another_spot' | 'access_plan' | 'fixed';
export const LEVER: Record<Key, Lever> = { science: 'fixed', pristine: 'fixed', safety: 'another_spot', flood: 'another_spot', access: 'access_plan' };

export interface Gap {
  key: Key;
  level: Level;
  /** The current value, in the criterion's unit (rank, %, km). */
  value: number;
  /** The limit to reach the next level up, same unit. */
  limit: number;
  /** The level that limit reaches. */
  to: Level;
  /** How far: positive, same unit (ranks to climb, percentage points, km). */
  gap: number;
  lever: Lever;
}
export interface Plan {
  verdict: Verdict;
  next: Verdict | null;
  gaps: Gap[];
  /** Criteria that must change to reach `next` (all of them, and only them). */
  needed: Key[];
  /** True when one of the needed criteria cannot be changed by the team: then another cell is the way. */
  blocked: boolean;
}

const NEXT: Record<Verdict, Verdict | null> = { nogo: 'conditional', conditional: 'go', go: null };
const up = (l: Level): Level => (l === 'fail' ? 'warn' : 'pass');
const pp = (x: number) => Math.round(x * 1000) / 10;

/** Value, limit and gap for one criterion that does not pass. */
function gapOf(c: Criterion, i: DecideInput): Gap {
  const to = up(c.level);
  const lever = LEVER[c.key];
  const human = (i.cell.built_pct ?? 0) + (i.cell.crop_pct ?? 0);
  switch (c.key) {
    case 'science': {
      const limit = Math.floor(rv('R-SCI', to === 'pass' ? 'pass' : 'warn') * i.total);
      const value = i.rank ?? i.total + 1;
      return { key: c.key, level: c.level, value, limit, to, gap: Math.max(0, value - limit), lever };
    }
    case 'safety': {
      const limit = pp(rv('R-SAFE', to === 'pass' ? 'pass' : 'warn'));
      const value = pp(i.safe);
      return { key: c.key, level: c.level, value, limit, to, gap: Math.max(0, Math.round((limit - value) * 10) / 10), lever };
    }
    case 'pristine': {
      if (i.cell.built_pct == null) return { key: c.key, level: c.level, value: NaN, limit: rv('R-FOOT', 'pass'), to, gap: NaN, lever };
      const limit = rv('R-FOOT', to === 'pass' ? 'pass' : 'warn');
      return { key: c.key, level: c.level, value: Math.round(human * 10) / 10, limit, to, gap: Math.round((human - limit) * 10) / 10, lever };
    }
    case 'access': {
      const limit = rv('R-ACCESS', 'pass');
      return { key: c.key, level: c.level, value: i.cell.km_muscat, limit, to, gap: i.cell.km_muscat - limit, lever };
    }
    case 'flood': {
      const limit = pp(rv('R-FLOOD', 'warn'));
      const value = pp(i.water ?? 0);
      return { key: c.key, level: c.level, value, limit, to, gap: Math.round((value - limit) * 10) / 10, lever };
    }
  }
}

/** The inputs moved so that each criterion in `keys` reaches its next level up (and nothing else changes). */
export function applyChanges(i: DecideInput, d: Decision, keys: Key[]): DecideInput {
  const out: DecideInput = { ...i, cell: { ...i.cell } };
  for (const k of keys) {
    const c = d.criteria.find((x) => x.key === k);
    if (!c || c.level === 'pass') continue;
    const to = up(c.level);
    if (k === 'science') out.rank = Math.max(1, Math.floor(rv('R-SCI', to === 'pass' ? 'pass' : 'warn') * i.total));
    if (k === 'safety') out.safe = rv('R-SAFE', to === 'pass' ? 'pass' : 'warn');
    if (k === 'pristine') {
      // pass: no footprint; warn: exactly the pass limit (which is below the warn limit)
      out.cell.built_pct = to === 'pass' ? 0 : rv('R-FOOT', 'pass');
      out.cell.crop_pct = 0;
    }
    if (k === 'access') out.cell.km_muscat = rv('R-ACCESS', 'pass');
    if (k === 'flood') out.water = 0;
  }
  return out;
}

export const run = (i: DecideInput) => decide(i.cell, i.rank, i.total, i.safe, i.water);

export function plan(i: DecideInput): Plan {
  const d = run(i);
  const next = NEXT[d.verdict];
  const gaps = d.criteria.filter((c) => c.level !== 'pass').map((c) => gapOf(c, i));
  if (!next) return { verdict: d.verdict, next, gaps, needed: [], blocked: false };
  // to leave NO-GO every fail must rise; to reach GO every caution must rise. Nothing less is enough.
  const needLevel: Level = d.verdict === 'nogo' ? 'fail' : 'warn';
  const needed = d.criteria.filter((c) => c.level === needLevel).map((c) => c.key);
  // check it with decide(): the change gives the promised verdict
  if (run(applyChanges(i, d, needed)).verdict !== next) throw new Error('whatIf: plan does not reach the next verdict');
  return { verdict: d.verdict, next, gaps, needed, blocked: needed.some((k) => LEVER[k] === 'fixed') };
}
