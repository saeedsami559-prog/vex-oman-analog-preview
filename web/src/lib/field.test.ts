import { describe, expect, it } from 'vitest';
import { blankRecord, canSave, cellAt, compare, demoRecord, parseImport, prepareExport, realRecords, slopeClassOf, toCsv, toJson, type FieldRecord } from './field';
import { loadDraft, memoryBackend, saveDraft, saveRecord } from './fieldStore';
import { rv } from './rules';
import type { ScoutCell } from './scout';

const cell = (o: Partial<ScoutCell> = {}): ScoutCell => ({
  id: 'c1', lat: 23, lon: 57, land_frac: 1, slope_deg: 4, roughness_m: 1, relief_m: 100, elev_min: 0, elev_max: 1, elev_mean: 1,
  built_pct: 0, crop_pct: 0, km_muscat: 100, mars: {}, mars_best: null, mars_score: null, moon_score: null, heightmap: null, ...o,
});
const rec = (o: Partial<FieldRecord> = {}): FieldRecord => ({ ...blankRecord(new Date('2026-02-01T06:00:00Z')), id: 'r1', saved: '2026-02-01T06:10:00Z', cellId: 'c1', lat: 23.012345, lon: 57.054321, accuracy_m: 8, position: 'gps', ...o });

describe('field records', () => {
  it('needs a place and at least one observation to save', () => {
    expect(canSave(blankRecord())).toBe(false);
    expect(canSave({ ...blankRecord(), cellId: 'c1' })).toBe(false);
    expect(canSave({ ...blankRecord(), cellId: 'c1', ground: 'sand' })).toBe(true);
    expect(canSave({ ...blankRecord(), lat: 23, lon: 57, notes: 'x' })).toBe(true);
  });
  it('demo records are never counted, nor unsaved ones', () => {
    expect(realRecords([rec(), demoRecord(cell()), rec({ id: 'u', saved: '' })]).map((r) => r.id)).toEqual(['r1']);
  });
  it('finds the cell that holds a GPS point', () => {
    const cs = [cell(), cell({ id: 'c2', lat: 23.25 })];
    expect(cellAt(cs, 23.1, 57.1, 0.25)?.id).toBe('c1');
    expect(cellAt(cs, 23.2, 57.0, 0.25)?.id).toBe('c2');
    expect(cellAt(cs, 30, 57, 0.25)).toBeNull();
  });
});

describe('comparison after saving', () => {
  it('slope uses the same limits as the screening', () => {
    expect(slopeClassOf(rv('R-SLOPE', 'safe') - 0.1)).toBe('safe');
    expect(slopeClassOf(rv('R-SLOPE', 'safe'))).toBe('steep');
    expect(slopeClassOf(rv('R-SLOPE', 'hazard'))).toBe('hazard');
  });
  it('agrees, differs and cannot compare', () => {
    const c = compare(rec({ slope: 'flat', cover: 'buildings', water: null }), cell({ built_pct: 0, crop_pct: 0 }), 0);
    expect(c.map((x) => [x.key, x.match])).toEqual([['slope', 'agrees'], ['footprint', 'differs'], ['water', 'cannot']]);
    expect(compare(rec({ slope_deg: 30, slope: 'flat' }), cell({ slope_deg: 30 }), null)[0].match).toBe('agrees');
    expect(compare(rec({ water: 'damp' }), cell(), 5)[2].match).toBe('agrees');
    expect(compare(rec(), null, null).every((x) => x.match === 'cannot')).toBe(true);
    expect(compare(rec({ cover: 'none' }), cell({ built_pct: null }), null)[1].match).toBe('cannot');
  });
});

describe('export and import', () => {
  it('rounds the location and drops photos unless asked', () => {
    const r = rec({ photos: [{ id: 'p', w: 1, h: 1, type: 'image/jpeg', data: 'data:image/jpeg;base64,AA' }] });
    const [a] = prepareExport([r], { exactLocation: false, photos: false });
    expect([a.lat, a.lon, a.accuracy_m, a.photos.length]).toEqual([23.01, 57.05, null, 0]);
    const [b] = prepareExport([r], { exactLocation: true, photos: true });
    expect([b.lat, b.photos.length]).toEqual([23.012345, 1]);
  });
  it('CSV quotes text and neutralises formulas', () => {
    const csv = toCsv([rec({ notes: '=HYPERLINK("x"), with comma', ground: 'sand' })], { exactLocation: true, photos: false });
    const [head, row] = csv.trim().split('\r\n');
    expect(head.split(',')[0]).toBe('id');
    expect(row).toContain(`"'=HYPERLINK(""x""), with comma"`);
  });
  it('JSON round trip, with broken entries skipped and counted', () => {
    const text = toJson([rec({ ground: 'rock' }), demoRecord(cell())], { exactLocation: true, photos: true });
    const back = parseImport(text);
    expect(back.records.map((r) => [r.id, r.ground, !!r.demo])).toEqual([['r1', 'rock', false], ['demo-1', 'gravel', true]]);
    const bad = JSON.parse(text);
    bad.records.push({ id: 'x' }, { id: 'y', time: '2026-01-01T00:00:00Z', ground: 'lava' });
    expect(parseImport(JSON.stringify(bad)).skipped).toBe(2);
    expect(() => parseImport('nope')).toThrow('not_json');
    expect(() => parseImport('{}')).toThrow('no_records');
  });
});

describe('storage on the device', () => {
  it('saves, and reports a full disk instead of losing data silently', async () => {
    const b = memoryBackend(1);
    expect(await saveRecord(b, rec())).toEqual({ ok: true });
    expect(await saveRecord(b, rec({ id: 'r2' }))).toEqual({ ok: false, reason: 'full' });
    expect(await saveRecord(null, rec())).toEqual({ ok: false, reason: 'unavailable' });
    expect((await b.all()).length).toBe(1);
  });
  it('keeps a form in progress across a reload (without photos)', () => {
    const m = new Map<string, string>();
    const ls = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const r = rec({ notes: 'half done', photos: [{ id: 'p', w: 1, h: 1, type: 'image/jpeg', data: 'data:image/jpeg;base64,AA' }] });
    expect(saveDraft(r, ls)).toBe(true);
    expect(loadDraft(ls)).toMatchObject({ id: 'r1', notes: 'half done', photos: [] });
    saveDraft(null, ls);
    expect(loadDraft(ls)).toBeNull();
    const full = { setItem: () => { throw new Error('quota'); }, removeItem: () => undefined };
    expect(saveDraft(r, full)).toBe(false);
  });
});
