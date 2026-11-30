import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, ImageOverlay, MapContainer, Marker, Polyline, Rectangle, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { loadBuildings, loadCellLayers, loadHeightmap, slopeField, useCellLayers, useScoutGrid, type ScoutCell } from '../../lib/scout';
import { usePlaces } from '../../lib/places';
import { cellAt, landChecks, loadLandCell, locate, plotFeatures, pointsOfInterest, toLatLonCell, wadiDistance, type Check } from '../../lib/land';
import { parseLocation } from '../../lib/geoParse';
import { horizonKm, shareInSight } from '../../lib/viewshed';
import { emitVex, useVexPage } from '../../lib/vexBus';
import DroneView, { type DroneEvent, type DroneHandle, type Telemetry } from '../scout/DroneView';
import DroneControls, { DroneHud } from '../scout/DroneControls';
import { towerTour } from '../../lib/tours';
import { HeightCurve, ProfileChart, TowerStart } from './TowerExtras';
import { losProfile } from '../../lib/viewshed';
import SafeBox from '../common/SafeBox';
import { cellBounds } from '../land/LandCheck';
import OmanGrid, { gridColor, ZoomToCell } from '../land/OmanGrid';
import OmanRadar from '../scout/OmanRadar';
import { modeFrom, NasaBar, NasaMapLayers, nasaInitial, type NasaState } from '../scout/NasaLayers';
import { InspectToggle, LayerBar, MapClick, ProbeCard, useLayerUrl } from '../scout/LayerBar';
import { probeAt, type MapLayer } from '../../lib/mapLayers';
import ShareButton, { type ShareSpec } from '../common/ShareCard';
import LosExplainer from './LosExplainer';
import { describePlace } from '../../lib/places';
import { loadBuildingsIndex, type BuildingsIndex } from '../../lib/scout';
import { tourRunning } from '../../lib/judgeTour';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const HEIGHTS = [30, 45, 60];
const TARGET_H = 2;
const LEVEL_ICON: Record<Check['level'], string> = { ok: '✓', warn: '!', bad: '✕' };

const TOWER_ICON = L.divIcon({ className: 'tower-pin', html: '<span aria-hidden="true">📡</span>', iconSize: [34, 34], iconAnchor: [17, 30] });
function FlyTo({ to }: { to: [number, number] | null }) {
  const map = useMap();
  useEffect(() => { if (to) map.flyTo(to, Math.max(map.getZoom(), 11), { duration: 0.8 }); }, [to, map]);
  return null;
}

function maskUrl(mask: Uint8Array, n: number): string {
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const g = c.getContext('2d')!;
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) if (mask[i]) img.data.set([40, 210, 255, 140], i * 4);
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

interface Hm { id: string; heights: Float32Array; px: number; resM: number; slope: Float32Array; buildings: Float32Array | null; layers: { cover: Uint8Array; water: Uint8Array } | null }

