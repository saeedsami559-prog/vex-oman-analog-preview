import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, ImageOverlay, MapContainer, Polyline, Rectangle, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { loadBuildings, loadCellLayers, loadHeightmap, SAFE_DEG, slopeField, useCellLayers, useScoutGrid, type ScoutCell } from '../../lib/scout';
import { usePlaces } from '../../lib/places';
import {
  cellAt, landChecks, loadLandCell, loadLandModel, locate, pixelCentre, plotFeatures, pointsOfInterest, scoreLand,
  wadiDistance, type Check, type LandCellData, type LandModel, type PlotFeatures,
} from '../../lib/land';
import { distanceParts, placeLine, plainVerdict, plotHealth, topPercent, verdictMood } from '../../lib/landReport';
import { parseLocation } from '../../lib/geoParse';
import { emitVex, useVexPage } from '../../lib/vexBus';
import DroneView, { type DroneEvent, type DroneHandle, type ScanResult, type Telemetry } from '../scout/DroneView';
import DroneControls, { DroneHud } from '../scout/DroneControls';
import { landTour } from '../../lib/tours';
import { narrateLand } from '../../lib/narrate';
import SafeBox from '../common/SafeBox';
import OmanGrid, { gridColor, ZoomToCell } from './OmanGrid';
import FloodSim, { type FloodOverlay } from './FloodSim';
import ShareButton, { type ShareSpec } from '../common/ShareCard';
import { LandStart, loadCompare, PlotCompare, saveCompare, SunCard } from './LandExtras';
import { downstreamPath } from '../../lib/plotTools';
import { toLatLonCell, drainAt } from '../../lib/land';
import OmanRadar from '../scout/OmanRadar';
import { modeFrom, NasaBar, NasaMapLayers, nasaInitial, type NasaState } from '../scout/NasaLayers';
import { InspectToggle, LayerBar, MapClick, ProbeCard, useLayerUrl } from '../scout/LayerBar';
import { probeAt, type MapLayer } from '../../lib/mapLayers';
import { describePlace } from '../../lib/places';
import { tourRunning } from '../../lib/judgeTour';

const M = 111320;
const LEVEL_ICON: Record<Check['level'], string> = { ok: '✓', warn: '!', bad: '✕' };
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

/** Score colour for the map overlay and the dial: red (unlike built land) -> amber -> green (like built land). */
export function rampRgb(p: number): [number, number, number] {
  const stops: [number, number[]][] = [[0, [178, 44, 52]], [0.5, [230, 172, 60]], [1, [52, 176, 92]]];
  for (let i = 1; i < stops.length; i++) {
    if (p <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const t = (p - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * t)) as [number, number, number];
    }
  }
  return [52, 176, 92];
}

function overlayUrl(land: Uint8ClampedArray): string {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const r = land[i * 4];
    if (!r) continue;
    const [cr, cg, cb] = rampRgb(r / 255);
    img.data.set([cr, cg, cb, 150], i * 4);
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function cellBounds(cell: ScoutCell): [[number, number], [number, number]] {
  const half = (cell.heightmap!.size_km * 1000) / 2;
  const dLat = half / M, dLon = half / (M * Math.cos((cell.lat * Math.PI) / 180));
  return [[cell.lat - dLat, cell.lon - dLon], [cell.lat + dLat, cell.lon + dLon]];
}

function FlyTo({ to }: { to: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (to) map.flyTo(to, Math.max(map.getZoom(), 15), { duration: 0.8 });
  }, [to, map]);
  return null;
}
/** Leaflet measures its box once; the bottom sheet and tab switches change it, so measure again. */
function Resize() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

interface Drone3d { id: string; heights: Float32Array; slope: Float32Array; px: number; resM: number; layers: { cover: Uint8Array; water: Uint8Array } | null; buildings: Float32Array | null }

