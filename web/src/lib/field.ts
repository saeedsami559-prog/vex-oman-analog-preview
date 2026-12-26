import { rv } from './rules';
import type { ScoutCell } from './scout';

/**
 * Field check mode: a team on the ground records what it sees, saves it on this device, and only then sees
 * what the satellite screening predicted for that cell. Pure logic here (records, comparison, export and
 * import); storage in fieldStore.ts; the page in pages/Field.tsx. Tested in field.test.ts.
 *
 * Honesty rules: one point is not a 27 km cell; a demo record is labelled and never counted; nothing leaves
 * the device unless the user exports it.
 */
export const FIELD_SCHEMA = 1;

export type SlopeObs = 'flat' | 'gentle' | 'steep' | 'very_steep';
export type GroundObs = 'sand' | 'gravel' | 'rock' | 'boulders' | 'soil' | 'mixed';
export type RoughObs = 'smooth' | 'some' | 'rough';
export type CoverObs = 'none' | 'sparse_plants' | 'dense_plants' | 'farms' | 'buildings';
export type WaterObs = 'none' | 'dry_channel' | 'damp' | 'flowing';
export type AccessObs = 'road' | 'track' | 'walk' | 'none';

export const OPTIONS = {
  slope: ['flat', 'gentle', 'steep', 'very_steep'] as SlopeObs[],
  ground: ['sand', 'gravel', 'rock', 'boulders', 'soil', 'mixed'] as GroundObs[],
  roughness: ['smooth', 'some', 'rough'] as RoughObs[],
  cover: ['none', 'sparse_plants', 'dense_plants', 'farms', 'buildings'] as CoverObs[],
  water: ['none', 'dry_channel', 'damp', 'flowing'] as WaterObs[],
  access: ['road', 'track', 'walk', 'none'] as AccessObs[],
};

export interface FieldPhoto { id: string; w: number; h: number; type: string; data: string /* data: URL, resized */ }
export interface FieldRecord {
  schema: number;
  id: string;
  demo?: boolean;
  time: string;
  saved: string;
  cellId: string | null;
  lat: number | null;
  lon: number | null;
  accuracy_m: number | null;
  position: 'gps' | 'cell' | 'none';
  slope: SlopeObs | null;
  slope_deg: number | null;
  ground: GroundObs | null;
  roughness: RoughObs | null;
  cover: CoverObs | null;
  water: WaterObs | null;
  access: AccessObs | null;
  photos: FieldPhoto[];
  notes: string;
  observer: string;
}

