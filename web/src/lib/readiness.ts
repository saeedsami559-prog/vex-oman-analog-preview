import { useEffect, useState } from 'react';
import { rv } from './rules';
import type { ScoutCell } from './scout';

/**
 * Readiness calendar: typical climate (NASA POWER, 2001-2025, not a forecast) month by month for a cell:
 * suitable / caution / not suitable for field work, with the reasons. Thresholds: rules R-CAL-HEAT, R-CAL-WIND,
 * R-CAL-RAIN. It never changes the GO / NO-GO verdict and is never a safety clearance. Tested in readiness.test.ts.
 */
export type MonthLevel = 'ok' | 'caution' | 'no';
export type MonthReason = { key: 'heat' | 'wind' | 'rain'; level: 'caution' | 'no'; value: number };
export interface MonthInfo { month: number; level: MonthLevel; heat: number; wind: number; rain: number | null; reasons: MonthReason[] }
export interface CellClimate { t_range: number[]; rain_mm: number[]; rh: number[] }
export interface ClimateFile { source: string; note: string; months: string[]; cells: Record<string, CellClimate> }

/** Typical afternoon air temperature: monthly mean plus half the mean daily range. Still not the daytime peak. */
export const afternoon = (t2m: number, range: number) => Math.round((t2m + range / 2) * 10) / 10;

export function rateMonth(month: number, t2m: number, range: number, wind: number, rain: number | null): MonthInfo {
  const heat = afternoon(t2m, range);
  const reasons: MonthReason[] = [];
  if (heat >= rv('R-CAL-HEAT', 'unsuitable')) reasons.push({ key: 'heat', level: 'no', value: heat });
  else if (heat >= rv('R-CAL-HEAT', 'caution')) reasons.push({ key: 'heat', level: 'caution', value: heat });
  if (wind >= rv('R-CAL-WIND', 'unsuitable')) reasons.push({ key: 'wind', level: 'no', value: wind });
  else if (wind >= rv('R-CAL-WIND', 'caution')) reasons.push({ key: 'wind', level: 'caution', value: wind });
  if (rain != null && rain >= rv('R-CAL-RAIN', 'caution')) reasons.push({ key: 'rain', level: 'caution', value: rain });
  const level: MonthLevel = reasons.some((r) => r.level === 'no') ? 'no' : reasons.length ? 'caution' : 'ok';
  return { month, level, heat, wind, rain, reasons };
}

/** Twelve months for a cell, or null without climate data. */
export function readiness(cell: ScoutCell, clim: CellClimate | undefined): MonthInfo[] | null {
  const e = cell.env;
  if (!e || !clim) return null;
  return e.t2m_monthly.map((t, m) => rateMonth(m, t, clim.t_range[m], e.wind_monthly[m], clim.rain_mm[m] ?? null));
}

let cache: Promise<ClimateFile | null> | null = null;
export function useCellClimate(): ClimateFile | null {
  const [s, setS] = useState<ClimateFile | null>(null);
  useEffect(() => {
    let alive = true;
    if (!cache) cache = fetch(`${import.meta.env.BASE_URL}data/cell_climate.json`).then((r) => (r.ok ? (r.json() as Promise<ClimateFile>) : null)).catch(() => null);
    cache.then((x) => alive && setS(x));
    return () => { alive = false; };
  }, []);
  return s;
}