export default function LandCheck({ tabs }: { tabs: React.ReactNode }) {
  const { t, lang, num } = useI18n();
  const { grid } = useScoutGrid();
  const cellLayers = useCellLayers();
  const places = usePlaces();
  const { loc } = useI18n();
  const [radarCell, setRadarCell] = useState<ScoutCell | null>(null);
  const [showRain, setShowRain] = useState(false);
  const [flood, setFlood] = useState<FloodOverlay>(null);
  const [plotArea, setPlotArea] = useState(600); // m², the plot drawn on the map
  const [inCompare, setInCompare] = useState(loadCompare);
  useEffect(() => { const h = () => setInCompare(loadCompare()); window.addEventListener('vex-compare', h); return () => window.removeEventListener('vex-compare', h); }, []);
  // Oman in pixels, for this page's purpose: how much of each ~27 km cell is built up (ESA WorldCover class 50)
  const builtOf = useCallback((c: ScoutCell) => {
    const pct = cellLayers?.cells[c.id]?.landcover_pct?.['50'];
    return pct == null ? { v: null, text: '–' } : { v: Math.min(1, pct / 15), text: `${pct < 0.1 ? '<0.1' : pct.toFixed(1)}%` };
  }, [cellLayers]);
  const [params, setParams] = useSearchParams();
  const [model, setModel] = useState<LandModel | null>(null);
  const [plot, setPlot] = useState<[number, number] | null>(null);
  const [text, setText] = useState('');
  const [findMsg, setFindMsg] = useState<string | null>(null);
  const [data, setData] = useState<LandCellData | null>(null);
  const [loading, setLoading] = useState(false);
  const [showAi, setShowAi] = useState(true);
  const [showHouse, setShowHouse] = useState(true);
  const [houseDeg, setHouseDeg] = useState(0);
  const [hour, setHour] = useState(15);
  const [drone3d, setDrone3d] = useState<Drone3d | null>(null);
  const [layer, setLayer] = useState<MapLayer>('satellite');
  const [nasa, setNasa] = useState<NasaState>(nasaInitial);
  const onSwipe = useCallback((v: number) => setNasa((n) => ({ ...n, swipe: v })), []);
  // a link (or the judges' tour) can open a NASA layer: ?nasa=past, today, rain or lights
  const nasaQ = modeFrom(params.get('nasa'));
  useEffect(() => { if (nasaQ) setNasa((n) => ({ ...n, mode: nasaQ })); }, [nasaQ]);
  const [inspect, setInspect] = useState(false);
  const [probe, setProbe] = useState<[number, number] | null>(null);
  const [tourMsg, setTourMsg] = useState<string | null>(null);
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [touring, setTouring] = useState(false);
  const presented = useRef<string | null>(null);
  const [scan, setScan] = useState<{ plot: string; r: ScanResult } | null>(null);
  const [sheet, setSheet] = useState<'peek' | 'open'>('peek');
  // phones: while the drone view is on screen, the report sheet shrinks to a thin bar so it never covers the sticks
  const [droneInView, setDroneInView] = useState(false);
  const [copied, setCopied] = useState<'coords' | 'link' | null>(null);
  const drone = useRef<DroneHandle>(null);
  const droneBox = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const autoScan = useRef<string | null>(null);
  const moodFor = useRef<string | null>(null);

  useEffect(() => { void loadLandModel().then(setModel); }, []);
  // a shared link (?tab=land&lat=&lon=) opens on that plot
  useEffect(() => {
    const la = Number(params.get('lat')), lo = Number(params.get('lon'));
    if (params.get('lat') && Number.isFinite(la) && Number.isFinite(lo) && (!plot || Math.abs(plot[0] - la) > 1e-6 || Math.abs(plot[1] - lo) > 1e-6)) setPlot([la, lo]);
    else if (!params.get('lat') && plot) setPlot(null); // back to the start page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const cell = useMemo(() => (grid && plot ? cellAt(grid.cells, plot[0], plot[1]) : null), [grid, plot]);
  const heat = useMemo(() => {
    const v = (cell ? cellLayers?.cells[cell.id]?.lst_day ?? [] : []).filter((x): x is number => x != null);
    return v.length ? Math.max(...v) : 45;
  }, [cell, cellLayers]);

  const pick = useCallback((lat: number, lon: number) => {
    setPlot([lat, lon]);
    setScan(null);
    setTourMsg(null);
    setFindMsg(null);
    setSheet('peek');
    setParams({ tab: 'land', lat: lat.toFixed(5), lon: lon.toFixed(5) }, { replace: true });
  }, [setParams]);

  useEffect(() => {
    if (!cell) { setData(null); return; }
    if (data?.cell.id === cell.id) return;
    let alive = true;
    setLoading(true);
    void loadLandCell(cell, heat).then((d) => { if (alive) { setData(d); setLoading(false); } });
    return () => { alive = false; };
  }, [cell, heat, data]);

  const drawHd = useMemo(() => (data ? { heights: data.hd, px: 256, resM: (data.cell.heightmap!.size_km * 1000) / 256 } : null), [data]);
  const deps = useMemo(() => (grid && model && places ? { cells: grid.cells, model, places, layers: cellLayers?.cells ?? null } : null), [grid, model, places, cellLayers]);
  // where rainwater runs: channels with at least 1 km² draining into them (from the land atlas), and the route from the plot
  const rainUrl = useMemo(() => {
    if (!data?.land) return null;
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d')!;
    const img = g.createImageData(128, 128);
    for (let r = 0; r < 128; r++) for (let k = 0; k < 128; k++) {
      const a = drainAt(data.land, r, k) ?? 0;
      if (a >= 1) img.data.set([40, 140, 255, Math.min(255, 110 + Math.log10(a) * 60)], (r * 128 + k) * 4);
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL();
  }, [data]);
  const rainPath = useMemo(() => {
    if (!data || !plot || !cell?.heightmap || data.cell.id !== cell.id) return null;
    const size = cell.heightmap.size_km * 1000, step = size / 256;
    const { x, z } = locate(cell, plot[0], plot[1]);
    const r0 = Math.min(255, Math.max(0, Math.floor((z + size / 2) / step))), c0 = Math.min(255, Math.max(0, Math.floor((x + size / 2) / step)));
    const path = downstreamPath(data.hd, 256, r0, c0, 300);
    const pts = path.map(([r, k]) => toLatLonCell(cell, -size / 2 + (k + 0.5) * step, -size / 2 + (r + 0.5) * step));
    return { pts, km: ((path.length - 1) * step) / 1000 };
  }, [data, plot, cell]);
  // the flood simulation runs on the 256 px (~109 m) heightmap; Landsat water (128 px) is sampled onto it
  const floodIn = useMemo(() => {
    if (!data || !plot || !cell?.heightmap || data.cell.id !== cell.id) return null;
    const size = cell.heightmap.size_km * 1000, step = size / 256;
    const { x, z } = locate(cell, plot[0], plot[1]);
    const w128 = drone3d && drone3d.id === cell.id ? drone3d.layers?.water ?? null : null;
    let water: Uint8Array | null = null;
    if (w128) { water = new Uint8Array(256 * 256); for (let r = 0; r < 256; r++) for (let k = 0; k < 256; k++) water[r * 256 + k] = w128[(r >> 1) * 128 + (k >> 1)]; }
    return { heights: data.hd, n: 256, res: step, water, plotPx: [(x + size / 2) / step - 0.5, (z + size / 2) / step - 0.5] as [number, number] };
  }, [data, plot, cell, drone3d]);
  const droneFlood = useMemo(() => (flood ? { data: flood.data, n: flood.n, color: flood.color, alpha: flood.alpha } : null), [flood]);
  const half = Math.sqrt(Math.max(100, plotArea)) / 2;
  const overlay = useMemo(() => (data?.land ? overlayUrl(data.land) : null), [data]);

  const report = useMemo(() => {
    if (!data || !plot || !model || !places || data.cell.id !== cell?.id) return null;
    const f: PlotFeatures = plotFeatures(data, places.towns, plot[0], plot[1]);
    const score = scoreLand(model, f);
    const pois = pointsOfInterest(data, f.row, f.col);
    const checks = landChecks(f, { wadiM: wadiDistance(pois) });
    const where = placeLine(places, plot[0], plot[1]);
    const sorted = [...score.contributions].sort((a, b) => b.points - a.points);
    const verdict = plainVerdict(checks, score.percentile);
    return {
      f, score, pois, checks, where, verdict, top: topPercent(score.percentile),
      up: sorted.filter((c) => c.points > 0.05).slice(0, 3), down: sorted.filter((c) => c.points < -0.05).reverse().slice(0, 3),
    };
  }, [data, plot, model, places, cell]);

  // VEX reacts once per plot: sparkles for an excellent plot, a worried head-shake for a wadi
  useEffect(() => {
    if (!report || !plot) return;
    const k = plot.join(',');
    if (moodFor.current === k) return;
    moodFor.current = k;
    const mood = verdictMood(report.verdict.key);
    emitVex({ type: 'mood', mood, sparkle: report.verdict.key === 'great' });
    emitVex({ type: 'progress', ev: { type: 'land', verdict: report.verdict.key } });
  }, [report, plot]);

  const plotXZ = useMemo(() => (cell && plot ? locate(cell, plot[0], plot[1]) : null), [cell, plot]);
  const house = useMemo(() => (showHouse && plotXZ ? { x: plotXZ.x, z: plotXZ.z, angle: (houseDeg * Math.PI) / 180 } : null), [showHouse, plotXZ, houseDeg]);

  // the drone flies there on its own: 3D data for the plot's cell
  useEffect(() => {
    if (!report || !cell?.heightmap || drone3d?.id === cell.id) return;
    let alive = true;
    const resM = cell.heightmap.res_m;
    void Promise.all([loadHeightmap(cell), loadCellLayers(cell).catch(() => null), loadBuildings(cell).catch(() => null)]).then(([{ heights, px }, lay, bld]) => {
      if (alive) setDrone3d({ id: cell.id, heights, px, resM, slope: slopeField(heights, px, resM), layers: lay, buildings: bld });
    });
    return () => { alive = false; };
  }, [report, cell, drone3d]);

  useEffect(() => {
    const el = Math.max(3, 72 * Math.sin(((hour - 6) / 12) * Math.PI)), az = 90 + (hour - 6) * 15;
    drone.current?.setSun(el, az);
  }, [hour, drone3d]);

  // when the drone view is ready for a new plot: fly to it, then run the scan there
  const plotKey = plot ? plot.join(',') : '';
  useEffect(() => {
    if (!drone3d || !cell || drone3d.id !== cell.id || !plotXZ || autoScan.current === plotKey) return;
    const id = window.setTimeout(() => {
      autoScan.current = plotKey;
      drone.current?.tour([{ x: plotXZ.x, z: plotXZ.z, label: t('tour.land.arrive'), agl: 70, orbit: 90, hold: 9 }]);
      setTouring(true);
      setTourMsg(t('lc.flying'));
    }, 900);
    return () => window.clearTimeout(id);
  }, [drone3d, cell, plotXZ, plotKey, t]);

  const fmt = (n: number, d = 1) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const dist = (km: number) => { const p = distanceParts(km); return p.key === 'lt100' ? t('lc.lt100') : `${p.km} ${t('land.unit.km')}`; };
  const featLabel = (name: string) => (lang === 'ar' ? model?.features.find((x) => x.name === name)?.ar : model?.features.find((x) => x.name === name)?.en) ?? name;
  const valText = (v: number, u: string) => (u === 'km' ? dist(v) : `${fmt(v)} ${t(`land.unit.${u}`)}`);
  const checkText = (c: Check) => {
    const vars = { ...c.vars };
    // "<0.1 km" reads "less than 100 m"
    if (c.key === 'access' && c.code === 'paved' && vars.km === '<0.1') return t('lc.pavedNext');
    for (const k of ['km', 'tkm']) if (vars[k] === '<0.1') vars[k] = t('lc.lt100km');
    return t(`land.check.${c.key}.${c.code}`, vars);
  };

  const startTour = () => {
    if (!report || !cell || !plotXZ) return;
    const pois = report.pois.map((p) => ({ kind: p.kind, m: p.m, ...pixelCentre(cell, p.row, p.col) }));
    const pts = landTour(plotXZ, pois, drone3d?.buildings ?? null, (k, v) => t(k, v));
    autoScan.current = plotKey;
    drone.current?.tour(pts);
    setTouring(true);
    setTourMsg(t('land.tour.start'));
    droneBox.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const onEvent = (e: DroneEvent) => {
    if (e.type === 'tour') { setTourMsg(e.label); emitVex({ type: 'say', text: e.label }); }
    if (e.type === 'tourDone') {
      setTouring(false);
      const r = drone.current?.scan();
      if (r) setScan({ plot: plotKey, r });
      setTourMsg(t('land.tour.done'));
    }
  };

  const submitText = async () => {
    const p = parseLocation(text);
    if (p.kind === 'point') { pick(p.lat, p.lon); return; }
    if (p.kind === 'short') {
      setFindMsg(t('lc.find.resolving'));
      try {
        const r = await fetch(`/api/resolve?u=${encodeURIComponent(p.url)}`, { signal: AbortSignal.timeout(9000) });
        const out = (await r.json()) as { url?: string };
        const q = out.url ? parseLocation(out.url) : { kind: 'none' as const };
        if (q.kind === 'point') { pick(q.lat, q.lon); return; }
      } catch { /* fall through */ }
      setFindMsg(t('lc.find.short'));
      return;
    }
    setFindMsg(t('land.find.bad'));
  };
  const myLocation = () => {
    if (!navigator.geolocation) { setFindMsg(t('lc.find.noGeo')); return; }
    setFindMsg(t('lc.find.locating'));
    navigator.geolocation.getCurrentPosition((p) => pick(p.coords.latitude, p.coords.longitude), () => setFindMsg(t('lc.find.noGeo')), { enableHighAccuracy: true, timeout: 10000 });
  };
  const copy = async (what: 'coords' | 'link') => {
    if (!plot) return;
    const coords = `${plot[0].toFixed(5)}, ${plot[1].toFixed(5)}`;
    const link = `${location.origin}${location.pathname}#/scout?tab=land&lat=${plot[0].toFixed(5)}&lon=${plot[1].toFixed(5)}`;
    try {
      await navigator.clipboard.writeText(what === 'coords' ? coords : link);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1800);
    } catch { /* clipboard blocked: the text is visible on the page */ }
  };

  // VEX presents the report: verdict, place, score, the checks (problems first) and the drone scan
  const presentReport = () => {
    if (!report || !plot) return;
    const where = report.where.at
      ? t('lc.say.at', { place: [lang === 'ar' ? report.where.at[1] ?? report.where.at[0] : report.where.at[0], report.where.gov ? (lang === 'ar' ? report.where.gov.ar : report.where.gov.en) : null].filter(Boolean).join(lang === 'ar' ? '، ' : ', ') })
      : report.where.from ? t('lc.say.from', { km: fmt(report.where.from.km, report.where.from.km < 10 ? 1 : 0), town: lang === 'ar' ? report.where.from.town[1] ?? report.where.from.town[0] : report.where.from.town[0] }) : '';
    const s0 = scan && scan.plot === plotKey ? scan.r : null;
    emitVex({
      type: 'present',
      lines: narrateLand({
        verdict: t(`lc.verdict.${report.verdict.key}`),
        where,
        scoreLine: t('lc.say.score', { top: num(report.top) }),
        checks: report.checks.map((c) => ({ key: c.key, level: c.level, label: t(`land.checks.${c.key}`), text: checkText(c) })),
        scan: s0 ? t('lc.say.scan', { pct: num(Math.round(s0.safe * 100)), r: num(Math.round(s0.radiusM)) }) : null,
        okIntro: t('lc.say.ok'),
        outro: t('lc.say.outro'),
      }),
    });
  };
  // present it once per plot, when the report is ready
  useEffect(() => {
    if (!report || !plot || presented.current === plotKey || tourRunning()) return;
    presented.current = plotKey;
    const id = window.setTimeout(presentReport, 1200);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, plotKey]);

  // the assistant's view of this plot (numbers only, no personal data)
  const vexData = report && plot ? {
    plot: { lat: +plot[0].toFixed(5), lon: +plot[1].toFixed(5), governorate: report.where.gov?.en ?? null, in_place: report.where.at?.[0] ?? null, nearest_town: report.where.from ? { name: report.where.from.town[0], km: +report.where.from.km.toFixed(1) } : null },
    verdict: t(`lc.verdict.${report.verdict.key}`),
    model: {
      what: "AI model of where people in Oman have built (615,453 mapped buildings). 'top_percent' = share of Oman's land that looks at least as built-on as this plot (smaller is better).",
      top_percent: report.top,
      factors_up: report.up.map((c) => ({ feature: c.feature.en, label: featLabel(c.feature.name), value: +c.value.toFixed(2), unit: c.feature.unit })),
      factors_down: report.down.map((c) => ({ feature: c.feature.en, label: featLabel(c.feature.name), value: +c.value.toFixed(2), unit: c.feature.unit })),
    },
    checks: report.checks.map((c) => ({ topic: c.key, level: c.level, finding: checkText(c) })),
    nearby: report.pois.map((p) => ({ kind: p.kind, distance_m: Math.round(p.m) })),
    drone_scan: scan && scan.plot === plotKey ? { radius_m: Math.round(scan.r.radiusM), gentle_ground_pct: Math.round(scan.r.safe * 100), mean_slope_deg: +scan.r.meanSlope.toFixed(1) } : null,
    limits: 'Pixel ~217 m; terrain NASADEM ~30 m; roads from OpenStreetMap may be incomplete; no soil, ownership or permit data. A first screening from satellite data, not a soil test or a permit.',
  } : null;
  useVexPage({
    page: 'scout-land', data: vexData ?? { note: 'No plot chosen yet. The user can tap the map, paste coordinates or a Google Maps link, or use their location.' },
    targets: report ? ['map', 'verdict', 'score', 'check-flood', 'check-slope', 'check-access', 'check-heat', 'drone'] : ['map'],
    chips: report ? ['vex.chips.plot', 'vex.chips.car', 'vex.chips.why'] : ['vex.chips.land'],
  });

  useEffect(() => {
    const el = droneBox.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      const on = e.intersectionRatio > 0.35;
      setDroneInView(on);
      if (on && sheetRef.current) sheetRef.current.scrollTop = 0; // the thin bar shows the verdict
    }, { threshold: [0, 0.35, 0.6] });
    io.observe(el);
    return () => io.disconnect();
  }, [report, cell, plotXZ]);

  // keep VEX above the bottom sheet on phones
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const set = () => {
      const fixed = getComputedStyle(el).position === 'fixed';
      document.documentElement.style.setProperty('--vex-lift', fixed ? `${Math.round(el.getBoundingClientRect().height)}px` : '0px');
      // with the full report open on a phone, VEX steps aside so it never covers the report
      document.documentElement.classList.toggle('vex-tuck', fixed && sheet === 'open');
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    window.addEventListener('resize', set);
    return () => { ro.disconnect(); window.removeEventListener('resize', set); document.documentElement.style.setProperty('--vex-lift', '0px'); document.documentElement.classList.remove('vex-tuck'); };
  }, [report, sheet]);

  const layerInput = useMemo(() => (drone3d && cell && drone3d.id === cell.id ? { heights: drone3d.heights, slope: drone3d.slope, n: drone3d.px, res: drone3d.resM, layers: drone3d.layers } : null), [drone3d, cell]);
  const layerUrl = useLayerUrl(layer, layerInput);
  const probeInfo = useMemo(() => {
    if (!probe || !cell || !layerInput) return null;
    const p = locate(cell, probe[0], probe[1]);
    const res = p.size / layerInput.n;
    if (Math.abs(p.x) > p.size / 2 || Math.abs(p.z) > p.size / 2) return null;
    return probeAt(layerInput, (p.x + p.size / 2) / res - 0.5, (p.z + p.size / 2) / res - 0.5);
  }, [probe, cell, layerInput]);
  const outside = plot && grid && !cell;
  const dial = report ? rampRgb(report.score.percentile / 100) : null;
  const where = report?.where;
  const townName = (tw: [string, string | null, ...unknown[]]) => (lang === 'ar' ? tw[1] ?? tw[0] : tw[0]);
  const govName = where?.gov ? (lang === 'ar' ? where.gov.ar : where.gov.en) : null;
  const title = where?.at ? [townName(where.at), govName].filter(Boolean).join(lang === 'ar' ? '، ' : ', ') : govName ?? t('land.unnamed');
  const nearLine = where?.from ? t('land.near', { km: fmt(where.from.km, where.from.km < 10 ? 1 : 0), town: townName(where.from.town) }) : null;
  const scanNow = scan && scan.plot === plotKey ? scan.r : null;

  return (
    <div className="page scout land-tab">
      {tabs}
      <header className="lc-head">
        <p className="kicker">{t('lc.kicker')}</p>
        <h1>{t('lc.title')}</h1>
        <p className="lead">{t('lc.lead')}</p>
        <p className="note small">{t('lc.honest')}</p>
      </header>

      <div className="lc-grid">
        <section className="panel lc-map" data-vex="map" aria-label={t('lc.mapLabel')}>
          <form className="land-find no-print" onSubmit={(e) => { e.preventDefault(); void submitText(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('land.find.placeholder')} aria-label={t('land.find.placeholder')} dir="ltr" inputMode="text" />
            <button type="submit" className="btn small primary">{t('land.find.go')}</button>
            <button type="button" className="btn ghost small" onClick={myLocation}>{t('land.find.here')}</button>
          </form>
          {findMsg && <p className="small warn-text" role="status">{findMsg}</p>}
          <MapContainer center={plot ?? [23.3, 57.6]} zoom={plot ? 15 : 7} minZoom={5} maxZoom={18} scrollWheelZoom className="land-leaflet">
            <NasaMapLayers s={nasa} onSwipe={onSwipe} />
            <TileLayer url={ESRI} attribution="Imagery © Esri, Maxar, Earthstar Geographics" maxZoom={18} />
            {grid && nasa.mode === 'off' && <OmanGrid cells={grid.cells} cellDeg={grid.method.cell_deg} valueOf={builtOf} label={t('grid.builtLabel')} places={places} />}
            {grid && <ZoomToCell cell={radarCell} cellDeg={grid.method.cell_deg} />}
            <MapClick inspect={inspect} onPick={pick} onProbe={(la, lo) => setProbe([la, lo])} />
            {probe && <CircleMarker center={probe} radius={7} interactive={false} pathOptions={{ color: '#0b0f17', weight: 2, fillColor: '#fff', fillOpacity: 1 }} />}
            <FlyTo to={plot} />
            <Resize />
            {nasa.mode === 'off' && layerUrl && cell && <ImageOverlay url={layerUrl} bounds={cellBounds(cell)} opacity={1} zIndex={1} />}
            {nasa.mode === 'off' && showAi && overlay && cell && <ImageOverlay url={overlay} bounds={cellBounds(cell)} opacity={0.75} zIndex={2} />}
            {plot && <CircleMarker center={plot} radius={7} interactive={false} pathOptions={{ color: '#fff', weight: 2, fillColor: '#ff8a3d', fillOpacity: 1 }} />}
            {showRain && rainUrl && cell && <ImageOverlay url={rainUrl} bounds={cellBounds(cell)} opacity={0.85} zIndex={3} />}
            {flood?.url && cell && <ImageOverlay url={flood.url} bounds={cellBounds(cell)} opacity={1} zIndex={4} />}
            {showRain && rainPath && rainPath.pts.length > 1 && <Polyline positions={rainPath.pts} pathOptions={{ color: '#38bdf8', weight: 4, dashArray: '8 6' }} interactive={false} />}
            {plot && <Rectangle interactive={false} bounds={[[plot[0] - half / M, plot[1] - half / (M * Math.cos((plot[0] * Math.PI) / 180))], [plot[0] + half / M, plot[1] + half / (M * Math.cos((plot[0] * Math.PI) / 180))]]} pathOptions={{ color: '#ff8a3d', weight: 2, fill: false, dashArray: '4 3' }} />}
          </MapContainer>
          <div className="land-map-foot small muted">
            <label><input type="checkbox" checked={showAi} onChange={(e) => setShowAi(e.target.checked)} /> {t('land.map.aiLayer')}</label>
            <span className="land-legend"><i style={{ background: 'rgb(178,44,52)' }} />{t('land.map.low')}<i style={{ background: 'rgb(230,172,60)' }} /><i style={{ background: 'rgb(52,176,92)' }} />{t('land.map.high')}</span>
          </div>
          <div className="land-map-foot small no-print">
            <label><input type="checkbox" checked={showRain} disabled={!report} onChange={(e) => {
              setShowRain(e.target.checked);
              if (e.target.checked && rainPath) emitVex({ type: 'say', text: t('rain.say', { km: rainPath.km < 0.1 ? t('lc.lt100') : `${rainPath.km.toFixed(1)} ${t('land.unit.km')}` }) });
            }} /> 🌧 {t('rain.toggle')}</label>
            <label className="plot-area">{t('lc.area')} <input type="number" min={100} max={20000} step={50} value={plotArea} onChange={(e) => setPlotArea(Number(e.target.value) || 600)} /> {t('lc.m2')}</label>
          </div>
          {showRain && <p className="small note">{t('rain.note')}</p>}
          {floodIn && <FloodSim key={plotKey} heights={floodIn.heights} n={floodIn.n} res={floodIn.res} water={floodIn.water} plotPx={floodIn.plotPx} onChange={setFlood} autoPlay={params.get('flood') === '1'} />}
          <NasaBar s={nasa} set={setNasa} at={plot} />
          {layerInput && <LayerBar value={layer} onChange={setLayer} hasCover={!!drone3d?.layers} />}
          {layerInput && (
            <div className="probe-row">
              <InspectToggle on={inspect} onChange={(v) => { setInspect(v); if (!v) setProbe(null); }} />
              <span className="small muted">{t('ip.hint')}</span>
            </div>
          )}
          {probe && !probeInfo && layerInput && <p className="small warn-text">{t('ip.outside')}</p>}
          {probe && probeInfo && <ProbeCard p={probeInfo} lat={probe[0]} lon={probe[1]} onClose={() => setProbe(null)} />}
          <p className="small muted grid-legend"><span className="grid-ramp" aria-hidden="true" /> {t('grid.builtLegend')}</p>
          <p className="small muted">{t('lc.mapHint')}</p>
        </section>

        <aside ref={sheetRef} className={`panel lc-report sheet-${sheet} ${droneInView && sheet !== 'open' ? 'sheet-mini' : ''}`} aria-live="polite" aria-label={t('lc.reportLabel')}>
          <button type="button" className="lc-handle" onClick={() => setSheet((s) => (s === 'open' ? 'peek' : 'open'))} aria-expanded={sheet === 'open'} aria-label={t(sheet === 'open' ? 'lc.sheetLess' : 'lc.sheetMore')}>
            <span aria-hidden="true" />
          </button>
          {!plot && <LandStart deps={deps} onPick={pick} />}
          {outside && <p className="warn-text">{t('land.outside')}</p>}
          {plot && cell && (loading || !report) && <p className="muted">{t('common.loading')}</p>}
          {report && plot && (
            <>
              <p className={`lc-verdict ${report.verdict.level}`} data-vex="verdict" onClick={() => setSheet('open')}>
                <span className="ic" aria-hidden>{LEVEL_ICON[report.verdict.level]}</span>{t(`lc.verdict.${report.verdict.key}`)}
              </p>
              {(() => { const hl = plotHealth(report.checks); return (
                <div className={`plot-health ${hl.score >= 80 ? 'ok' : hl.score >= 50 ? 'warn' : 'bad'}`} data-vex="health" title={t('ph.how')}>
                  <span className="ph-label">{t('ph.title')}</span>
                  <span className="ph-bar" aria-hidden="true"><i style={{ width: `${hl.score}%` }} /></span>
                  <b>{num(hl.score)}/100</b>
                  <small className="muted">{hl.parts.filter((p) => p.minus).map((p) => `${t(`land.checks.${p.key}`)} −${num(p.minus)}`).join(' · ') || t('ph.allOk')}</small>
                </div>
              ); })()}
              <div className="land-place">
                <h2>{title}</h2>
                {nearLine && <p className="small">{nearLine}</p>}
                <p className="small lc-coords"><span dir="ltr">{plot[0].toFixed(5)}, {plot[1].toFixed(5)}</span>
                  <button type="button" className="btn ghost tiny" onClick={() => void copy('coords')}>{copied === 'coords' ? t('lc.copied') : t('lc.copy')}</button></p>
              </div>

              <div className="land-score" data-vex="score">
                <div className="land-dial" style={{ ['--p' as string]: report.score.percentile, ['--c' as string]: `rgb(${dial!.join(',')})` }}>
                  <span className="dial-top">{t('lc.top')}</span><b>{num(report.top)}%</b>
                </div>
                <div>
                  <p className="land-score-title">{t('land.ai.title')}</p>
                  <p className="small muted">{t('lc.scoreMeaning', { top: num(report.top) })}</p>
                </div>
              </div>

              <div className="land-why">
                <div>
                  <h3 className="small">{t('land.ai.up')}</h3>
                  <ul>{report.up.map((c) => <li key={c.feature.name}><span className="bar up" style={{ width: `${Math.min(100, c.points * 45)}%` }} />{featLabel(c.feature.name)}: <b>{valText(c.value, c.feature.unit)}</b></li>)}</ul>
                  {!report.up.length && <p className="small muted">{t('land.ai.none')}</p>}
                </div>
                <div>
                  <h3 className="small">{t('land.ai.down')}</h3>
                  <ul>{report.down.map((c) => <li key={c.feature.name}><span className="bar down" style={{ width: `${Math.min(100, -c.points * 45)}%` }} />{featLabel(c.feature.name)}: <b>{valText(c.value, c.feature.unit)}</b></li>)}</ul>
                  {!report.down.length && <p className="small muted">{t('land.ai.none')}</p>}
                </div>
              </div>

              <h3 className="land-sub">{t('land.checks.title')}</h3>
              <ul className="land-checks">
                {report.checks.map((c) => (
                  <li key={c.key} className={c.level} data-vex={`check-${c.key}`}>
                    <span className="ic" aria-hidden>{LEVEL_ICON[c.level]}</span>
                    <span><b>{t(`land.checks.${c.key}`)}</b> {checkText(c)}</span>
                  </li>
                ))}
                {scanNow && (
                  <li className={scanNow.safe >= 0.6 ? 'ok' : scanNow.safe >= 0.3 ? 'warn' : 'bad'}>
                    <span className="ic" aria-hidden>{LEVEL_ICON[scanNow.safe >= 0.6 ? 'ok' : scanNow.safe >= 0.3 ? 'warn' : 'bad']}</span>
                    <span><b>{t('lc.scanLabel')}</b> {t('lc.scanText', { pct: num(Math.round(scanNow.safe * 100)), r: num(Math.round(scanNow.radiusM)), deg: SAFE_DEG, mean: num(scanNow.meanSlope, 1) })}</span>
                  </li>
                )}
              </ul>
              <p className="small muted">{t('land.checks.note')}</p>
              <h3 className="land-sub">{t('sun.title')}</h3>
              <SunCard lat={plot[0]} lon={plot[1]} />

              <div className="land-actions no-print">
                <button type="button" className="btn primary" onClick={() => emitVex({ type: 'open', question: t('vex.chips.land') })}>{t('lc.askVex')}</button>
                <button type="button" className="btn ghost" onClick={() => presentReport()}>{t('lc.present')}</button>
                <button type="button" className="btn ghost" onClick={startTour} disabled={!drone3d}>{t('dc.tour')}</button>
                <button type="button" className="btn ghost" disabled={inCompare.some((x) => x.lat === plot[0] && x.lon === plot[1]) || inCompare.length >= 3}
                  onClick={() => { saveCompare([...inCompare, { lat: plot[0], lon: plot[1] }]); window.setTimeout(() => document.querySelector('.land-compare')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100); }}>
                  ➕ {inCompare.some((x) => x.lat === plot[0] && x.lon === plot[1]) ? t('cmp.added') : t('cmp.add')}
                </button>
                <ShareButton spec={(): ShareSpec | null => (floodIn && report && plot ? {
                  title, subtitle: `${t('ph.title')} ${num(plotHealth(report.checks).score)}/100 · ${t('lc.top')} ${num(report.top)}% · ${plot[0].toFixed(4)}, ${plot[1].toFixed(4)}`,
                  verdict: t(`lc.verdict.${report.verdict.key}`),
                  stats: report.checks.slice(0, 4).map((c) => ({ label: t(`land.checks.${c.key}`), value: `${{ ok: '✓', warn: '!', bad: '✕' }[c.level]} ${t(`sh.${c.level}`)}` })),
                  note: t('sh.noteLand'),
                  terrain: { heights: floodIn.heights, slope: new Float32Array(floodIn.n * floodIn.n), n: floodIn.n, res: floodIn.res },
                  overlay: flood ? { data: flood.data, n: flood.n, rgb: [30, 110, 235] } : null,
                  markers: [{ c: floodIn.plotPx[0], r: floodIn.plotPx[1], color: '#ff8a3d' }],
                  url: window.location.href, fileName: 'vex-land.png',
                } : null)} />
                <button type="button" className="btn ghost" onClick={() => window.print()}>{t('land.print')}</button>
                <button type="button" className="btn ghost" onClick={() => void copy('link')}>{copied === 'link' ? t('lc.copied') : t('land.share')}</button>
              </div>
              <p className="small muted lc-honest">{t('lc.honest')}</p>
            </>
          )}
        </aside>
      </div>

      <PlotCompare deps={deps} onPick={pick} />

      {report && cell && plotXZ && (
        <section className="panel land-drone" ref={droneBox} data-vex="drone">
          <div className="land-drone-bar">
            <h2>{t('land.drone.title')}</h2>
            <div className="land-drone-tools no-print">
              <label className="small"><input type="checkbox" checked={showHouse} onChange={(e) => setShowHouse(e.target.checked)} /> {t('land.drone.house')}</label>
              <label className="small">{t('land.drone.turn')} <input type="range" min={0} max={90} value={houseDeg} onChange={(e) => setHouseDeg(Number(e.target.value))} /></label>
              <label className="small">{t('land.drone.sun')} <input type="range" min={5} max={19} step={0.5} value={hour} onChange={(e) => setHour(Number(e.target.value))} /> <span dir="ltr">{String(Math.floor(hour)).padStart(2, '0')}:{hour % 1 ? '30' : '00'}</span></label>
            </div>
          </div>
          {tourMsg && <p className="land-tour-msg" role="status">{tourMsg}</p>}
          <div className="land-drone-view">
            <DroneHud tel={tel} />
            {places && grid && drone3d && (
              <OmanRadar
                places={places}
                cells={grid.cells}
                cellDeg={grid.method.cell_deg}
                colorOf={(c) => gridColor(builtOf(c).v)}
                sel={cell}
                drone={tel ? { lat: tel.lat, lon: tel.lon, heading: tel.heading } : null}
                hereLabel={tel ? describePlace(places, tel.lat, tel.lon, t, loc, true) : describePlace(places, cell.lat, cell.lon, t, loc, false)}
                onPick={(c) => { setRadarCell(c); document.querySelector('.lc-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}
              />
            )}
            {drone3d && drone3d.id === cell.id && data ? (
              <SafeBox key={cell.id} fallback={<p className="center-msg">{t('scout.viewFail')}</p>}>
                <DroneView
                  key={cell.id}
                  ref={drone}
                  cell={cell}
                  heights={drone3d.heights}
                  slope={drone3d.slope}
                  px={drone3d.px}
                  resM={drone3d.resM}
                  lens={layer}
                  body="mars"
                  wind={null}
                  draw={drawHd}
                  layers={drone3d.layers}
                  buildings={drone3d.buildings}
                  mask={droneFlood}
                  start={{ x: plotXZ.x, z: plotXZ.z + 400 }}
                  house={house}
                  hour={hour}
                  celebrate={report.verdict.key === 'great' ? plotKey : null}
                  onTelemetry={(x) => { setTel(x); if (!x.auto && touring) setTouring(false); }}
                  onEvent={onEvent}
                />
              </SafeBox>
            ) : <p className="center-msg">{t('common.loading')}</p>}
          </div>
          <DroneControls drone={drone} tel={tel} onTour={startTour} touring={touring} extra={
            <button type="button" className="btn ghost" onClick={() => { const r = drone.current?.scan(); if (r) { setScan({ plot: plotKey, r }); emitVex({ type: 'say', text: t('lc.scanText', { pct: num(Math.round(r.safe * 100)), r: num(Math.round(r.radiusM)), deg: SAFE_DEG, mean: num(r.meanSlope, 1) }) }); } }}>{t('scout.scan')}</button>
          } />
          <LayerBar value={layer} onChange={setLayer} hasCover={!!drone3d?.layers} />
          <p className="small muted">{t('lc.droneNote')}</p>
        </section>
      )}

      <details className="panel land-model small">
        <summary>{t('land.model.title')}</summary>
        <p>{t('lc.modelBody', { n: model ? fmt(model.validation.built_pixels, 0) : '-', pct: model ? fmt(model.validation.auc_gam_mean * 100, 0) : '-', auc: model ? fmt(model.validation.auc_gam_mean, 2) : '-', ref: model ? fmt(model.validation.auc_boosting_mean, 2) : '-' })}</p>
        <p>{t('land.model.limits')}</p>
        <p className="muted">{t('land.model.sources')}</p>
      </details>
    </div>
  );
}
