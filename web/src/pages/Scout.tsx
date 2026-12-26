import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Rectangle, TileLayer, Tooltip, CircleMarker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n';
import { findSite, useDataset } from '../lib/data';
import {
  decide, GRID_URL, HAZARD_DEG, loadBuildings, loadCellLayers, loadHdHeightmap, loadHeightmap, preScreen, preScreenCounts, ranksFor, SAFE_DEG, scoreOf, slopeClass, slopeField, toKml,
  useCellLayers, useScoutGrid, WORLDCOVER, loadBuildingsIndex, type BuildingsIndex, type Body, type Decision, type ScoutCell, type Verdict,
} from '../lib/scout';
import { AI_HIGH, AI_LOW, goCells } from '../lib/scoutAi';
import { asPct, CRITERION_RULE, rv } from '../lib/rules';
import RuleTag from '../components/common/RuleTag';
import OpinionsCard from '../components/scout/OpinionsCard';
import WhatIfCard from '../components/scout/WhatIfCard';
import DelayPanel from '../components/scout/DelayPanel';
import ReadinessStrip, { MONTH_COL } from '../components/scout/ReadinessStrip';
import { readiness, useCellClimate } from '../lib/readiness';
import { compareOpinions, differs } from '../lib/opinions';
import { MAX_PHOTOS, pathKm, saveFlight, type FlightRecord, type Photo } from '../lib/missionLog';
import DroneView, { GRAVITY, JUMP_V, COVER_RGB, type AutoMode, type DroneEvent, type DroneHandle, type Lens, type ScanResult, type Telemetry } from '../components/scout/DroneView';
import AiExplain from '../components/scout/AiExplain';
import OmanRadar from '../components/scout/OmanRadar';
import Icon from '../components/scout/Icon';
import { describePlace, usePlaces } from '../lib/places';
import SafeBox from '../components/common/SafeBox';
import { photoLocal } from '../lib/photos';
import ContinueExploring from '../components/common/ContinueExploring';
import LandCheck from '../components/land/LandCheck';
import TowerSite from '../components/tower/TowerSite';
import { sunAt } from '../lib/skyHour';
import { emitVex, onCommands, takeCommands, useVexPage } from '../lib/vexBus';
import type { DroneDo } from '../lib/vexActions';
import { isDefaultStart, loadStart, nearestCell, saveStart, type Start } from '../lib/scoutStart';
import { locate } from '../lib/land';
import RoverPlanner from '../components/scout/RoverPlanner';

type Tab = 'explore' | 'land' | 'tower';
const TABS: Tab[] = ['explore', 'land', 'tower'];

/** VEX Scout: three views of the same data. Explore Moon/Mars analogs, check a plot of land, or site a telecom tower. */
export default function Scout() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = TABS.includes(raw as Tab) ? (raw as Tab) : 'explore';
  const go = (x: Tab) => {
    if (x === tab) return;
    setParams(x === 'explore' ? {} : { tab: x });
    window.scrollTo({ top: 0 });
  };
  const tabs = (
    <div className="scout-tabs no-print" role="tablist" aria-label={t('scout.tabs.label')}>
      {TABS.map((x) => (
        <button key={x} type="button" role="tab" id={`tab-${x}`} aria-selected={tab === x} className={tab === x ? 'active' : ''} onClick={() => go(x)}>
          <span className="tab-ic" aria-hidden="true">{x === 'explore' ? '🪐' : x === 'land' ? '🏠' : '📡'}</span>
          {t(`scout.tabs.${x}`)}
        </button>
      ))}
    </div>
  );
  if (tab === 'land') return <LandCheck tabs={tabs} />;
  if (tab === 'tower') return <TowerSite tabs={tabs} />;
  return <ScoutExplore tabs={tabs} />;
}

/** Colour for a 0..1 screening score: dark blue (low) -> teal -> amber -> red (high). */
function heat(v: number | null): string {
  if (v == null) return '#3a4258';
  const stops: [number, number[]][] = [[0, [40, 52, 110]], [0.45, [40, 150, 160]], [0.75, [235, 180, 60]], [1, [225, 70, 50]]];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const t = (v - a) / (b - a);
      return `rgb(${ca.map((c, k) => Math.round(c + (cb[k] - c) * t)).join(',')})`;
    }
  }
  return 'rgb(225,70,50)';
}

/** AI colour: purple ramp, low -> high. */
/** Pre-screen verdict colours: green GO, amber CONDITIONAL, dim grey NO-GO. */
const VERDICT_COL: Record<Verdict, string> = { go: '#3fb950', conditional: '#e3a32b', nogo: '#4b5563' };

function aiHeat(p: number | null): string {
  if (p == null) return '#3a4258';
  const v = Math.max(0, Math.min(1, p / 100));
  const a = [38, 33, 92], b = [127, 119, 221], c = [238, 237, 254];
  const m = v < 0.5 ? a.map((x, i) => x + (b[i] - x) * (v / 0.5)) : b.map((x, i) => x + (c[i] - x) * ((v - 0.5) / 0.5));
  return `rgb(${m.map(Math.round).join(',')})`;
}

const mmss = (s: number) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
/** Esri World Imagery tile (z10, ~35 km) containing a point: a satellite thumbnail for a cell card. */
const thumb = (lat: number, lon: number, z = 10) => {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
};

const compass = (h: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(h / 45) % 8];