export function blankRecord(now = new Date()): FieldRecord {
  return {
    schema: FIELD_SCHEMA, id: `f-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, time: now.toISOString(), saved: '',
    cellId: null, lat: null, lon: null, accuracy_m: null, position: 'none',
    slope: null, slope_deg: null, ground: null, roughness: null, cover: null, water: null, access: null, photos: [], notes: '', observer: '',
  };
}

/** A record can be saved once it has a place and at least one observation. */
export function canSave(r: FieldRecord): boolean {
  const hasPlace = r.cellId != null || (r.lat != null && r.lon != null);
  const hasObs = [r.slope, r.slope_deg, r.ground, r.roughness, r.cover, r.water, r.access].some((v) => v != null) || r.notes.trim() !== '' || r.photos.length > 0;
  return hasPlace && hasObs;
}

/** Records that count as real field visits: saved and not demo. */
export const realRecords = (rs: FieldRecord[]) => rs.filter((r) => !r.demo && r.saved);

/** The grid cell that holds a point (cells are squares of side cellDeg centred on lat/lon), or null. */
export function cellAt(cells: ScoutCell[], lat: number, lon: number, cellDeg: number): ScoutCell | null {
  const h = cellDeg / 2;
  return cells.find((c) => Math.abs(c.lat - lat) <= h && Math.abs(c.lon - lon) <= h) ?? null;
}

// ---------------------------------------------------------------- comparison (only after saving)
export type Match = 'agrees' | 'differs' | 'cannot';
export interface Check { key: 'slope' | 'footprint' | 'water'; match: Match; predicted: string | null; observed: string | null }

/** Slope class from degrees, with the same limits the screening uses (R-SLOPE). */
export function slopeClassOf(deg: number): 'safe' | 'steep' | 'hazard' {
  return deg < rv('R-SLOPE', 'safe') ? 'safe' : deg < rv('R-SLOPE', 'hazard') ? 'steep' : 'hazard';
}
const OBS_SLOPE: Record<SlopeObs, 'safe' | 'steep' | 'hazard'> = { flat: 'safe', gentle: 'safe', steep: 'steep', very_steep: 'hazard' };

/**
 * What the satellite data said about the cell against what was seen at one point.
 * slope: the cell's mean slope class vs the observed (or measured) slope class.
 * footprint: the cell's buildings + crops share against the pass limit (R-FOOT) vs farms or buildings seen.
 * water: the seasonal water share against R-FLOOD vs water signs seen.
 */
export function compare(r: FieldRecord, cell: ScoutCell | null, waterSeasonalPct: number | null): Check[] {
  if (!cell) return (['slope', 'footprint', 'water'] as const).map((key) => ({ key, match: 'cannot', predicted: null, observed: null }));
  const obsSlope = r.slope_deg != null ? slopeClassOf(r.slope_deg) : r.slope ? OBS_SLOPE[r.slope] : null;
  const predSlope = cell.slope_deg != null ? slopeClassOf(cell.slope_deg) : null;
  const human = cell.built_pct == null ? null : (cell.built_pct ?? 0) + (cell.crop_pct ?? 0);
  const predFoot = human == null ? null : human >= rv('R-FOOT', 'pass') ? 'yes' : 'no';
  const obsFoot = r.cover == null ? null : r.cover === 'farms' || r.cover === 'buildings' ? 'yes' : 'no';
  const predWater = waterSeasonalPct == null ? null : waterSeasonalPct / 100 >= rv('R-FLOOD', 'warn') ? 'yes' : 'no';
  const obsWater = r.water == null ? null : r.water === 'none' ? 'no' : 'yes';
  const m = (p: string | null, o: string | null): Match => (p == null || o == null ? 'cannot' : p === o ? 'agrees' : 'differs');
  return [
    { key: 'slope', match: m(predSlope, obsSlope), predicted: predSlope, observed: obsSlope },
    { key: 'footprint', match: m(predFoot, obsFoot), predicted: predFoot, observed: obsFoot },
    { key: 'water', match: m(predWater, obsWater), predicted: predWater, observed: obsWater },
  ];
}

// ---------------------------------------------------------------- export / import
export interface ExportOptions { exactLocation: boolean; photos: boolean }
/** Rounds to 0.01° (about 1 km) when the exact location is not to be shared. */
const round2 = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);

export function prepareExport(rs: FieldRecord[], o: ExportOptions): FieldRecord[] {
  return rs.map((r) => ({
    ...r,
    lat: o.exactLocation ? r.lat : round2(r.lat),
    lon: o.exactLocation ? r.lon : round2(r.lon),
    accuracy_m: o.exactLocation ? r.accuracy_m : null,
    photos: o.photos ? r.photos : [],
  }));
}

export function toJson(rs: FieldRecord[], o: ExportOptions, now = new Date()): string {
  return JSON.stringify({ app: 'Oman Analog Explorer field checks', schema: FIELD_SCHEMA, exported: now.toISOString(), exactLocation: o.exactLocation, photos: o.photos, records: prepareExport(rs, o) }, null, 1);
}

const CSV_COLS = ['id', 'demo', 'time', 'cellId', 'lat', 'lon', 'accuracy_m', 'position', 'slope', 'slope_deg', 'ground', 'roughness', 'cover', 'water', 'access', 'photos', 'notes', 'observer'] as const;
const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // quote, and neutralise spreadsheet formulas
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(rs: FieldRecord[], o: ExportOptions): string {
  const rows = prepareExport(rs, o).map((r) => CSV_COLS.map((k) => csvCell(k === 'photos' ? r.photos.length : k === 'demo' ? (r.demo ? 'demo' : '') : r[k])).join(','));
  return [CSV_COLS.join(','), ...rows].join('\r\n') + '\r\n';
}

const oneOf = <T extends string>(v: unknown, opts: readonly T[]): T | null => (typeof v === 'string' && (opts as readonly string[]).includes(v) ? (v as T) : null);
const numOr = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Reads an exported file back. Unknown or broken entries are skipped and counted, never guessed. */
export function parseImport(text: string): { records: FieldRecord[]; skipped: number } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('not_json'); }
  const list = (raw as { records?: unknown })?.records;
  if (!Array.isArray(list)) throw new Error('no_records');
  const records: FieldRecord[] = [];
  let skipped = 0;
  for (const x of list as Record<string, unknown>[]) {
    if (!x || typeof x.id !== 'string' || typeof x.time !== 'string' || Number.isNaN(Date.parse(x.time))) { skipped++; continue; }
    const r: FieldRecord = {
      schema: FIELD_SCHEMA, id: x.id, demo: x.demo === true || undefined, time: x.time, saved: typeof x.saved === 'string' && x.saved ? x.saved : x.time,
      cellId: typeof x.cellId === 'string' ? x.cellId : null, lat: numOr(x.lat), lon: numOr(x.lon), accuracy_m: numOr(x.accuracy_m),
      position: oneOf(x.position, ['gps', 'cell', 'none'] as const) ?? 'none',
      slope: oneOf(x.slope, OPTIONS.slope), slope_deg: numOr(x.slope_deg), ground: oneOf(x.ground, OPTIONS.ground), roughness: oneOf(x.roughness, OPTIONS.roughness),
      cover: oneOf(x.cover, OPTIONS.cover), water: oneOf(x.water, OPTIONS.water), access: oneOf(x.access, OPTIONS.access),
      photos: Array.isArray(x.photos) ? (x.photos as FieldPhoto[]).filter((p) => p && typeof p.data === 'string' && p.data.startsWith('data:image/')) : [],
      notes: typeof x.notes === 'string' ? x.notes.slice(0, 4000) : '', observer: typeof x.observer === 'string' ? x.observer.slice(0, 120) : '',
    };
    if (!canSave(r)) { skipped++; continue; }
    records.push(r);
  }
  return { records, skipped };
}

/** A clearly labelled demo record, so the page can be shown without inventing a field visit. Never counted. */
export function demoRecord(cell: ScoutCell): FieldRecord {
  return { ...blankRecord(new Date('2026-01-15T07:30:00Z')), id: 'demo-1', demo: true, saved: '2026-01-15T08:00:00Z', cellId: cell.id, lat: cell.lat, lon: cell.lon, accuracy_m: null, position: 'cell', slope: 'gentle', ground: 'gravel', roughness: 'some', cover: 'none', water: 'dry_channel', access: 'track', notes: 'DEMO: an example of a filled-in record, not a real visit.' };
}
