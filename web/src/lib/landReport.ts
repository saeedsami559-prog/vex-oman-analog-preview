/**
 * Plain-language pieces of the "Check my land" report: the one-line verdict, the "top X %" wording,
 * distances and the place line. Pure functions, so the wording rules are tested (landReport.test.ts).
 */
import type { Check } from './land';
import { km as kmBetween, type Places, type Town, type Governorate } from './places';

/** Share of Oman's land that scores at least as high, as a whole percent from 1 to 100 ("top 15 %"). */
export function topPercent(percentile: number): number {
  return Math.min(100, Math.max(1, Math.round(100 - percentile)));
}

/** A distance for people: below 0.1 km reads "less than 100 m"; otherwise km with one decimal (whole km from 10). */
export function distanceParts(km: number): { key: 'lt100' | 'km'; km: string } {
  if (!Number.isFinite(km)) return { key: 'km', km: '–' };
  if (km < 0.1) return { key: 'lt100', km: '0.1' };
  return { key: 'km', km: km >= 10 ? String(Math.round(km)) : km.toFixed(1) };
}

export type VerdictKey =
  | 'wadi' | 'steep' | 'remote' | 'flood' | 'great' | 'good' | 'unusual'
  | 'butFlood' | 'butSlope' | 'butAccess' | 'butHeat' | 'several';

/** The one-line verdict: safety checks first, then what the AI model says. */
export function plainVerdict(checks: Check[], percentile: number): { key: VerdictKey; level: Check['level'] } {
  const lvl = (k: Check['key']) => checks.find((c) => c.key === k)?.level ?? 'ok';
  const code = (k: Check['key']) => checks.find((c) => c.key === k)?.code;
  if (lvl('flood') === 'bad') return { key: code('flood') === 'inWadi' ? 'wadi' : 'flood', level: 'bad' };
  if (lvl('slope') === 'bad') return { key: 'steep', level: 'bad' };
  if (lvl('access') === 'bad') return { key: 'remote', level: 'bad' };
  const warns = checks.filter((c) => c.level === 'warn' && !(c.key === 'access' && c.code === 'noData'));
  if (warns.length >= 2) return { key: 'several', level: 'warn' };
  if (warns.length === 1) {
    const k = warns[0].key;
    return { key: k === 'flood' ? 'butFlood' : k === 'slope' ? 'butSlope' : k === 'access' ? 'butAccess' : 'butHeat', level: 'warn' };
  }
  const top = topPercent(percentile);
  if (top <= 30) return { key: 'great', level: 'ok' };
  if (top <= 60) return { key: 'good', level: 'ok' };
  return { key: 'unusual', level: 'ok' };
}

export interface PlaceLine {
  gov: Governorate | null;
  /** A settlement within `nearKm`: the plot is "in" it. */
  at: Town | null;
  /** Otherwise the nearest town (rank >= 1) and its distance. */
  from: { town: Town; km: number } | null;
}

/** Name a settlement only when the plot is really in it (within `nearKm`); otherwise say how far the nearest town is. */
export function placeLine(p: Places, lat: number, lon: number, nearKm = 2.5): PlaceLine {
  let at: Town | null = null, atKm = Infinity, town: Town | null = null, townKm = Infinity;
  for (const t of p.towns) {
    const d = kmBetween(lat, lon, t[2], t[3]);
    if (d < atKm) { atKm = d; at = t; }
    if (t[4] >= 1 && d < townKm) { townKm = d; town = t; }
  }
  const gov = p.governorates.find((g) => inGov(g, lat, lon)) ?? null;
  if (at && atKm <= nearKm) return { gov, at, from: null };
  return { gov, at: null, from: town ? { town, km: townKm } : null };
}

import { inGeometry } from './places';
const inGov = (g: Governorate, lat: number, lon: number) => inGeometry(lon, lat, g.geometry);

/** Mood VEX acts out for a verdict. */
export function verdictMood(key: VerdictKey): 'excited' | 'happy' | 'worried' | 'thinking' {
  if (key === 'great') return 'excited';
  if (key === 'good') return 'happy';
  if (key === 'wadi' || key === 'flood' || key === 'steep' || key === 'remote') return 'worried';
  return 'thinking';
}

/**
 * "Plot health" 0-100, like the Smart Plant Pot's health score: a one-number summary of the fixed checks only
 * (floods, slope, road, heat). It starts at 100 and loses 15 for each caution and 40 for each risk. It is not
 * a price, a valuation or the AI score.
 */
export const HEALTH_PENALTY = { ok: 0, warn: 15, bad: 40 } as const;
export function plotHealth(checks: { key: string; level: 'ok' | 'warn' | 'bad' }[]): { score: number; parts: { key: string; minus: number }[] } {
  const parts = checks.map((c) => ({ key: c.key, minus: HEALTH_PENALTY[c.level] }));
  return { score: Math.max(0, 100 - parts.reduce((a, p) => a + p.minus, 0)), parts };
}