export default function TowerSite({ tabs }: { tabs: React.ReactNode }) {
  const { t, num, lang } = useI18n();
  const { grid } = useScoutGrid();
  const cellLayers = useCellLayers();
  const places = usePlaces();
  const [params, setParams] = useSearchParams();
  const [site, setSite] = useState<[number, number] | null>(null);
  const [h, setH] = useState(45);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [hm, setHm] = useState<Hm | null>(null);
  const { loc } = useI18n();
  const [radarCell, setRadarCell] = useState<ScoutCell | null>(null);
  const [bIdx, setBIdx] = useState<BuildingsIndex | null>(null);
  useEffect(() => { void loadBuildingsIndex().then(setBIdx); }, []);
  // Oman in pixels, for this page's purpose: where the buildings are, i.e. where coverage is needed
  const bldOf = useCallback((c: ScoutCell) => {
    if (!bIdx) return { v: null, text: '–' };
    const n = bIdx.cells[c.id]?.count ?? 0;
    return { v: n ? Math.log10(n + 1) / Math.log10(40000) : 0, text: n.toLocaleString('en-US') };
  }, [bIdx]);
  const [mask, setMask] = useState<{ data: Uint8Array; n: number; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);
  const pending = useRef(new Map<number, (d: unknown) => void>());
  /** Send a job to the worker and wait for its answer (viewshed, best sites or the height curve). */
  const runJob = useCallback(<T,>(msg: Record<string, unknown>): Promise<T> => {
    if (!worker.current) {
      worker.current = new Worker(new URL('./towerWorker.ts', import.meta.url), { type: 'module' });
      worker.current.onmessage = (e: MessageEvent<{ id: number }>) => { const f = pending.current.get(e.data.id); pending.current.delete(e.data.id); f?.(e.data); };
    }
    const id = ++job.current;
    return new Promise<T>((res) => { pending.current.set(id, res as (d: unknown) => void); worker.current!.postMessage({ ...msg, id }); });
  }, []);
  const [extra, setExtra] = useState<{ lat: number; lon: number; mask: Uint8Array | null } | null>(null);
  const [best, setBest] = useState<{ lat: number; lon: number; pct: number }[] | null>(null);
  const [bestBusy, setBestBusy] = useState(false);
  const [curve, setCurve] = useState<{ key: string; pts: { h: number; share: number }[] } | null>(null);
  const [profileOf, setProfileOf] = useState<string | null>(null);
  const drone = useRef<DroneHandle>(null);
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [touring, setTouring] = useState(false);
  const [layer, setLayer] = useState<MapLayer>('satellite');
  const [nasa, setNasa] = useState<NasaState>(nasaInitial);
  const onSwipe = useCallback((v: number) => setNasa((n) => ({ ...n, swipe: v })), []);
  // a link (or the judges' tour) can open a NASA layer: ?nasa=past, today, rain or lights
  const nasaQ = modeFrom(params.get('nasa'));
  useEffect(() => { if (nasaQ) setNasa((n) => ({ ...n, mode: nasaQ })); }, [nasaQ]);
  const [showSight, setShowSight] = useState(true);
  const [inspect, setInspect] = useState(false);
  const [probe, setProbe] = useState<[number, number] | null>(null);
  const [hDraft, setHDraft] = useState<number | null>(null);
  // "Beat VEX": VEX finds its best site in secret; the visitor tries to match it
  type Pt = { lat: number; lon: number; pct: number };
  const [chal, setChal] = useState<{ h: number; vex: Pt; mine: Pt | null; tries: number; revealed: boolean; won: boolean } | null>(null);
  const [chalBusy, setChalBusy] = useState(false);
  const counted = useRef<string>('');
  const presented = useRef('');

  useEffect(() => {
    const la = Number(params.get('lat')), lo = Number(params.get('lon')), hh = Number(params.get('h'));
    if (params.get('lat') && Number.isFinite(la) && Number.isFinite(lo)) setSite([la, lo]);
    if (hh >= 10 && hh <= 120) setH(hh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => worker.current?.terminate(), []);

  const cell: ScoutCell | null = useMemo(() => (grid && site ? cellAt(grid.cells, site[0], site[1]) : null), [grid, site]);
  const pick = useCallback((lat: number, lon: number) => {
    setSite([lat, lon]);
    setMsg(null);
    setParams({ tab: 'tower', lat: lat.toFixed(5), lon: lon.toFixed(5), h: String(h) }, { replace: true });
  }, [setParams, h]);
  const setHeight = useCallback((hh: number) => {
    setH(hh);
    setHDraft(null);
    if (site) setParams({ tab: 'tower', lat: site[0].toFixed(5), lon: site[1].toFixed(5), h: String(hh) }, { replace: true });
  }, [site, setParams]);
  // the slider: the coverage follows a moment after the thumb stops
  useEffect(() => {
    if (hDraft == null || hDraft === h) return;
    const id = window.setTimeout(() => setHeight(hDraft), 350);
    return () => window.clearTimeout(id);
  }, [hDraft, h, setHeight]);

  // terrain and buildings of the cell
  useEffect(() => {
    if (!cell?.heightmap || hm?.id === cell.id) return;
    let alive = true;
    const resM = cell.heightmap.res_m;
    const withLayers = !!cellLayers?.cells[cell.id]?.landcover_pct;
    void Promise.all([loadHeightmap(cell), loadBuildings(cell).catch(() => null), withLayers ? loadCellLayers(cell).catch(() => null) : Promise.resolve(null)]).then(([{ heights, px }, bld, lay]) => {
      if (alive) setHm({ id: cell.id, heights, px, resM, slope: slopeField(heights, px, resM), buildings: bld, layers: lay });
    });
    return () => { alive = false; };
  }, [cell, hm, cellLayers]);

  const xz = useMemo(() => (cell && site ? locate(cell, site[0], site[1]) : null), [cell, site]);
  const key = site && cell ? `${cell.id}|${site.join(',')}|${h}` : '';

  const size = cell?.heightmap ? cell.heightmap.size_km * 1000 : 0;
  const toPx = useCallback((x: number, z: number): [number, number] => (hm ? [(x + size / 2) / (size / hm.px) - 0.5, (z + size / 2) / (size / hm.px) - 0.5] : [0, 0]), [hm, size]);
  const pxToLatLon = useCallback((col: number, row: number): [number, number] => {
    const res = size / (hm?.px ?? 1);
    return toLatLonCell(cell!, -size / 2 + (col + 0.5) * res, -size / 2 + (row + 0.5) * res);
  }, [cell, hm, size]);
  // buildings per pixel: what the tower should see
  const weights = useMemo(() => {
    if (!hm || !hm.buildings || hm.id !== cell?.id) return null;
    const w = new Float32Array(hm.px * hm.px);
    for (let i = 0; i < hm.buildings.length / 6; i++) {
      const [c, r] = toPx(hm.buildings[i * 6], hm.buildings[i * 6 + 1]);
      const ci = Math.round(c), ri = Math.round(r);
      if (ci >= 0 && ri >= 0 && ci < hm.px && ri < hm.px) w[ri * hm.px + ci] += 1;
    }
    return w;
  }, [hm, cell, toPx]);

  // the viewshed, in a Web Worker so the page stays smooth
  useEffect(() => {
    if (!hm || !cell || !xz || hm.id !== cell.id || mask?.key === key) return;
    const res = size / hm.px;
    const [col, row] = toPx(xz.x, xz.z);
    let alive = true;
    setBusy(true);
    void runJob<{ mask: Uint8Array }>({ kind: 'view', heights: hm.heights, n: hm.px, res, col, row, towerH: h, targetH: TARGET_H }).then((d) => {
      if (!alive) return;
      setMask({ data: d.mask, n: hm.px, key });
      setBusy(false);
    });
    return () => { alive = false; };
  }, [hm, cell, xz, h, key, mask, runJob, size, toPx]);

  // the second tower of a small network (same cell, same height)
  useEffect(() => {
    if (!extra || extra.mask || !hm || !cell) return;
    const p = locate(cell, extra.lat, extra.lon);
    const [col, row] = toPx(p.x, p.z);
    void runJob<{ mask: Uint8Array }>({ kind: 'view', heights: hm.heights, n: hm.px, res: size / hm.px, col, row, towerH: h, targetH: TARGET_H }).then((d) => setExtra((e) => (e && !e.mask ? { ...e, mask: d.mask } : e)));
  }, [extra, hm, cell, h, runJob, size, toPx]);
  useEffect(() => { setExtra(null); setBest(null); setProfileOf(null); }, [key]);

  // coverage at several heights, for the chart
  useEffect(() => {
    if (!hm || !weights || !xz || !mask || mask.key !== key || curve?.key === key) return;
    const [col, row] = toPx(xz.x, xz.z);
    void runJob<{ curve: { h: number; share: number }[] }>({ kind: 'curve', heights: hm.heights, n: hm.px, res: size / hm.px, col, row, weights, heightsM: [15, 30, 45, 60, 80, 100] })
      .then((d) => setCurve({ key, pts: d.curve }));
  }, [hm, weights, xz, mask, key, curve, runJob, size, toPx]);

  /** Search the cell for the best sites; with `second`, look for the site that adds the most buildings to the first tower. */
  const findBest = async (second: boolean) => {
    if (!hm || !weights || !cell) return;
    setBestBusy(true);
    const already = second && mask ? mask.data : null;
    const d = await runJob<{ sites: { col: number; row: number; score: number }[] }>({ kind: 'best', heights: hm.heights, n: hm.px, res: size / hm.px, towerH: h, weights, already });
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    setBest(d.sites.map((x) => { const [la, lo] = pxToLatLon(x.col, x.row); return { lat: la, lon: lo, pct: Math.round((x.score / total) * 100) }; }));
    setBestBusy(false);
    emitVex({ type: 'say', text: d.sites.length ? t(second ? 'tb.saySecond' : 'tb.say', { n: num(d.sites.length), pct: num(Math.round((d.sites[0].score / total) * 100)) }) : t('tb.none') });
  };

  const startChallenge = async () => {
    if (!hm || !weights || !cell) return;
    setChalBusy(true);
    const d = await runJob<{ sites: { col: number; row: number; score: number }[] }>({ kind: 'best', heights: hm.heights, n: hm.px, res: size / hm.px, towerH: h, weights, already: null });
    setChalBusy(false);
    if (!d.sites.length) return;
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    const [la, lo] = pxToLatLon(d.sites[0].col, d.sites[0].row);
    counted.current = key;
    setBest(null);
    setExtra(null);
    setChal({ h, vex: { lat: la, lon: lo, pct: Math.round((d.sites[0].score / total) * 100) }, mine: null, tries: 0, revealed: false, won: false });
    emitVex({ type: 'say', text: t('ch.sayStart', { h: num(h) }) });
  };
  const finishChallenge = useCallback((won: boolean) => {
    setChal((c) => (c ? { ...c, revealed: true, won } : c));
    emitVex({ type: 'progress', ev: { type: 'challenge', won } });
    if (won) emitVex({ type: 'mood', mood: 'excited', sparkle: true });
  }, []);

  // road access and flood check at the tower site (same rules as "Check my land")
  useEffect(() => {
    if (!cell || !site || !places) { setChecks(null); return; }
    let alive = true;
    const heat = Math.max(45, ...((cellLayers?.cells[cell.id]?.lst_day ?? []).filter((x): x is number => x != null)));
    void loadLandCell(cell, heat).then((d) => {
      if (!alive || !d) return;
      const f = plotFeatures(d, places.towns, site[0], site[1]);
      const all = landChecks(f, { wadiM: wadiDistance(pointsOfInterest(d, f.row, f.col)) });
      setChecks(all.filter((c) => c.key === 'flood' || c.key === 'access' || c.key === 'slope'));
    });
    return () => { alive = false; };
  }, [cell, site, places, cellLayers]);

  // the network's coverage: the first tower, plus the second one when there is one
  const union = useMemo(() => {
    if (!mask || mask.key !== key) return null;
    if (!extra?.mask) return mask;
    const u = new Uint8Array(mask.data.length);
    for (let i = 0; i < u.length; i++) u[i] = mask.data[i] | extra.mask[i];
    return { ...mask, data: u };
  }, [mask, key, extra]);
  const stats = useMemo(() => {
    if (!union || !cell || !hm) return null;
    const mask = union;
    const n = mask.n, size = cell.heightmap!.size_km * 1000, res = size / n;
    let seen = 0;
    for (let i = 0; i < mask.data.length; i++) seen += mask.data[i];
    const areaKm2 = (seen * res * res) / 1e6;
    const toPx = (x: number, z: number): [number, number] => [(x + size / 2) / res - 0.5, (z + size / 2) / res - 0.5];
    let bld = { seen: 0, total: 0 };
    if (hm.buildings) {
      const pts: [number, number][] = [];
      for (let i = 0; i < hm.buildings.length / 6; i++) pts.push(toPx(hm.buildings[i * 6], hm.buildings[i * 6 + 1]));
      bld = shareInSight(mask.data, n, pts);
    }
    const towns = (places?.towns ?? []).map((tw) => ({ tw, p: locate(cell, tw[2], tw[3]) })).filter(({ p }) => Math.abs(p.x) < size / 2 && Math.abs(p.z) < size / 2);
    const vis = ({ p }: { p: { x: number; z: number } }) => { const [c, r] = toPx(p.x, p.z); return mask.data[Math.round(r) * n + Math.round(c)] === 1; };
    const named = (l: typeof towns) => l.map(({ tw, p }) => ({ name: lang === 'ar' ? tw[1] ?? tw[0] : tw[0], x: p.x, z: p.z }));
    const seenL = named(towns.filter(vis)), hiddenL = named(towns.filter((x) => !vis(x)));
    return { areaKm2, cellKm2: (size * size) / 1e6, bld, towns: towns.length, townSeen: seenL.map((x) => x.name), seenL, hiddenL };
  }, [union, cell, hm, places, lang]);

  // count each new placement during the challenge (same height only, so it stays fair)
  useEffect(() => {
    if (!chal || chal.revealed || !stats || !site || counted.current === key || h !== chal.h || !stats.bld.total || extra) return;
    counted.current = key;
    const pct = Math.round((stats.bld.seen / stats.bld.total) * 100);
    const mine = !chal.mine || pct > chal.mine.pct ? { lat: site[0], lon: site[1], pct } : chal.mine;
    setChal({ ...chal, tries: chal.tries + 1, mine });
    if (pct >= chal.vex.pct) {
      emitVex({ type: 'say', text: t('ch.sayWin', { pct: num(pct), vex: num(chal.vex.pct) }) });
      finishChallenge(true);
    }
  }, [chal, stats, site, key, h, extra, finishChallenge, t, num]);

  const reported = useRef('');
  useEffect(() => {
    if (!stats || reported.current === key || !stats.bld.total) return;
    reported.current = key;
    emitVex({ type: 'progress', ev: { type: 'tower', bldPct: Math.round((stats.bld.seen / stats.bld.total) * 100) } });
  }, [stats, key]);
  const overlay = useMemo(() => (union ? maskUrl(union.data, union.n) : null), [union]);
  const layerInput = useMemo(() => (hm && cell && hm.id === cell.id ? { heights: hm.heights, slope: hm.slope, n: hm.px, res: hm.resM, layers: hm.layers } : null), [hm, cell]);
  const layerUrl = useLayerUrl(layer, layerInput);
  const probeInfo = useMemo(() => {
    if (!probe || !cell || !layerInput || !hm) return null;
    const p = locate(cell, probe[0], probe[1]);
    if (Math.abs(p.x) > size / 2 || Math.abs(p.z) > size / 2) return { outside: true as const };
    const [c, r] = toPx(p.x, p.z);
    const data = probeAt(layerInput, c, r);
    if (!data) return { outside: true as const };
    const seen = union ? union.data[Math.round(r) * union.n + Math.round(c)] === 1 : null;
    const prof = xz ? losProfile({ heights: hm.heights, n: hm.px, res: size / hm.px, from: toPx(xz.x, xz.z), to: [c, r], towerH: h, targetH: TARGET_H }) : null;
    return { outside: false as const, data, seen, prof };
  }, [probe, cell, layerInput, hm, size, toPx, union, xz, h]);
  const tower = useMemo(() => (xz ? { x: xz.x, z: xz.z, h } : null), [xz, h]);
  // lift the drone above the tower so the coverage reads at a glance
  useEffect(() => {
    if (!hm || !tower) return;
    const id = window.setTimeout(() => drone.current?.setAltitude(250), 1200);
    return () => window.clearTimeout(id);
  }, [hm, tower]);
  const startTour = () => {
    if (!stats || !tower) return;
    drone.current?.tour(towerTour(tower, stats.seenL, stats.hiddenL, (k, v) => t(k, v)));
    setTouring(true);
  };
  const onEvent = (e: DroneEvent) => {
    if (e.type === 'tour') emitVex({ type: 'say', text: e.label });
    if (e.type === 'tourDone') setTouring(false);
  };
  // VEX presents the coverage: what the tower sees, what it misses, and the site checks
  const presentTower = () => {
    if (!stats || !site) return;
    const lines = [
      { text: t('tw.say.area', { h: num(h), km2: num(stats.areaKm2, 1), pct: num(Math.round((stats.areaKm2 / stats.cellKm2) * 100)) }), target: 'tower-map' },
      { text: stats.bld.total ? t('tw.say.bld', { pct: num(Math.round((stats.bld.seen / stats.bld.total) * 100)), seen: num(stats.bld.seen), total: num(stats.bld.total) }) : t('tw.say.noBld'), target: 'tower-report' },
      { text: stats.townSeen.length ? t('tw.say.towns', { n: num(stats.townSeen.length), list: stats.townSeen.slice(0, 4).join(lang === 'ar' ? '، ' : ', ') }) : t('tw.say.noTowns'), target: 'tower-report' },
      ...(checks ?? []).filter((c) => c.level !== 'ok').map((c) => ({ text: `${t(`land.checks.${c.key}`)} ${checkText(c)}`, target: 'tower-report' })),
      { text: t('tw.say.outro') },
    ];
    emitVex({ type: 'present', lines });
  };
  useEffect(() => {
    if (!stats || !checks || presented.current === key || tourRunning()) return;
    presented.current = key;
    const id = window.setTimeout(presentTower, 900);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, checks, key]);
  const droneMask = useMemo(() => (union ? { data: union.data, n: union.n } : null), [union]);
  // the cross-section from the tower to a chosen town
  const profile = useMemo(() => {
    if (!profileOf || !stats || !hm || !xz) return null;
    const town = [...stats.seenL, ...stats.hiddenL].find((x) => x.name === profileOf);
    if (!town) return null;
    return { name: town.name, p: losProfile({ heights: hm.heights, n: hm.px, res: size / hm.px, from: toPx(xz.x, xz.z), to: toPx(town.x, town.z), towerH: h, targetH: TARGET_H }) };
  }, [profileOf, stats, hm, xz, size, toPx, h]);

  const submit = () => {
    const p = parseLocation(text);
    if (p.kind === 'point') pick(p.lat, p.lon);
    else setMsg(t(p.kind === 'short' ? 'lc.find.short' : 'land.find.bad'));
  };
  const checkText = (c: Check) => {
    const vars = { ...c.vars };
    if (c.key === 'access' && c.code === 'paved' && vars.km === '<0.1') return t('lc.pavedNext');
    for (const k of ['km', 'tkm']) if (vars[k] === '<0.1') vars[k] = t('lc.lt100km');
    return t(`land.check.${c.key}.${c.code}`, vars);
  };

  useVexPage({
    page: 'scout-tower',
    data: stats && site ? {
      tower: { lat: +site[0].toFixed(5), lon: +site[1].toFixed(5), height_m: h, receiver_height_m: TARGET_H },
      area_in_sight_km2: +stats.areaKm2.toFixed(1), whole_cell_area_km2_for_comparison: +stats.cellKm2.toFixed(0), share_of_cell_in_sight_pct: Math.round((stats.areaKm2 / stats.cellKm2) * 100),
      buildings_in_sight: stats.bld, towns_in_sight: stats.townSeen, towns_in_cell: stats.towns,
      smooth_earth_horizon_km: +horizonKm(h, TARGET_H).toFixed(1),
      site_checks: (checks ?? []).map((c) => ({ topic: c.key, level: c.level, finding: checkText(c) })),
      limits: 'Line of sight only over NASADEM terrain inside one ~27 km cell; earth curvature with k = 4/3. Not a radio propagation model: no buildings blocking, no Fresnel zone, no power or frequency.',
    } : { note: 'No tower placed yet.' },
    targets: stats ? ['tower-map', 'tower-report', 'drone'] : ['tower-map'],
    chips: ['vex.chips.tower'],
  });

  return (
    <div className="page scout tower-tab">
      {tabs}
      <header className="lc-head">
        <p className="kicker">{t('tw.kicker')}</p>
        <h1>{t('tw.title')}</h1>
        <p className="lead">{t('tw.lead')}</p>
        <p className="note small">{t('tw.honest')}</p>
      </header>

      <div className="lc-grid">
        <section className="panel lc-map" data-vex="tower-map">
          <form className="land-find no-print" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('land.find.placeholder')} aria-label={t('land.find.placeholder')} dir="ltr" />
            <button type="submit" className="btn small primary">{t('tw.place')}</button>
          </form>
          <div className="seg tw-heights" role="group" aria-label={t('tw.height')}>
            <span className="small">{t('tw.height')}</span>
            {HEIGHTS.map((x) => <button key={x} type="button" className={h === x && hDraft == null ? 'active' : ''} onClick={() => setHeight(x)}>{num(x)} {t('land.unit.m')}</button>)}
            <input type="range" className="tw-slider" min={10} max={120} step={5} value={hDraft ?? h} onChange={(e) => setHDraft(Number(e.target.value))} aria-label={t('ip.slider')} />
            <b className="tw-hval">{num(hDraft ?? h)} {t('land.unit.m')}</b>
          </div>
          {msg && <p className="small warn-text" role="status">{msg}</p>}
          <MapContainer center={site ?? [23.3, 57.6]} zoom={site ? 11 : 7} minZoom={5} maxZoom={17} scrollWheelZoom className="land-leaflet">
            <NasaMapLayers s={nasa} onSwipe={onSwipe} />
            <TileLayer url={ESRI} attribution="Imagery © Esri, Maxar, Earthstar Geographics" maxZoom={18} />
            {grid && nasa.mode === 'off' && <OmanGrid cells={grid.cells} cellDeg={grid.method.cell_deg} valueOf={bldOf} label={t('grid.bldLabel')} places={places} />}
            {grid && <ZoomToCell cell={radarCell} cellDeg={grid.method.cell_deg} />}
            <MapClick inspect={inspect} onPick={pick} onProbe={(la, lo) => setProbe([la, lo])} />
            <FlyTo to={site} />
            {nasa.mode === 'off' && layerUrl && cell && <ImageOverlay url={layerUrl} bounds={cellBounds(cell)} opacity={1} zIndex={1} />}
            {showSight && (nasa.mode === 'off' || nasa.mode === 'lights') && overlay && cell && <ImageOverlay url={overlay} bounds={cellBounds(cell)} opacity={0.85} zIndex={3} />}
            {cell && site && <Rectangle bounds={cellBounds(cell)} interactive={false} pathOptions={{ color: '#7fd8ff', weight: 2, fill: false, dashArray: '6 6' }} />}
            {site && <Marker position={site} icon={TOWER_ICON} draggable eventHandlers={{ dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); pick(ll.lat, ll.lng); } }} />}
            {probe && <CircleMarker center={probe} radius={7} interactive={false} pathOptions={{ color: '#0b0f17', weight: 2, fillColor: '#fff', fillOpacity: 1 }} />}
            {probe && site && <Polyline positions={[site, probe]} interactive={false} pathOptions={{ color: probeInfo?.seen ? '#22c55e' : '#ef4444', weight: 2, dashArray: '5 5' }} />}
            {extra && <CircleMarker center={[extra.lat, extra.lon]} radius={8} interactive={false} pathOptions={{ color: '#fff', weight: 2, fillColor: '#a855f7', fillOpacity: 1 }} />}
            {chal?.revealed && (
              <CircleMarker center={[chal.vex.lat, chal.vex.lon]} radius={12} pathOptions={{ color: '#fde047', weight: 3, fillColor: '#a855f7', fillOpacity: 0.9 }} bubblingMouseEvents={false}>
                <Tooltip permanent direction="top" className="best-label">VEX {num(chal.vex.pct)}%</Tooltip>
              </CircleMarker>
            )}
            {best?.map((b, i) => (
              <CircleMarker key={`${b.lat},${b.lon}`} center={[b.lat, b.lon]} radius={11} pathOptions={{ color: '#fde047', weight: 3, fillColor: '#0b0f17', fillOpacity: 0.8 }} eventHandlers={{ click: (e) => { e.originalEvent.stopPropagation(); } }} bubblingMouseEvents={false}>
                <Tooltip permanent direction="center" className="best-label">{i + 1}</Tooltip>
              </CircleMarker>
            ))}
          </MapContainer>
          {site && cell && (
            <LayerBar value={layer} onChange={setLayer} hasCover={!!hm?.layers} extra={
              <div className="sight-key small">
                <label><input type="checkbox" checked={showSight} onChange={(e) => setShowSight(e.target.checked)} /> 📡 {t('ml.sight')}</label>
                {showSight && <span><i className="k sight" /> {t('ml.sightKey', { rh: TARGET_H })}</span>}
                <span><i className="k cellbox" /> {t('ml.cellKey')}</span>
              </div>
            } />
          )}
          <NasaBar s={nasa} set={setNasa} at={site} />
          {site && cell && (
            <div className="probe-row">
              <InspectToggle on={inspect} onChange={(v) => { setInspect(v); if (!v) setProbe(null); }} />
              <span className="small muted">{inspect ? t('ip.hint') : t('ip.drag')}</span>
            </div>
          )}
          {probe && probeInfo?.outside && <p className="small warn-text">{t('ip.outside')}</p>}
          {probe && probeInfo && !probeInfo.outside && (
            <ProbeCard p={probeInfo.data} lat={probe[0]} lon={probe[1]} onClose={() => setProbe(null)}>
              {probeInfo.seen != null && <p className={`small ${probeInfo.seen ? 'ok-text' : 'warn-text'}`}><b>{probeInfo.seen ? t('ip.seen') : t('ip.hidden')}</b></p>}
              {probeInfo.prof && <ProfileChart p={probeInfo.prof} name={t('ip.here')} />}
            </ProbeCard>
          )}
          <p className="small muted grid-legend"><span className="grid-ramp" aria-hidden="true" /> {t('grid.bldLegend')}</p>
          <p className="small muted">{t('tw.mapHint')}</p>
        </section>

        <aside className="panel lc-report tw-report" data-vex="tower-report" aria-live="polite">
          {!site && <TowerStart onPick={pick} />}
          {site && grid && !cell && <p className="warn-text">{t('land.outside')}</p>}
          {site && cell && (busy || !stats) && <p className="muted">{t('tw.computing')}</p>}
          {stats && site && (
            <>
              <h2>{t('tw.reportTitle', { h: num(h) })}</h2>
              <p className="small muted" dir="ltr">{site[0].toFixed(5)}, {site[1].toFixed(5)}</p>
              <dl className="tw-stats">
                <div><dt>{t('tw.area')}</dt><dd>{num(stats.areaKm2, 1)} {t('land.unit.km2')} <small className="muted">{t('tw.ofCell', { pct: num(Math.round((stats.areaKm2 / stats.cellKm2) * 100)) })}</small></dd></div>
                <div><dt>{t('tw.buildings')}</dt><dd>{stats.bld.total ? `${num(Math.round((stats.bld.seen / stats.bld.total) * 100))}%` : '–'} <small className="muted">{t('tw.bldCount', { seen: num(stats.bld.seen), total: num(stats.bld.total) })}</small></dd></div>
                <div><dt>{t('tw.towns')}</dt><dd>{num(stats.townSeen.length)} / {num(stats.towns)}</dd></div>
                <div><dt>{t('tw.horizon')}</dt><dd>{num(horizonKm(h, TARGET_H), 1)} {t('land.unit.km')}</dd></div>
              </dl>
              {stats.townSeen.length > 0 && <p className="small">{t('tw.townList')} {stats.townSeen.slice(0, 12).join(lang === 'ar' ? '، ' : ', ')}{stats.townSeen.length > 12 ? '…' : ''}</p>}
              {checks && (
                <ul className="land-checks">
                  {checks.map((c) => (
                    <li key={c.key} className={c.level}><span className="ic" aria-hidden>{LEVEL_ICON[c.level]}</span><span><b>{t(`land.checks.${c.key}`)}</b> {checkText(c)}</span></li>
                  ))}
                </ul>
              )}
              {extra && <p className="small note">🟣 {t('tb.network')} <button type="button" className="linkish" onClick={() => setExtra(null)}>{t('tb.removeSecond')}</button></p>}

              <h3 className="land-sub">{t('tb.title')}</h3>
              <div className="land-actions no-print">
                <button type="button" className="btn small primary" disabled={bestBusy || !weights || (!!chal && !chal.revealed)} onClick={() => void findBest(false)}>🔍 {bestBusy ? t('tb.searching') : t('tb.find')}</button>
                {stats.hiddenL.length > 0 && !extra && <button type="button" className="btn small ghost" disabled={bestBusy || !weights || (!!chal && !chal.revealed)} onClick={() => void findBest(true)}>➕ {t('tb.second')}</button>}
              </div>
              {!chal && <button type="button" className="btn small ghost chal-btn" disabled={chalBusy || !weights} onClick={() => void startChallenge()}>🏆 {chalBusy ? t('tb.searching') : t('ch.start')}</button>}
              {chal && (
                <div className={`chal-card ${chal.revealed ? (chal.won ? 'won' : 'lost') : ''}`} data-vex="challenge" role="status">
                  <b>🏆 {t('ch.title')}</b>
                  <p className="small">{chal.revealed ? (chal.won ? t('ch.won', { pct: num(chal.mine?.pct ?? 0), vex: num(chal.vex.pct) }) : t('ch.lost', { pct: num(chal.mine?.pct ?? 0), vex: num(chal.vex.pct) })) : t('ch.how', { h: num(chal.h) })}</p>
                  <div className="chal-score">
                    <span>{t('ch.you')}: <b>{chal.mine ? `${num(chal.mine.pct)}%` : '–'}</b></span>
                    <span>VEX: <b>{chal.revealed ? `${num(chal.vex.pct)}%` : '??'}</b></span>
                    <span>{t('ch.tries')}: <b>{num(chal.tries)}</b></span>
                  </div>
                  {h !== chal.h && !chal.revealed && <p className="small warn-text">{t('ch.height', { h: num(chal.h) })}</p>}
                  <div className="land-actions">
                    {!chal.revealed && <button type="button" className="btn tiny" onClick={() => finishChallenge(!!chal.mine && chal.mine.pct >= chal.vex.pct)}>{t('ch.reveal')}</button>}
                    {chal.revealed && <button type="button" className="btn tiny" onClick={() => pick(chal.vex.lat, chal.vex.lon)}>{t('tb.place')}</button>}
                    {chal.mine && <button type="button" className="btn tiny ghost" onClick={() => pick(chal.mine!.lat, chal.mine!.lon)}>{t('ch.backMine')}</button>}
                    <button type="button" className="btn tiny ghost" onClick={() => setChal(null)}>{t('ch.end')}</button>
                  </div>
                  <p className="small muted">{t('ch.note')}</p>
                </div>
              )}
              {best && (
                <ol className="tb-list" data-vex="tower-best">
                  {best.map((b, i) => (
                    <li key={`${b.lat},${b.lon}`}>
                      <span className="tb-n">{i + 1}</span>
                      <span>{t('tb.site', { pct: num(b.pct) })}<small className="muted" dir="ltr"> {b.lat.toFixed(4)}, {b.lon.toFixed(4)}</small></span>
                      <button type="button" className="btn tiny" onClick={() => pick(b.lat, b.lon)}>{t('tb.place')}</button>
                      {site && !extra && <button type="button" className="btn tiny ghost" onClick={() => { setExtra({ lat: b.lat, lon: b.lon, mask: null }); setBest(null); }}>{t('tb.addSecond')}</button>}
                    </li>
                  ))}
                </ol>
              )}

              {curve && curve.key === key && (
                <>
                  <h3 className="land-sub">{t('tc.title')}</h3>
                  <HeightCurve curve={curve.pts} current={h} onPick={setHeight} />
                </>
              )}

              {stats.hiddenL.length > 0 && (
                <>
                  <h3 className="land-sub">{t('tbs.title', { n: num(stats.hiddenL.length) })}</h3>
                  <ul className="tb-blind">
                    {[...stats.hiddenL].sort((a, b) => Math.hypot(a.x - (xz?.x ?? 0), a.z - (xz?.z ?? 0)) - Math.hypot(b.x - (xz?.x ?? 0), b.z - (xz?.z ?? 0))).slice(0, 6).map((x) => (
                      <li key={x.name}><span>{x.name}</span> <small className="muted">{num(Math.hypot(x.x - (xz?.x ?? 0), x.z - (xz?.z ?? 0)) / 1000, 1)} {t('land.unit.km')}</small>
                        <button type="button" className="btn tiny ghost" onClick={() => setProfileOf(x.name)}>{t('tbs.profile')}</button></li>
                    ))}
                  </ul>
                </>
              )}
              {stats.seenL.length > 0 && !profile && <p className="small"><button type="button" className="linkish" onClick={() => setProfileOf(stats.seenL[0].name)}>{t('tbs.profileSeen', { name: stats.seenL[0].name })}</button></p>}
              {profile && <ProfileChart p={profile.p} name={profile.name} />}

              <p className="small note">{t('tw.label')}</p>
              <div className="land-actions no-print">
                <button type="button" className="btn ghost" onClick={presentTower}>{t('lc.present')}</button>
                <ShareButton spec={(): ShareSpec | null => (hm && union && xz && site ? {
                  title: t('sh.towerTitle', { h: num(h) }),
                  subtitle: `${site[0].toFixed(4)}, ${site[1].toFixed(4)}${extra ? ` · ${t('sh.twoTowers')}` : ''}`,
                  stats: [
                    { label: t('tw.area'), value: `${num(stats.areaKm2, 1)} ${t('land.unit.km2')}` },
                    { label: t('tw.buildings'), value: stats.bld.total ? `${num(Math.round((stats.bld.seen / stats.bld.total) * 100))}%` : '–' },
                    { label: t('tw.towns'), value: `${num(stats.townSeen.length)} / ${num(stats.towns)}` },
                    { label: t('tw.horizon'), value: `${num(horizonKm(h, TARGET_H), 1)} ${t('land.unit.km')}` },
                  ],
                  note: t('sh.noteTower'),
                  terrain: { heights: hm.heights, slope: hm.slope, n: hm.px, res: hm.resM },
                  overlay: { data: union.data, n: union.n, rgb: [40, 210, 255] },
                  markers: [{ c: toPx(xz.x, xz.z)[0], r: toPx(xz.x, xz.z)[1], color: '#e5484d' }, ...(extra ? (() => { const e = locate(cell!, extra.lat, extra.lon); const [c, r] = toPx(e.x, e.z); return [{ c, r, color: '#a855f7' }]; })() : [])],
                  url: window.location.href, fileName: 'vex-tower.png',
                } : null)} />
                <button type="button" className="btn ghost" onClick={() => { startTour(); document.querySelector('.land-drone')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>{t('dc.tour')}</button>
                <button type="button" className="btn ghost" onClick={() => emitVex({ type: 'open', question: t('vex.chips.tower') })}>{t('lc.askVex')}</button>
              </div>
              <p className="small muted">{t('tw.method', { k: '4/3', rh: TARGET_H })}</p>
            </>
          )}
        </aside>
      </div>

      {cell && hm && hm.id === cell.id && tower && (
        <section className="panel land-drone" data-vex="drone">
          <div className="land-drone-bar"><h2>{t('tw.droneTitle')}</h2></div>
          <div className="land-drone-view">
            <DroneHud tel={tel} />
            {places && grid && (
              <OmanRadar
                places={places}
                cells={grid.cells}
                cellDeg={grid.method.cell_deg}
                colorOf={(c) => gridColor(bldOf(c).v)}
                sel={cell}
                drone={tel ? { lat: tel.lat, lon: tel.lon, heading: tel.heading } : null}
                hereLabel={tel ? describePlace(places, tel.lat, tel.lon, t, loc, true) : describePlace(places, cell.lat, cell.lon, t, loc, false)}
                onPick={(c) => { setRadarCell(c); document.querySelector('.lc-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}
              />
            )}
            <SafeBox key={cell.id} fallback={<p className="center-msg">{t('scout.viewFail')}</p>}>
              <DroneView
                key={cell.id}
                ref={drone}
                cell={cell}
                heights={hm.heights}
                slope={hm.slope}
                px={hm.px}
                resM={hm.resM}
                lens={layer}
                body="mars"
                wind={null}
                layers={hm.layers}
                buildings={hm.buildings}
                start={{ x: tower.x, z: tower.z + 500 }}
                tower={tower}
                mask={showSight ? droneMask : null}
                hour={16}
                onTelemetry={(x) => { setTel(x); if (!x.auto && touring) setTouring(false); }}
                onEvent={onEvent}
              />
            </SafeBox>
          </div>
          <DroneControls drone={drone} tel={tel} onTour={startTour} touring={touring} />
          <LayerBar value={layer} onChange={setLayer} hasCover={!!hm.layers} />
          <p className="small muted">{t('tw.droneNote')}</p>
        </section>
      )}

      <details className="panel lx-panel">
        <summary><b>📐 {t('lx.title')}</b></summary>
        <LosExplainer />
      </details>
    </div>
  );
}
