/**
 * Run the land check for any point, away from the page: used by the example cards and by the comparison.
 * The same steps as the report on the page: the cell's layers, the AI model, the checks and the verdict.
 */
import { cellAt, landChecks, loadLandCell, plotFeatures, pointsOfInterest, scoreLand, wadiDistance, type Check, type LandModel } from './land';
import { placeLine, plainVerdict, topPercent, type PlaceLine, type VerdictKey } from './landReport';
import type { Places } from './places';
import type { CellLayerStats, ScoutCell } from './scout';

export interface PlotSummary {
  lat: number; lon: number;
  verdict: VerdictKey; level: Check['level']; top: number;
  checks: Check[]; where: PlaceLine;
  slope: number; paved: number; heat: number; drain: number;
}

export async function runPlot(lat: number, lon: number, d: { cells: ScoutCell[]; model: LandModel; places: Places; layers: Record<string, CellLayerStats> | null }): Promise<PlotSummary | null> {
  const cell = cellAt(d.cells, lat, lon);
  if (!cell) return null;
  const lst = (d.layers?.[cell.id]?.lst_day ?? []).filter((x): x is number => x != null);
  const data = await loadLandCell(cell, lst.length ? Math.max(...lst) : 45);
  if (!data) return null;
  const f = plotFeatures(data, d.places.towns, lat, lon);
  const score = scoreLand(d.model, f);
  const checks = landChecks(f, { wadiM: wadiDistance(pointsOfInterest(data, f.row, f.col)) });
  const v = plainVerdict(checks, score.percentile);
  return { lat, lon, verdict: v.key, level: v.level, top: topPercent(score.percentile), checks, where: placeLine(d.places, lat, lon), slope: f.slope, paved: f.paved, heat: f.heat, drain: f.drain };
}
