import { rv } from './rules';
import { DIFFER_Z } from './scoutAi';
import type { Body, ScoutCell } from './scout';

/**
 * "Why do the two opinions differ?" The terrain rank (rules: slope, roughness and relief against the chosen
 * Moon or Mars target) and the AI rank (likeness to places experts chose on Earth, terrain AND climate) can
 * disagree. Everything here is built from the cell's stored values; nothing is typed in per cell.
 * Thresholds: rule R-DIFF. Tested in opinions.test.ts.
 */
export type OpinionState = 'agree_high' | 'agree_low' | 'differ_terrain' | 'differ_ai' | 'mixed' | 'no_ai' | 'no_rank';
export const TERRAIN_FEATURES = ['slope', 'roughness', 'relief'];
export const CLIMATE_FEATURES = ['aridity', 'dry_air', 'thermal_swing'];

export interface Fact { feature: string; z: number; group: 'terrain' | 'climate' }
export interface Opinions {
  state: OpinionState;
  terrainRank?: number;
  terrainTotal: number;
  aiRank?: number;
  aiTotal: number;
  /** The two or three biggest differences between the cell and the expert-chosen places the AI compares it with. */
  facts: Fact[];
  /** Terrain features where the cell is close to those places (|z| < DIFFER_Z). */
  close: Fact[];
  /** What a field team should check to settle it: one feature per check, at most three. */
  checks: string[];
}

const group = (f: string): Fact['group'] => (TERRAIN_FEATURES.includes(f) ? 'terrain' : 'climate');

/** Classify one share (rank / total): 'strong' in the top R-DIFF strong, 'weak' below the top R-DIFF weak. */
export function tier(share: number): 'strong' | 'middle' | 'weak' {
  return share <= rv('R-DIFF', 'strong') ? 'strong' : share > rv('R-DIFF', 'weak') ? 'weak' : 'middle';
}

export function compareOpinions(cell: ScoutCell, body: Body, features: string[], terrainRank: number | undefined, terrainTotal: number, aiTotal: number): Opinions {
  const ai = cell.ai?.[body];
  const base = { terrainRank, terrainTotal, aiRank: ai?.rank, aiTotal, facts: [] as Fact[], close: [] as Fact[], checks: [] as string[] };
  if (!terrainRank || !terrainTotal) return { ...base, state: 'no_rank' };
  if (!ai || !aiTotal) return { ...base, state: 'no_ai' };
  const tt = tier(terrainRank / terrainTotal), at = tier(ai.rank / aiTotal);
  const state: OpinionState = tt === 'strong' && at === 'weak' ? 'differ_terrain' : tt === 'weak' && at === 'strong' ? 'differ_ai'
    : tt === 'strong' && at === 'strong' ? 'agree_high' : tt === 'weak' && at === 'weak' ? 'agree_low' : 'mixed';
  const all = features.map((f, i) => ({ feature: f, z: ai.z[i] ?? 0, group: group(f) }));
  const facts = all.filter((f) => Math.abs(f.z) >= DIFFER_Z).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 3);
  const close = all.filter((f) => f.group === 'terrain' && Math.abs(f.z) < DIFFER_Z);
  const checks = facts.map((f) => f.feature).slice(0, 3);
  return { ...base, state, facts, close, checks };
}

export const differs = (s: OpinionState) => s === 'differ_terrain' || s === 'differ_ai';
