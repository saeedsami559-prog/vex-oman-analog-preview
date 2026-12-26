import RULES_FILE from '../data/rules.json';
import type { Localized } from '../types';

/**
 * Every threshold VEX Scout uses lives in one file, web/src/data/rules.json, read here and by Python
 * (analysis/src/analog/rules.py). Each rule says what it means, its unit, and its basis: "sourced" (with the
 * source that was checked) or "team_assumption" (our own choice, shown as such). Tested in rules.test.ts.
 */
export type Basis = 'sourced' | 'team_assumption';
export interface Rule {
  id: string;
  values: Record<string, number>;
  unit: string;
  meaning: Localized;
  basis: Basis;
  source?: { title: string; url: string };
  note?: Localized;
}
export interface RulesFile { version: number; note: Localized; rules: Rule[] }

/** Structural problems in a rules file (empty when it is valid). */
export function checkRules(f: unknown): string[] {
  const errs: string[] = [];
  const o = f as Partial<RulesFile>;
  if (!o || typeof o.version !== 'number' || !Array.isArray(o.rules)) return ['not a rules file'];
  const seen = new Set<string>();
  for (const r of o.rules) {
    const id = r?.id ?? '?';
    if (!/^R-[A-Z0-9-]+$/.test(id)) errs.push(`${id}: bad id`);
    if (seen.has(id)) errs.push(`${id}: duplicate id`);
    seen.add(id);
    if (!r.values || !Object.keys(r.values).length || Object.values(r.values).some((v) => typeof v !== 'number' || !Number.isFinite(v))) errs.push(`${id}: values`);
    if (!r.unit) errs.push(`${id}: unit`);
    if (!r.meaning?.en || !r.meaning?.ar) errs.push(`${id}: meaning in en and ar`);
    if (r.basis !== 'sourced' && r.basis !== 'team_assumption') errs.push(`${id}: basis`);
    if (r.basis === 'sourced' && !(r.source?.title && /^https:\/\//.test(r.source.url ?? ''))) errs.push(`${id}: a sourced rule needs a source title and https URL`);
    if (r.basis === 'team_assumption' && r.source) errs.push(`${id}: an assumption must not carry a source`);
  }
  return errs;
}

export const RULES: Rule[] = (RULES_FILE as unknown as RulesFile).rules;
const byId = new Map(RULES.map((r) => [r.id, r]));
export function rule(id: string): Rule {
  const r = byId.get(id);
  if (!r) throw new Error(`unknown rule ${id}`);
  return r;
}
/** One number of a rule. Throws on a missing value, so a typo cannot silently become undefined. */
export function rv(id: string, key: string): number {
  const v = rule(id).values[key];
  if (typeof v !== 'number') throw new Error(`rule ${id} has no value ${key}`);
  return v;
}

/** Which rule each decision criterion uses. */
export const CRITERION_RULE = { science: 'R-SCI', safety: 'R-SAFE', pristine: 'R-FOOT', access: 'R-ACCESS', flood: 'R-FLOOD' } as const;

/** A share (0..1) as a percentage for display, without floating-point tails (0.15 -> 15). */
export const asPct = (v: number) => Math.round(v * 1000) / 10;