function ScoutExplore({ tabs }: { tabs: React.ReactNode }) {
  const { t, loc, num, lang } = useI18n();
  const data = useDataset();
  const { grid, failed } = useScoutGrid();
  const places = usePlaces();
  const [body, setBody] = useState<Body>('moon');
  const [colorBy, setColorBy] = useState<'rules' | 'ai' | 'verdict'>('rules');
  const [marsTarget, setMarsTarget] = useState<string | null>(null); // null = each cell's best Mars target
  const [sel, setSel] = useState<ScoutCell | null>(null);
  const [hm, setHm] = useState<{ id: string; heights: Float32Array; slope: Float32Array; px: number; resM: number; draw: { heights: Float32Array; px: number; resM: number } | null; layers: { cover: Uint8Array; water: Uint8Array } | null; buildings: Float32Array | null } | null>(null);
  const [sunHour, setSunHour] = useState(8);
  const [cine, setCine] = useState(false);
  const [sens, setSens] = useState<number>(() => { try { return Number(localStorage.getItem('vex-sens')) || 1; } catch { return 1; } });
  const cellLayers = useCellLayers();
  const [bIdx, setBIdx] = useState<BuildingsIndex | null>(null);
  useEffect(() => { void loadBuildingsIndex().then(setBIdx); }, []);
  const [hmErr, setHmErr] = useState(false);
  const [lens, setLens] = useState<Lens>('satellite');
  const [satFail, setSatFail] = useState(false);
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [scan, setScan] = useState<{ result: ScanResult; decision: Decision } | null>(null);
  const [marks, setMarks] = useState(0);
  const [auto, setAuto] = useState<AutoMode>(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [alert, setAlert] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [mission, setMission] = useState<{ start: number; done?: number } | null>(null);
  const drone = useRef<DroneHandle>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const flight = useRef<FlightRecord | null>(null);

  const tgt = body === 'mars' ? marsTarget : null;
  const ranks = useMemo(() => (grid ? ranksFor(grid.cells, body, tgt) : new Map<string, number>()), [grid, body, tgt]);
  const ranked = useMemo(() => (grid ? grid.cells.filter((c) => ranks.has(c.id)) : []), [grid, ranks]);
  const aiOn = colorBy === 'ai' && !!grid?.ai;
  const verdictOn = colorBy === 'verdict';
  /** Country-wide pre-screen for the current body: every cell, same rules as the drone scan. */
  const verdicts = useMemo(() => {
    const out = new Map<string, Verdict>();
    if (!grid) return out;
    for (const c of grid.cells) {
      const d = preScreen(c, ranks.get(c.id), ranked.length, cellLayers?.cells[c.id]?.water_seasonal_pct ?? null);
      if (d) out.set(c.id, d.verdict);
    }
    return out;
  }, [grid, ranks, ranked.length, cellLayers]);
  const counts = useMemo(() => preScreenCounts(verdicts.values()), [verdicts]);
  // cells where the terrain rank and the AI rank disagree (lib/opinions.ts, rule R-DIFF)
  const [differOnly, setDifferOnly] = useState(false);
  // readiness calendar (lib/readiness.ts): a month colours the map; null = the normal colouring
  const climate = useCellClimate();
  const [calMonth, setCalMonth] = useState<number | null>(null);
  const monthLevel = useMemo(() => {
    const out = new Map<string, keyof typeof MONTH_COL>();
    if (calMonth == null || !grid || !climate) return out;
    for (const c of grid.cells) { const m = readiness(c, climate.cells[c.id]); if (m) out.set(c.id, m[calMonth].level); }
    return out;
  }, [calMonth, grid, climate]);
  const differSet = useMemo(() => {
    const out = new Set<string>();
    if (!grid?.ai) return out;
    const aiTotal = grid.cells.filter((c) => c.ai?.[body]).length;
    for (const c of grid.cells) if (differs(compareOpinions(c, body, grid.ai.features, ranks.get(c.id), ranked.length, aiTotal).state)) out.add(c.id);
    return out;
  }, [grid, body, ranks, ranked.length]);
  /** Mars caveat: Scout is terrain only, so the mineral-rich Samail ophiolite ranks low here but high in the full analysis. */
  const marsNote = useMemo(() => {
    const cellId = grid?.sites.find((x) => x.id === 'samail_ophiolite')?.cell;
    const rank = cellId ? ranks.get(cellId) : undefined;
    const best = data.scores
      .filter((x) => x.earth === 'samail_ophiolite' && x.overall != null && data.targets.find((tg) => tg.id === x.target)?.body === 'mars')
      .sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0))[0];
    const target = best ? data.targets.find((tg) => tg.id === best.target) : undefined;
    return rank && best && target ? { rank, pct: Math.round((best.overall ?? 0) * 100), target: loc(target.name) } : null;
  }, [grid, ranks, data, loc]);
  const top = useMemo(() => {
    if (verdictOn) return [...ranked].filter((c) => verdicts.get(c.id) === 'go').sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!).slice(0, 8);
    if (aiOn) return [...ranked].filter((c) => c.ai?.[body]).sort((a, b) => b.ai![body]!.p - a.ai![body]!.p).slice(0, 8);
    return [...ranked].sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!).slice(0, 8);
  }, [ranked, ranks, aiOn, verdictOn, verdicts, body]);
  const score = (c: ScoutCell) => scoreOf(c, body, tgt);
  const moonRanks = useMemo(() => (grid ? ranksFor(grid.cells, 'moon') : new Map<string, number>()), [grid]);
  const jsCell = grid?.sites.find((x) => x.id === 'jebel_shams')?.cell ?? null;
  const month = new Date().getMonth();
  const wind = sel?.env ? sel.env.wind_monthly[month] ?? sel.env.wind_ms : null;
  // what VEX may talk about on this page: the selected cell, its rank and the last scan
  useVexPage(grid ? {
    page: 'scout-explore',
    data: {
      body,
      cells_total: ranked.length,
      pre_screen: { go: counts.go, conditional: counts.conditional, nogo: counts.nogo, for: body },
      selected_cell: sel ? {
        lat: sel.lat, lon: sel.lon, place: places ? describePlace(places, sel.lat, sel.lon, t, loc, false) : null,
        score_pct: Math.round((scoreOf(sel, body, tgt) ?? 0) * 100), rank: ranks.get(sel.id) ?? null,
        elevation_m: [sel.elev_min, sel.elev_max], km_from_muscat: sel.km_muscat, ai_probability_pct: sel.ai?.[body]?.p ?? null,
        best_mars_target: sel.mars_best ?? null,
      } : null,
      last_scan: scan ? { verdict: scan.decision.verdict, gentle_ground_pct: Math.round(scan.result.safe * 100), mean_slope_deg: +scan.result.meanSlope.toFixed(1), criteria: scan.decision.criteria.map((c) => ({ key: c.key, level: c.level, value: c.value })) } : null,
      rules: 'GO / CONDITIONAL / NO-GO: science = top 15 % pass, top 50 % caution; safety = at least 40 % safe ground pass, 15 % caution; any failure is NO-GO. Terrain only: minerals are not in Scout.',
    },
    targets: ['scout-map', 'drone', 'decision'],
    chips: ['vex.chips.cell', 'vex.chips.scan', body === 'mars' ? 'vex.chips.mars' : 'vex.chips.moon'],
  } : null);

  /** Write the current flight to the mission log (this browser only). */
  const persist = useCallback(() => {
    const f = flight.current;
    const d = drone.current;
    if (!f) return;
    if (d) {
      const st = d.stats();
      const path = d.path();
      Object.assign(f, {
        path, markers: d.markers(), droneSeconds: Math.round(st.droneSeconds), distanceKm: Math.round(Math.max(st.distanceKm, pathKm(path)) * 10) / 10,
        batteryUsed: Math.round(st.batteryUsed), maxAglM: Math.round(st.maxAglM), landings: st.landings,
      });
    }
    setSaved(saveFlight(f));
  }, []);

  const ensureFlight = useCallback((c: ScoutCell): FlightRecord => {
    if (!flight.current) {
      flight.current = {
        id: `f${Date.now().toString(36)}`, cellId: c.id, body, lat: c.lat, lon: c.lon, started: Date.now(), updated: Date.now(),
        droneSeconds: 0, distanceKm: 0, batteryUsed: 0, maxAglM: 0, windMs: wind, mode: 'manual', path: [], markers: [], photos: [],
        scan: null, aiP: c.ai?.[body]?.p ?? null, landings: 0,
      };
    }
    return flight.current;
  }, [body, wind]);

  // a shared link (#/scout?cell=...) opens that square; otherwise the start point (Muscat by default, or the one
  // the visitor or VEX set: lib/scoutStart.ts), and the drone takes off from that very spot
  const [params, setParams] = useSearchParams();
  const [start, setStart] = useState<Start>(loadStart);
  const [startRev, setStartRev] = useState(0);
  useEffect(() => {
    if (!grid || sel) return;
    const asked = grid.cells.find((c) => c.id === params.get('cell'));
    setSel(asked ?? nearestCell(grid.cells.filter((c) => c.heightmap), start.lat, start.lon).cell ?? grid.cells[0] ?? null);
  }, [grid, sel, params, start]);
  /** The take-off spot in the open square's metres, when the start point lies in it. */
  const startXZ = useMemo(() => {
    if (!sel?.heightmap) return null;
    const p = locate(sel, start.lat, start.lon), h = p.size / 2;
    return Math.abs(p.x) < h * 0.97 && Math.abs(p.z) < h * 0.97 ? { x: p.x, z: p.z } : null;
  }, [sel, start]);
  useEffect(() => {
    if (sel && params.get('cell') !== sel.id) setParams({ cell: sel.id }, { replace: true });
  }, [sel, params, setParams]);

  useEffect(() => {
    if (!sel?.heightmap) return;
    let alive = true;
    setHm(null);
    setHmErr(false);
    setScan(null);
    setMarks(0);
    setAuto(false);
    setPhotos([]);
    setAlert(null);
    setSaved(false);
    const resM = sel.heightmap.res_m;
    const extra = cellLayers?.cells[sel.id];
    Promise.all([
      loadHeightmap(sel),
      extra?.hd ? loadHdHeightmap(sel, extra.hd.px).catch(() => null) : Promise.resolve(null),
      extra?.landcover_pct ? loadCellLayers(sel).catch(() => null) : Promise.resolve(null),
      loadBuildings(sel).catch(() => null),
    ])
      .then(([{ heights, px }, hd, lay, bld]) => alive && setHm({
        id: sel.id, heights, px, resM, slope: slopeField(heights, px, resM),
        draw: hd && extra?.hd ? { heights: hd, px: extra.hd.px, resM: extra.hd.res_m } : null,
        layers: lay,
        buildings: bld,
      }))
      .catch(() => alive && setHmErr(true));
    return () => {
      alive = false;
      persist();
      flight.current = null;
    };
  }, [sel, persist, cellLayers]);

  // save the open flight every 15 s while flying, so nothing is lost if the tab is closed
  useEffect(() => {
    const id = window.setInterval(() => { if (flight.current) persist(); }, 15000);
    return () => window.clearInterval(id);
  }, [persist]);
  // V toggles the cinematic view (no HUD), Esc leaves it
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'v' || e.key === 'V') setCine((c) => !c);
      if (e.key === 'Escape') setCine(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const applySun = (h: number) => {
    setSunHour(h);
    // a simple sun path for Oman: rises in the east, south at noon, sets in the west
    const sun = sunAt(h);
    drone.current?.setSun(Math.max(3, sun.el), sun.az);
  };

  useEffect(() => {
    const bye = () => persist();
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, [persist]);

  // a jump of more than a metre under the Moon's gravity completes a mission
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !tel?.walk || tel.walk.g > 2 || tel.walk.jump < 1) return;
    jumped.current = true;
    emitVex({ type: 'progress', ev: { type: 'moonjump' } });
  }, [tel]);
  // VEX carries out what the visitor asked (lib/vexActions.ts): go to a place, switch the view, fly the drone
  const droneQueue = useRef<DroneDo[]>([]);
  const telRef = useRef<Telemetry | null>(null);
  telRef.current = tel;
  const runDrone = useRef<(d: DroneDo) => void>(() => undefined);
  const [droneTick, setDroneTick] = useState(0);
  useEffect(() => {
    if (!grid) return;
    const run = () => {
      for (const a of takeCommands((x) => x.type === 'scout' || x.type === 'drone' || x.type === 'start')) {
        if (a.type === 'start') {
          // move the start point: to a place, to where the drone is now ("here"), or back to Muscat
          const here = a.here ? telRef.current : null;
          const next: Start | null = a.reset ? null : here ? { lat: here.lat, lon: here.lon } : a.lat != null && a.lon != null ? { lat: a.lat, lon: a.lon, name: a.name ?? a.place } : null;
          if (!a.reset && !next) continue;
          saveStart(next);
          const s1 = loadStart();
          setStart(s1);
          const c = nearestCell(grid.cells.filter((x) => x.heightmap), s1.lat, s1.lon).cell;
          if (c) setSel(c);
          setStartRev((n) => n + 1);
          emitVex({ type: 'did', text: a.reset ? t('vxa.startReset') : t('vxa.startSet', { place: s1.name ?? `${s1.lat.toFixed(4)}°, ${s1.lon.toFixed(4)}°` }) });
          continue;
        }
        if (a.type === 'drone') { if (a.do) droneQueue.current.push(a.do); continue; }
        const done: string[] = [];
        if (a.lat != null && a.lon != null) {
          let c: ScoutCell | null = null, bd = Infinity;
          for (const x of grid.cells) { const d = Math.max(Math.abs(x.lat - a.lat), Math.abs(x.lon - a.lon)); if (d < bd) { bd = d; c = x; } }
          if (c) {
            setSel(c);
            window.setTimeout(() => viewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
            done.push(t(bd > 0.13 ? 'vxa.wentNear' : 'vxa.went', { place: a.name ?? a.place ?? `${a.lat.toFixed(3)}, ${a.lon.toFixed(3)}` }));
          }
        }
        if (a.body) { setBody(a.body); done.push(t('vxa.body', { b: t(`pg.${a.body}`) })); }
        if (a.lens) { setLens(a.lens); done.push(t('vxa.lens', { l: t(`scout.lens_${a.lens}`) })); }
        if (a.color) { setColorBy(a.color); done.push(t(`vxa.color_${a.color}`)); }
        if (!done.length) done.push(t('vxa.scout'));
        emitVex({ type: 'did', text: done.join(t('vxa.and')) });
      }
      setDroneTick((n) => n + 1);
    };
    run();
    return onCommands(run);
  }, [grid, t]);
  // drone orders wait until the square's terrain is loaded, then run one after another
  useEffect(() => {
    if (!hm || !sel || hm.id !== sel.id || !droneQueue.current.length) return;
    let alive = true;
    let id = 0;
    const step = () => {
      if (!alive || !drone.current) return;
      const d = droneQueue.current.shift();
      if (!d) return;
      runDrone.current(d);
      id = window.setTimeout(step, d === 'takeoff' ? 2600 : 1000);
    };
    id = window.setTimeout(step, 800);
    return () => { alive = false; window.clearTimeout(id); };
  }, [hm, sel, droneTick]);
  if (failed) return <div className="page"><p className="center-msg">{t('scout.noGrid')}</p></div>;
  if (!grid) return <div className="page"><p className="center-msg">{t('common.loading')}</p></div>;

  const onEvent = (e: DroneEvent) => {
    if (!sel) return;
    if (e.type === 'takeoff') { ensureFlight(sel); setAlert(null); persist(); emitVex({ type: 'progress', ev: { type: 'takeoff' } }); }
    else if (e.type === 'photo') {
      const f = ensureFlight(sel);
      if (f.photos.length < MAX_PHOTOS) f.photos.push(e.photo);
      setPhotos([...f.photos]);
      persist();
    } else if (e.type === 'landed') {
      setAlert(e.safe ? null : t('scout.landedUnsafe', { s: num(e.slope, 1), deg: SAFE_DEG }));
      if (!auto || auto === 'survey') setAuto(false);
      persist();
    } else if (e.type === 'rth') {
      setAuto(false);
      setAlert(e.reason === 'battery' ? t('scout.rthBattery') : t('scout.rthUser'));
    } else if (e.type === 'lz') persist();
    else if (e.type === 'scanRequest') doScan();
  };

  const doScan = () => {
    if (!drone.current || !sel) return;
    const result = drone.current.scan();
    const decision = decide(sel, ranks.get(sel.id), ranked.length, result.safe, result.water);
    setScan({ result, decision });
    // VEX acts it out: a strong Mars or Moon analog makes it spin with excitement
    emitVex({ type: 'progress', ev: { type: 'scan', body, verdict: decision.verdict } });
    emitVex({ type: 'mood', mood: decision.verdict === 'go' ? 'excited' : decision.verdict === 'nogo' ? 'worried' : 'thinking', sparkle: decision.verdict === 'go' });
    const f = ensureFlight(sel);
    f.scan = { verdict: decision.verdict, safe: Math.round(result.safe * 100), meanSlope: Math.round(result.meanSlope * 10) / 10 };
    persist();
    if (mission && !mission.done && body === 'moon' && decision.verdict === 'go') setMission({ ...mission, done: Date.now() });
  };
  const doMark = () => {
    if (!drone.current) return;
    drone.current.mark(`${t('scout.marker')} ${marks + 1}`);
    setMarks(marks + 1);
  };
  const doExport = () => {
    if (!drone.current || !sel) return;
    const kml = toKml(`VEX Scout ${sel.id}`, drone.current.path(), drone.current.markers());
    const url = URL.createObjectURL(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `vex-scout-${sel.id}.kml`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const focusView = () => viewRef.current?.querySelector<HTMLElement>('.drone-view')?.focus();
  const setMode = (m: AutoMode) => {
    const next = auto === m ? false : m;
    drone.current?.setAuto(next);
    setAuto(next);
    if (next && next !== 'goto' && sel) ensureFlight(sel).mode = next;
    focusView();
  };
  const pick = (c: ScoutCell) => {
    setSel(c);
    setTimeout(() => viewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const placeOf = (lat: number, lon: number, land = false) => describePlace(places, lat, lon, t, loc, land);
  runDrone.current = (d) => {
    const dr = drone.current;
    if (!dr) return;
    if (d === 'takeoff') dr.takeOff();
    else if (d === 'land') { dr.land(); setAuto(false); }
    else if (d === 'home') dr.returnHome();
    else if (d === 'scan') doScan();
    else if (d === 'photo') dr.photo();
    else if (d === 'mark') doMark();
    else if (d === 'survey') { if (auto !== 'survey') setMode('survey'); }
    else if (d === 'cine') setCine(true);
    emitVex({ type: 'did', text: t(`vxa.d_${d}`) });
  };
  const target = data.targets.find((x) => x.id === (tgt ?? sel?.mars_best));
  const marsTargets = data.targets.filter((x) => x.body === 'mars');
  const moonT = data.targets.find((x) => x.body === 'moon');
  const nearSite = sel ? grid.sites.find((s) => s.cell === sel.id) : undefined;
  const nearSiteObj = nearSite ? findSite(data, nearSite.id) : null;
  const cls = tel ? slopeClass(tel.slope) : null;
  const landed = !tel || tel.phase === 'landed';
  const walking = !!tel?.walk;
  const walkAs = (b: 'earth' | 'mars' | 'moon' | null) => {
    drone.current?.setWalk(b ? GRAVITY[b] : null);
    if (b === 'mars') setLens('mars');
    if (b) emitVex({ type: 'say', text: t('wk.say', { world: t(`pg.${b}`), g: num(GRAVITY[b], 2), apex: num((JUMP_V * JUMP_V) / (2 * GRAVITY[b]), 2) }) });
    focusView();
  };
  const lenses: Lens[] = ['satellite', 'relief', 'hazard', 'cover', 'slope', 'mars'];

  return (
    <div className="page scout">
      {tabs}
      <header className="scout-head">
        <p className="kicker">{t('scout.kicker')}</p>
        <h1>{t('scout.title')}</h1>
        <p className="lead">{t('scout.lead', { n: num(grid.cells.length) })}</p>
        <p className="note small">{t('scout.honest')}</p>
        <p className="small muted scout-start">
          📍 {t('vxa.startLine', { place: start.name ?? `${start.lat.toFixed(4)}° N, ${start.lon.toFixed(4)}° E` })}{isDefaultStart(start) ? ` ${t('vxa.startDefault')}` : ''}
          {tel && <button type="button" className="btn tiny ghost" onClick={() => { saveStart({ lat: tel.lat, lon: tel.lon }); setStart(loadStart()); emitVex({ type: 'did', text: t('vxa.startSet', { place: `${tel.lat.toFixed(4)}°, ${tel.lon.toFixed(4)}°` }) }); }}>{t('vxa.startHere')}</button>}
          {!isDefaultStart(start) && <button type="button" className="btn tiny ghost" onClick={() => { saveStart(null); setStart(loadStart()); emitVex({ type: 'did', text: t('vxa.startReset') }); }}>{t('vxa.startResetBtn')}</button>}
        </p>
        {jsCell && moonRanks.get(jsCell) && (
          <p className="cross-check small">{t('scout.crossCheck', { rank: num(moonRanks.get(jsCell)!), n: num(moonRanks.size) })}</p>
        )}
        <div className="pre-screen small">
          <strong>{t('scout.preTitle', { n: num(verdicts.size) })}</strong>{' '}
          {t('scout.preCounts', { go: num(counts.go), cond: num(counts.conditional), nogo: num(counts.nogo), body: t(`scout.body_${body}`) })}{' '}
          {!verdictOn && (
            <button type="button" className="btn small" onClick={() => setColorBy('verdict')}>{t('scout.preShow')}</button>
          )}
        </div>
        <p className="small"><Link to="/log" className="btn small ghost">{t('scout.toLog')}</Link></p>
      </header>

      <div className="scout-controls">
        <div className="tabs body-tabs" role="tablist">
          {(['mars', 'moon'] as Body[]).map((b) => (
            <button key={b} type="button" role="tab" aria-selected={body === b} className={body === b ? 'active' : ''} onClick={() => setBody(b)}>
              <span className={`dot ${b}`} /> {t(`scout.body_${b}`)}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label={t('scout.colorBy')}>
          <button type="button" className={colorBy === 'rules' ? 'active' : ''} onClick={() => setColorBy('rules')}>{t('scout.colorRules')}</button>
          <button type="button" className={colorBy === 'verdict' ? 'active' : ''} onClick={() => setColorBy('verdict')}>{t('scout.colorVerdict')}</button>
          {grid.ai && (
            <button type="button" className={colorBy === 'ai' ? 'active ai' : ''} onClick={() => setColorBy('ai')}><span className="ai-badge tiny">AI</span> {t('scout.colorAi')}</button>
          )}
        </div>
        {grid.ai && (
          <label className="differ-pick small">
            <input type="checkbox" checked={differOnly} onChange={(e) => setDifferOnly(e.target.checked)} /> {t('od.filter')} <span className="muted">({t('od.filterN', { n: num(differSet.size) })})</span>
          </label>
        )}
        {climate && (
          <label className="differ-pick small">
            {t('rd.mapMonth')}{' '}
            <select value={calMonth ?? ''} onChange={(e) => setCalMonth(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">{t('rd.mapOff')}</option>
              {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM' : 'en-GB', { month: 'long' }).format(new Date(2025, m, 15))}</option>)}
            </select>
          </label>
        )}
      </div>

      {body === 'mars' && colorBy === 'rules' && (
        <label className="target-pick">
          {t('scout.targetPick')}{' '}
          <select value={marsTarget ?? ''} onChange={(e) => setMarsTarget(e.target.value || null)}>
            <option value="">{t('scout.targetBest')}</option>
            {marsTargets.map((x) => (
              <option key={x.id} value={x.id}>{loc(x.name)}</option>
            ))}
          </select>
        </label>
      )}

      {body === 'mars' && marsNote && (
        <p className="note small mars-terrain-note">
          {t('scout.marsTerrainNote', { rank: num(marsNote.rank), n: num(ranked.length), pct: num(marsNote.pct), target: marsNote.target })}{' '}
          <Link to="/site/samail_ophiolite">{t('scout.marsTerrainLink')}</Link>
        </p>
      )}

      <section className="scout-grid">
        <div className="panel scout-map" data-vex="scout-map">
          <h2>{verdictOn ? t('scout.mapTitleVerdict', { body: t(`scout.body_${body}`) }) : aiOn ? t('scout.mapTitleAi', { body: t(`scout.body_${body}`) }) : t('scout.mapTitle', { body: t(`scout.body_${body}`) })}</h2>
          <MapContainer center={[20.6, 56.5]} zoom={6} minZoom={5} maxZoom={13} scrollWheelZoom wheelPxPerZoomLevel={90} className="scout-leaflet">
            <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" attribution="Esri, Maxar, Earthstar Geographics" />
            {grid.cells.map((c) => {
              const v = score(c);
              const p = c.ai?.[body]?.p ?? null;
              const vd = verdicts.get(c.id) ?? null;
              const ml = calMonth != null ? monthLevel.get(c.id) : undefined;
              const col = calMonth != null ? (ml ? MONTH_COL[ml] : '#777') : verdictOn ? (vd ? VERDICT_COL[vd] : VERDICT_COL.nogo) : aiOn ? aiHeat(p) : heat(v);
              const h = grid.method.cell_deg / 2;
              return (
                <Rectangle
                  key={`${c.id}-${body}-${tgt ?? ''}-${colorBy}-${differOnly ? 'd' : ''}-${calMonth ?? ''}`}
                  bounds={[[c.lat - h, c.lon - h], [c.lat + h, c.lon + h]]}
                  pathOptions={{ color: sel?.id === c.id ? '#ffffff' : col, weight: sel?.id === c.id ? 2.5 : differOnly && differSet.has(c.id) ? 1.6 : 0.4, fillColor: col, fillOpacity: differOnly && !differSet.has(c.id) ? 0.05 : verdictOn && vd === 'nogo' ? 0.25 : 0.55 }}
                  eventHandlers={{ click: () => pick(c) }}
                >
                  <Tooltip direction="top">
                    {places && <><b>{placeOf(c.lat, c.lon)}</b><br /></>}
                    {verdictOn
                      ? t('scout.verdictTip', { verdict: vd ? t(`scout.vShort_${vd}`) : '–', rank: num(ranks.get(c.id) ?? 0), n: num(ranked.length) })
                      : aiOn
                      ? t('scout.cellTipAi', { p: p == null ? '–' : num(p), rank: num(c.ai?.[body]?.rank ?? 0), n: num(ranked.length) })
                      : t('scout.cellTip', { score: v == null ? '–' : num(v * 100), rank: num(ranks.get(c.id) ?? 0), n: num(ranked.length) })}
                  </Tooltip>
                </Rectangle>
              );
            })}
            {grid.sites.map((s) => {
              const site = findSite(data, s.id);
              return (
                <CircleMarker key={s.id} center={[s.lat, s.lon]} radius={6} pathOptions={{ color: '#0b0f17', weight: 1.5, fillColor: '#ffffff', fillOpacity: 1 }}>
                  <Tooltip>{site ? loc(site.name) : s.id}</Tooltip>
                  <Popup className="site-pop" maxWidth={260}>
                    <img src={photoLocal(s.id)} alt={site ? loc(site.name) : s.id} onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                    <strong>{site ? loc(site.name) : s.id}</strong>
                    <Link to={`/site/${s.id}`}>{t('scout.openSite')}</Link>
                  </Popup>
                </CircleMarker>
              );
            })}
          </MapContainer>
          {verdictOn ? (
            <div className="heat-legend verdict-legend" aria-hidden="true">
              {(['go', 'conditional', 'nogo'] as Verdict[]).map((v) => (
                <span key={v}><i className="sw" style={{ background: VERDICT_COL[v] }} /> {t(`scout.vShort_${v}`)} ({num(counts[v])})</span>
              ))}
              <span className="muted small"> · ○ {t('scout.legendSites')}</span>
            </div>
          ) : (
            <div className={`heat-legend ${aiOn ? 'ai' : ''}`} aria-hidden="true">
              <span>{aiOn ? t('scout.aiLow') : t('scout.low')}</span>
              <i />
              <span>{aiOn ? t('scout.aiHigh') : t('scout.high')}</span>
              <span className="muted small"> · ○ {t('scout.legendSites')}</span>
            </div>
          )}
          {calMonth != null && (
            <p className="small rd-legend">
              <b>{t('rd.legend', { m: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM' : 'en-GB', { month: 'long' }).format(new Date(2025, calMonth, 15)) })}:</b>{' '}
              {(['ok', 'caution', 'no'] as const).map((l) => <span key={l} className="rd-key"><i style={{ background: MONTH_COL[l] }} /> {t(`rd.l_${l}`)}</span>)}
              <span className="muted"> · {t('rd.label')}</span>
            </p>
          )}
          {verdictOn && <p className="muted small">{t('scout.preNote')}</p>}
        </div>

        <div className="panel scout-top">
          <h2>{verdictOn ? t('scout.topTitleVerdict', { body: t(`scout.body_${body}`), n: num(counts.go) }) : aiOn ? t('scout.topTitleAi', { body: t(`scout.body_${body}`) }) : t('scout.topTitle', { body: t(`scout.body_${body}`) })}</h2>
          <ol>
            {top.map((c) => {
              const s = grid.sites.find((x) => x.cell === c.id);
              const site = s ? findSite(data, s.id) : null;
              return (
                <li key={c.id}>
                  <button type="button" className={`cell-card ${sel?.id === c.id ? 'active' : ''}`} onClick={() => pick(c)}>
                    <img className="cell-thumb" src={thumb(c.lat, c.lon)} alt="" loading="lazy" />
                    <span className="top-name">
                      <b>{placeOf(c.lat, c.lon) ?? `${num(c.lat, 2)}° N, ${num(c.lon, 2)}° E`}</b>
                      <small className="nowrap" dir="ltr">{num(c.lat, 2)}° N, {num(c.lon, 2)}° E</small>
                    </span>
                    {site && <span className="pill soft small">{loc(site.name)}</span>}
                    <strong>{verdictOn ? `#${num(ranks.get(c.id) ?? 0)}` : `${aiOn ? num(c.ai![body]!.p) : num((score(c) ?? 0) * 100)}%`}</strong>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="muted small">{verdictOn ? t('scout.topNoteVerdict') : aiOn ? t('scout.topNoteAi') : t('scout.topNote')}</p>
        </div>
      </section>

      {sel && (
        <section className="scout-flight" ref={viewRef}>
          <div className="scout-flight-head">
            <h2>
              {t('scout.flightTitle')} · {placeOf(sel.lat, sel.lon) ?? ''} <small className="muted nowrap coords-inline" dir="ltr">{num(sel.lat, 2)}° N, {num(sel.lon, 2)}° E</small>
            </h2>
            <p className="muted small">
              {t('scout.cellFacts', {
                score: num((score(sel) ?? 0) * 100), rank: num(ranks.get(sel.id) ?? 0), n: num(ranked.length),
                km: num(sel.km_muscat), lo: num(sel.elev_min ?? 0), hi: num(sel.elev_max ?? 0),
              })}{' '}
              {body === 'mars' && target && t('scout.closest', { target: loc(target.name) })}
              {body === 'moon' && moonT && t('scout.closest', { target: loc(moonT.name) })}
              {nearSiteObj && (
                <>
                  {' '}· <Link to={`/site/${nearSiteObj.id}`}>{t('scout.siteHere', { site: loc(nearSiteObj.name) })}</Link>
                </>
              )}
            </p>
          </div>

          <div className="scout-cockpit">
            <div className={`scout-screen ${cine ? 'cine' : ''}`} data-vex="drone">
              {hm && hm.id === sel.id ? (
                <SafeBox key={sel.id} fallback={<p className="center-msg">{t('scout.viewFail')}</p>}>
                <DroneView
                  key={`${sel.id}|${startRev}`}
                  start={startXZ}
                  ref={drone}
                  cell={sel}
                  heights={hm.heights}
                  slope={hm.slope}
                  px={hm.px}
                  resM={hm.resM}
                  lens={lens}
                  body={body}
                  wind={wind}
                  draw={hm.draw}
                  buildings={hm.buildings}
                  sens={sens}
                  layers={hm.layers}
                  hour={sunHour}
                  onTelemetry={(x) => { setTel(x); if (!x.auto && auto) setAuto(false); }}
                  onEvent={onEvent}
                  onSatelliteFail={() => { setSatFail(true); setLens((l) => (l === 'satellite' ? 'relief' : l)); }}
                />
                </SafeBox>
              ) : (
                <p className="center-msg">{hmErr ? t('scout.noHeight') : t('common.loading')}</p>
              )}
              {tel && (
                <>
                  <div className="hud hud-top" dir="ltr" aria-live="off">
                    <span className={`hud-phase ${tel.phase}`}>{t(`scout.ph_${tel.phase}`)}{tel.auto ? ` · ${t(`scout.mode_${tel.auto}`)}` : ''}</span>
                    <span className="hud-hdg">{Math.round(tel.heading).toString().padStart(3, '0')}° {compass(tel.heading)}</span>
                    <span>⏱ {mmss(tel.flightSec)}</span>
                  </div>
                  <div className="hud hud-bottom" dir="ltr" aria-live="off">
                    <span><b>H</b> {num(Math.round(tel.agl))} m</span>
                    <span><b>D</b> {num(Math.round(tel.distHome))} m</span>
                    <span><b>H.S</b> {num(tel.speed / 10, 1)} m/s</span>
                    <span><b>V.S</b> {num(tel.vspeed / 10, 1)} m/s</span>
                    <span><b>ASL</b> {num(Math.round(tel.altMsl))} m</span>
                    <span><b>{t('scout.gimbal')}</b> {Math.round(tel.gimbal)}°</span>
                    {tel.wind != null && <span><b>{t('scout.windShort')}</b> {num(tel.wind, 1)} m/s</span>}
                    {tel.zoom > 1.05 && <span><b>ZOOM</b> {num(tel.zoom, 1)}×</span>}
                    {tel.holdAgl != null && <span><b>HOLD</b> {num(tel.holdAgl)} m</span>}
                    {tel.buildings > 0 && <span><b>BLDG</b> {num(tel.buildings)}</span>}
                    {tel.pad && <span><b>🎮</b></span>}
                    {tel.footprintM && <span><b>{t('scout.fpShort')}</b> {num(Math.round(tel.footprintM[0]))}×{num(Math.round(tel.footprintM[1]))} m</span>}
                    <span className="muted">{tel.lat.toFixed(4)}°N {tel.lon.toFixed(4)}°E · ×10</span>
                  </div>
                  {tel.dfStep && (
                    <div className="df-step">
                      {t(`scout.df_${tel.dfStep}`)} · {t('scout.dfLz', { n: num(tel.lzCount) })}
                    </div>
                  )}
                </>
              )}
              {places && hm && (
                <OmanRadar
                  places={places}
                  cells={grid.cells}
                  cellDeg={grid.method.cell_deg}
                  colorOf={(c) => (verdictOn ? VERDICT_COL[verdicts.get(c.id) ?? 'nogo'] : aiOn ? aiHeat(c.ai?.[body]?.p ?? null) : heat(score(c)))}
                  sel={sel}
                  drone={tel ? { lat: tel.lat, lon: tel.lon, heading: tel.heading } : null}
                  hereLabel={tel ? placeOf(tel.lat, tel.lon, true) : placeOf(sel.lat, sel.lon)}
                  onPick={pick}
                />
              )}
              {alert && <div className="drone-alert">{alert}</div>}
              {walking && tel?.walk && (
                <div className="walk-hud" dir="ltr" aria-live="off">
                  <span>🧑‍🚀 g = {num(tel.walk.g, 2)} m/s²</span>
                  <span>{t('wk.jump')} {num(tel.walk.jump, 2)} / {num(tel.walk.apex, 2)} m</span>
                  <span className="jump-bar"><i style={{ height: `${Math.min(100, (tel.walk.jump / Math.max(0.01, tel.walk.apex)) * 100)}%` }} /></span>
                </div>
              )}
              {landed && hm && tel && !tel.auto && !walking && (
                <button type="button" className="btn primary takeoff-btn" onClick={() => { drone.current?.takeOff(); focusView(); }}>
                  {t('scout.takeOff')}
                </button>
              )}
            </div>

            <div className="cockpit-bar">
              {tel && <DelayPanel drone={drone} />}
              <div className="lens-row seg-lens" role="group" aria-label={t('scout.lens')}>
                <span className="deck-label"><Icon name="layers" size={16} /></span>
                {lenses.map((l) => (
                  <button key={l} type="button" className={`btn small ${lens === l ? 'primary' : 'ghost'} ${l === 'hazard' ? 'hz' : ''}`} onClick={() => setLens(l)} disabled={l === 'satellite' && satFail}>
                    {t(`scout.lens_${l}`)}
                  </button>
                ))}
              </div>
              <div className="action-row">
                {walking ? (
                  <button type="button" className="btn primary" onClick={() => { walkAs(null); drone.current?.takeOff(); }}><Icon name="takeoff" />{t('wk.back')}</button>
                ) : landed ? (
                  <button type="button" className="btn primary" onClick={() => { drone.current?.takeOff(); focusView(); }} disabled={!hm}><Icon name="takeoff" />{t('scout.takeOff')}</button>
                ) : (
                  <button type="button" className="btn ghost" onClick={() => { drone.current?.land(); setAuto(false); focusView(); }}><Icon name="land" />{t('scout.land')}</button>
                )}
                <button type="button" className="btn ghost" onClick={() => { drone.current?.returnHome(); focusView(); }} disabled={!hm || landed}><Icon name="home" />{t('scout.rth')}</button>
                <button type="button" className="btn ghost" onClick={() => drone.current?.photo()} disabled={!hm}><Icon name="camera" />{t('scout.photo')}</button>
                <button type="button" className="btn primary" onClick={doScan} disabled={!hm}><Icon name="scan" />{t('scout.scan')}</button>
              </div>
              <div className="action-row">
                <button type="button" className={`btn ${auto === 'survey' ? 'primary' : 'ghost'}`} onClick={() => setMode('survey')} disabled={!hm}><Icon name="route" />{auto === 'survey' ? t('scout.autoOn') : t('scout.autoOff')}</button>
                <button type="button" className={`btn ${auto === 'dragonfly' ? 'primary' : 'ghost'}`} onClick={() => setMode('dragonfly')} disabled={!hm}><Icon name="hop" />{auto === 'dragonfly' ? t('scout.dfOn') : t('scout.dfOff')}</button>
                <button type="button" className="btn ghost" onClick={doMark} disabled={!hm}><Icon name="flag" />{t('scout.mark')}{marks ? ` (${num(marks)})` : ''}</button>
                <button type="button" className="btn ghost" onClick={doExport} disabled={!hm}><Icon name="download" />{t('scout.export')}</button>
              </div>
              <div className="action-row walk-row" role="group" aria-label={t('wk.label')}>
                <span className="deck-label">🧑‍🚀 {t('wk.label')}</span>
                {(['earth', 'mars', 'moon'] as const).map((b) => (
                  <button key={b} type="button" className={`btn small ${tel?.walk?.g === GRAVITY[b] ? 'primary' : 'ghost'}`} onClick={() => walkAs(b)} disabled={!hm}>
                    {{ earth: '🌍', mars: '🔴', moon: '🌕' }[b]} {t(`pg.${b}`)} <small>{num(GRAVITY[b], 2)} m/s²</small>
                  </button>
                ))}
                {walking && <span className="small muted">{t('wk.keys')}</span>}
              </div>
              <div className="action-row fly-tools">
                <div className="seg mini-seg" role="group" aria-label={t('scout.camLabel')}>
                  <button type="button" className={tel?.cam !== 'chase' ? 'active' : ''} onClick={() => { drone.current?.setCam('fpv'); focusView(); }}><Icon name="camera" size={15} />{t('scout.camFpv')}</button>
                  <button type="button" className={tel?.cam === 'chase' ? 'active' : ''} onClick={() => { drone.current?.setCam('chase'); focusView(); }}><Icon name="takeoff" size={15} />{t('scout.camChase')}</button>
                </div>
                <div className="seg mini-seg" role="group" aria-label={t('scout.altLabel')}>
                  {[50, 120, 300].map((m) => (
                    <button key={m} type="button" className={tel?.holdAgl === m ? 'active' : ''} onClick={() => { drone.current?.setAltitude(m); focusView(); }} disabled={!hm}>{num(m)} m</button>
                  ))}
                </div>
                <label className="sens">
                  <span>{t('scout.sens')}</span>
                  <input type="range" min={0.5} max={1.5} step={0.1} value={sens} onChange={(e) => { const v = Number(e.target.value); setSens(v); try { localStorage.setItem('vex-sens', String(v)); } catch { /* ignore */ } }} />
                  <b>{num(sens, 1)}×</b>
                </label>
                <label className="sens sun">
                  <span>☀ {t('scout.sun')}</span>
                  <input type="range" min={5} max={20} step={0.25} value={sunHour} onChange={(e) => applySun(Number(e.target.value))} />
                  <b dir="ltr">{String(Math.floor(sunHour)).padStart(2, '0')}:{String(Math.round((sunHour % 1) * 60)).padStart(2, '0')}</b>
                </label>
                <button type="button" className={`btn small ${cine ? 'primary' : 'ghost'}`} onClick={() => setCine((c) => !c)}>🎬 {t('scout.cine')}</button>
                <span className={`pad-state ${tel?.pad ? 'on' : ''}`}>🎮 {tel?.pad ? t('scout.padOn') : t('scout.padOff')}</span>
              </div>
            </div>
            <div className="cockpit-notes">
              {lens === 'slope' && (
                <p className="small slope-key">
                  <i className="k pass" /> &lt; {SAFE_DEG}° · <i className="k warn" /> {SAFE_DEG}–{HAZARD_DEG}° · <i className="k fail" /> &gt; {HAZARD_DEG}°
                </p>
              )}
              {lens === 'hazard' && (
                <p className="small slope-key hazard-key">
                  <i className="k safest" /> {t('scout.hz_safest')} · <i className="k pass" /> {t('scout.hz_safe')} · <i className="k warn" /> {t('scout.hz_caution')} · <i className="k fail" /> {t('scout.hz_hazard')}
                  <br /><span className="muted">{t('scout.hzNote')}</span>
                </p>
              )}
              {lens === 'hazard' && hm?.layers && (
                <p className="small slope-key"><i className="k flood" /> {t('scout.hz_flood')}</p>
              )}
              {lens === 'cover' && (
                <p className="small slope-key cover-key">
                  {[60, 20, 30, 10, 40, 50, 80, 95].map((c) => (
                    <span key={c}><i className="k" style={{ background: `rgb(${COVER_RGB[c].map((v) => Math.round(v * 255)).join(',')})` }} /> {t(`scout.lc_${WORLDCOVER[c].key}`)} </span>
                  ))}
                  <br /><span className="muted">{hm?.layers ? t('scout.coverNote') : t('scout.coverMissing')}</span>
                </p>
              )}
              {satFail && <p className="small muted">{t('scout.satFail')}</p>}
              {auto === 'dragonfly' && <p className="small note">{t('scout.dfExplain')}</p>}
              {hm?.buildings && (lens === 'satellite' || lens === 'relief') && <p className="small muted">{t('scout.bldNote', { n: num(hm.buildings.length / 6) })} {bIdx?.heights && t('scout.bldHeights', { est: num(bIdx.heights.estimated), real: num(bIdx.heights.real) })}</p>}
            </div>

            <div className="cockpit-panels">
              <div className="cockpit-col">
                {tel && (
                <dl className="readings">
                  <div><dt>{t('scout.rGround')}</dt><dd>{num(tel.ground)} m</dd></div>
                  <div><dt>{t('scout.rSlope')}</dt><dd className={`lvl-${cls}`}>{num(tel.slope, 1)}° · {t(`scout.cls_${cls}`)}</dd></div>
                </dl>
              )}
                {scan && (
                <div className={`decision ${scan.decision.verdict}`} data-vex="decision">
                  <p className="verdict">{t(`scout.v_${scan.decision.verdict}`)}</p>
                  <ul>
                    {scan.decision.criteria.map((c) => (
                      <li key={c.key} className={`lvl-${c.level}`}>
                        <i aria-hidden="true" />
                        <span>{t(`scout.c_${c.key}`, { deg: SAFE_DEG })} <RuleTag id={CRITERION_RULE[c.key]} /></span>
                        <strong dir="ltr">{c.value}</strong>
                      </li>
                    ))}
                  </ul>
                  <p className="muted small">
                    {t('scout.scanFacts', { r: num(scan.result.radiusM / 1000), slope: num(scan.result.meanSlope, 1), lo: num(scan.result.elevMin), hi: num(scan.result.elevMax) })}
                  </p>
                </div>
              )}
                {!scan && <div className="decision empty"><p className="verdict">{t('scout.decisionTitle')}</p><p className="small muted">{t('scout.decisionHint')}</p></div>}
                {scan && <WhatIfCard before={false} input={{ cell: sel, rank: ranks.get(sel.id), total: ranked.length, safe: scan.result.safe, water: scan.result.water }} />}
                {!scan && sel.safe_pct != null && <WhatIfCard before input={{ cell: sel, rank: ranks.get(sel.id), total: ranked.length, safe: sel.safe_pct / 100, water: cellLayers?.cells[sel.id]?.water_seasonal_pct == null ? null : cellLayers.cells[sel.id].water_seasonal_pct! / 100 }} />}
                <Link to={`/field?cell=${sel.id}`} className="btn small field-link">🥾 {t('fd.link')}</Link>
                {photos.length > 0 && (
                <div className="photo-strip">
                  <p className="small"><strong>{t('scout.photos', { n: num(photos.length), max: num(MAX_PHOTOS) })}</strong></p>
                  <div>
                    {photos.map((p, i) => (
                      <img key={i} src={p.url} alt={t('scout.photoAlt', { n: num(i + 1), agl: num(p.aglM) })} title={`${p.lat.toFixed(4)}, ${p.lon.toFixed(4)} · ${p.aglM} m AGL`} />
                    ))}
                  </div>
                </div>
              )}
                {photos.length === 0 && <div className="photo-strip empty"><p className="small muted">{t('scout.photoHint')}</p></div>}
                {saved && <p className="small muted">{t('scout.savedToLog')} <Link to="/log">{t('scout.openLog')}</Link></p>}
                <details className="controls-help">
                <summary>{t('scout.howTo')}</summary>
                <p className="small">{t('scout.keys')}</p>
                <p className="small">{t('scout.touch')}</p>
                <p className="small">{t('scout.mouseHelp')}</p>
                <p className="small">{t('scout.padHelp')}</p>
                <p className="small">{t('scout.realism')}</p>
              </details>
              </div>
              <div className="cockpit-col">
                {grid.ai && (
                <div className="ai-wrap">
                  <p className="small muted">{scan ? t('scout.ai.afterScan') : t('scout.ai.beforeScan')}</p>
                  <AiExplain grid={grid} cell={sel} body={body} ranks={ranks} total={ranked.length} verdict={scan?.decision.verdict ?? null} onGo={pick} layers={cellLayers?.cells[sel.id] ?? null} />
                  <OpinionsCard grid={grid} cell={sel} body={body} terrainRank={ranks.get(sel.id)} terrainTotal={ranked.length} verdict={verdicts.get(sel.id) ?? null} />
                  <ReadinessStrip cell={sel} clim={climate?.cells[sel.id]} month={calMonth} onMonth={setCalMonth} />
                </div>
              )}
              </div>
            </div>
          </div>
        </section>
      )}

      {hm && <RoverPlanner key={hm.id} heights={hm.heights} slope={hm.slope} px={hm.px} resM={hm.resM} layers={hm.layers} />}

      <section className="panel scout-mission">
        <h2>{t('scout.missionTitle')}</h2>
        <p>{t('scout.missionText')}</p>
        {!mission && (
          <button type="button" className="btn primary" onClick={() => { setBody('moon'); setMission({ start: Date.now() }); }}>
            {t('scout.missionStart')}
          </button>
        )}
        {mission && !mission.done && (
          <>
            <p className="note">{t('scout.missionGoing')}</p>
            <p className="small"><strong>{t('scout.missionHelp')}</strong></p>
            <div className="mission-picks">
              {goCells(sel ?? { lat: 23.6, lon: 58.4 }, grid.cells, ranks, ranked.length).map(({ cell: c, km }) => (
                <button key={c.id} type="button" className="cell-card" onClick={() => pick(c)}>
                  <img className="cell-thumb" src={thumb(c.lat, c.lon)} alt="" loading="lazy" />
                  <span className="top-name"><b>{placeOf(c.lat, c.lon) ?? c.id}</b><small>{t('scout.missionKm', { km: num(Math.round(km)) })}</small></span>
                  <strong>{t('scout.v_go').split(':')[0]}</strong>
                </button>
              ))}
            </div>
            <p className="small muted">{t('scout.missionTip')}</p>
          </>
        )}
        {mission?.done && (
          <p className="decision go verdict-inline">
            {t('scout.missionDone', { s: num(Math.round((mission.done - mission.start) / 1000)) })}
          </p>
        )}
      </section>

      <section className="panel scout-method">
        <h2>{t('scout.methodTitle')}</h2>
        <ul className="small">
          <li>{t('scout.m1', { deg: num(grid.method.cell_deg, 2), land: num(grid.method.min_land * 100) })}</li>
          <li>{t('scout.m2')}</li>
          <li>{t('scout.m3', { safe: SAFE_DEG, hazard: HAZARD_DEG })}</li>
          <li>{t('scout.m4')}</li>
          <li>{t('scout.m5', { s1: asPct(rv('R-SCI', 'pass')), s2: asPct(rv('R-SCI', 'warn')), f1: asPct(rv('R-SAFE', 'pass')), f2: asPct(rv('R-SAFE', 'warn')), p1: rv('R-FOOT', 'pass'), p2: rv('R-FOOT', 'warn'), km: rv('R-ACCESS', 'pass') })}</li>
          {grid.ai && <li>{t('scout.m6', { k: grid.ai.k, n: num(grid.ai.examples[body].length), hi: AI_HIGH, lo: AI_LOW })}</li>}
          {grid.ai && <li>{t('scout.m7')}</li>}
          <li>{t('scout.m8')}</li>
        </ul>
        {grid.ai && <AiValidation grid={grid} body={body} />}
        <p className="muted small">
          {t('scout.sources')}: {grid.method.terrain_source} · {grid.method.landcover_source} · {grid.method.climate_source ? `${grid.method.climate_source} · ` : ''}{grid.method.border} ·{' '}
          <a href={GRID_URL} download="vex-scout-oman-grid.json">{t('scout.download')}</a>
        </p>
      </section>

      <ContinueExploring from="scout" />
    </div>
  );
}

/** How well the AI does on places it never saw. */
function AiValidation({ grid, body }: { grid: NonNullable<ReturnType<typeof useScoutGrid>['grid']>; body: Body }) {
  const { t, num, loc } = useI18n();
  const data = useDataset();
  const v = grid.ai!.validation[body];
  const loo = v.leave_one_out;
  const avgBeat = loo.reduce((s, x) => s + x.beats_pct, 0) / Math.max(1, loo.length);
  const sites = v.omani_sites.filter((s) => {
    const site = data.earth_sites.find((x) => x.id === s.id);
    return site?.intended_targets?.some((tg) => data.targets.find((x) => x.id === tg)?.body === body);
  });
  return (
    <div className="ai-validation small">
      <p><strong>{t('scout.valTitle')}</strong></p>
      <p>{t('scout.valLoo', { n: num(loo.length), beat: num(Math.round(avgBeat)) })}</p>
      {body === 'mars' && <p className="muted">{t('scout.valMars')}</p>}
      {sites.length > 0 && (
        <p>
          {t('scout.valSites')}{' '}
          {sites.map((s, i) => {
            const site = findSite(data, s.id);
            return <span key={s.id}>{i > 0 && ' · '}{site ? loc(site.name) : s.id}: <strong>{num(s.p)}%</strong> ({t('scout.valRank', { r: num(s.rank), n: num(v.cells) })})</span>;
          })}
        </p>
      )}
    </div>
  );
}
