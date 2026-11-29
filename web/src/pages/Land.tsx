import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, ImageOverlay, MapContainer, Rectangle, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n';
import { loadBuildings, loadCellLayers, loadHeightmap, slopeField, useCellLayers, useScoutGrid, type ScoutCell } from '../lib/scout';
import { usePlaces, whereIs } from '../lib/places';
import {
  kmText, cellAt, landChecks, loadLandCell, loadLandModel, locate, parseLatLon, pixelCentre, plotFeatures, pointsOfInterest, scoreLand,
  wadiDistance, type Check, type LandCellData, type LandModel, type PlotFeatures, type Poi,
} from '../lib/land';
import DroneView, { type DroneEvent, type DroneHandle, type TourPoint } from '../components/scout/DroneView';
import SafeBox from '../components/common/SafeBox';

const M = 111320;
const LEVEL_ICON: Record<Check['level'], string> = { ok: '✓', warn: '!', bad: '✕' };

/** Score colour for the map overlay and the dial: red (unlike built land) -> amber -> green (like built land). */
function rampRgb(p: number): [number, number, number] {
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

function cellBounds(cell: ScoutCell): [[number, number], [number, number]] {
  const half = (cell.heightmap!.size_km * 1000) / 2;
  const dLat = half / M, dLon = half / (M * Math.cos((cell.lat * Math.PI) / 180));
  return [[cell.lat - dLat, cell.lon - dLon], [cell.lat + dLat, cell.lon + dLon]];
}

function Picker({ onPick }: { onPick: (lat: number, lon: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
function FlyTo({ to }: { to: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (to) map.flyTo(to, Math.max(map.getZoom(), 15), { duration: 0.8 });
  }, [to, map]);
  return null;
}

interface ChatMsg { role: 'user' | 'assistant'; text: string; err?: boolean }

export default function Land() {
  const { t, lang } = useI18n();
  const { grid } = useScoutGrid();
  const cellLayers = useCellLayers();
  const places = usePlaces();
  const [params, setParams] = useSearchParams();
  const [model, setModel] = useState<LandModel | null>(null);
  const [plot, setPlot] = useState<[number, number] | null>(null);
  const [text, setText] = useState('');
  const [parseErr, setParseErr] = useState(false);
  const [data, setData] = useState<LandCellData | null>(null);
  const [loading, setLoading] = useState(false);
  const [showAi, setShowAi] = useState(true);
  const [fly, setFly] = useState(false);
  const [showHouse, setShowHouse] = useState(true);
  const [houseDeg, setHouseDeg] = useState(0);
  const [hour, setHour] = useState(15);
  const [drone3d, setDrone3d] = useState<{ id: string; heights: Float32Array; slope: Float32Array; px: number; resM: number; layers: { cover: Uint8Array; water: Uint8Array } | null; buildings: Float32Array | null } | null>(null);
  const [tourMsg, setTourMsg] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [q, setQ] = useState('');
  const [asking, setAsking] = useState(false);
  const drone = useRef<DroneHandle>(null);
  const droneBox = useRef<HTMLDivElement>(null);

  useEffect(() => { void loadLandModel().then(setModel); }, []);
  // a shared link (?lat=&lon=) opens on that plot
  useEffect(() => {
    const la = Number(params.get('lat')), lo = Number(params.get('lon'));
    if (!plot && Number.isFinite(la) && Number.isFinite(lo) && params.get('lat')) setPlot([la, lo]);
  }, [params, plot]);

  const cell = useMemo(() => (grid && plot ? cellAt(grid.cells, plot[0], plot[1]) : null), [grid, plot]);
  const heat = useMemo(() => {
    const v = (cell ? cellLayers?.cells[cell.id]?.lst_day ?? [] : []).filter((x): x is number => x != null);
    return v.length ? Math.max(...v) : 45;
  }, [cell, cellLayers]);

  const pick = useCallback((lat: number, lon: number) => {
    setPlot([lat, lon]);
    setFly(false);
    setChat([]);
    setParams({ lat: lat.toFixed(5), lon: lon.toFixed(5) }, { replace: true });
  }, [setParams]);

  useEffect(() => {
    if (!cell) { setData(null); return; }
    if (data?.cell.id === cell.id) return;
    let alive = true;
    setLoading(true);
    void loadLandCell(cell, heat).then((d) => { if (alive) { setData(d); setLoading(false); } });
    return () => { alive = false; };
  }, [cell, heat, data]);

  const overlay = useMemo(() => (data?.land ? overlayUrl(data.land) : null), [data]);

  const report = useMemo(() => {
    if (!data || !plot || !model || !places || data.cell.id !== cell?.id) return null;
    const f: PlotFeatures = plotFeatures(data, places.towns, plot[0], plot[1]);
    const score = scoreLand(model, f);
    const pois: Poi[] = pointsOfInterest(data, f.row, f.col);
    const checks = landChecks(f, { wadiM: wadiDistance(pois) });
    const where = whereIs(places, plot[0], plot[1]);
    const sorted = [...score.contributions].sort((a, b) => b.points - a.points);
    return { f, score, pois, checks, where, up: sorted.filter((c) => c.points > 0.05).slice(0, 3), down: sorted.filter((c) => c.points < -0.05).reverse().slice(0, 3) };
  }, [data, plot, model, places, cell]);

  const plotXZ = useMemo(() => (cell && plot ? locate(cell, plot[0], plot[1]) : null), [cell, plot]);

  // 3D data for the drone, loaded when the user asks to fly
  useEffect(() => {
    if (!fly || !cell?.heightmap || drone3d?.id === cell.id) return;
    let alive = true;
    const resM = cell.heightmap.res_m;
    void Promise.all([loadHeightmap(cell), loadCellLayers(cell).catch(() => null), loadBuildings(cell).catch(() => null)]).then(([{ heights, px }, lay, bld]) => {
      if (alive) setDrone3d({ id: cell.id, heights, px, resM, slope: slopeField(heights, px, resM), layers: lay, buildings: bld });
    });
    return () => { alive = false; };
  }, [fly, cell, drone3d]);

  useEffect(() => {
    const el = Math.max(3, 72 * Math.sin(((hour - 6) / 12) * Math.PI)), az = 90 + (hour - 6) * 15;
    drone.current?.setSun(el, az);
  }, [hour, drone3d]);

  const fmt = (n: number, d = 1) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const featLabel = (name: string) => (lang === 'ar' ? model?.features.find((x) => x.name === name)?.ar : model?.features.find((x) => x.name === name)?.en) ?? name;
  const unitOf = (u: string) => t(`land.unit.${u}`);
  const valText = (v: number, u: string) => (u === 'km' ? kmText(v) : fmt(v));
  const shownPct = report ? Math.min(99, report.score.percentile) : 0;
  const checkText = (c: Check) => t(`land.check.${c.key}.${c.code}`, c.vars);

  const startTour = () => {
    if (!report || !cell || !plotXZ) return;
    const pts: TourPoint[] = [{ x: plotXZ.x, z: plotXZ.z, label: t('land.tour.plot'), agl: 110 }];
    for (const p of report.pois) {
      const c = pixelCentre(cell, p.row, p.col);
      pts.push({ x: c.x, z: c.z, label: t(`land.tour.${p.kind}`), agl: 160 });
    }
    pts.push({ x: plotXZ.x, z: plotXZ.z + 70, label: t('land.tour.house'), agl: 45 });
    drone.current?.tour(pts);
    setTourMsg(t('land.tour.start'));
  };
  const onEvent = (e: DroneEvent) => {
    if (e.type === 'tour') setTourMsg(e.label);
    if (e.type === 'tourDone') setTourMsg(t('land.tour.done'));
  };

  const assistantReport = () => report && plot ? ({
    plot: { lat: +plot[0].toFixed(5), lon: +plot[1].toFixed(5), governorate: report.where.gov?.en ?? null, nearest_town: report.where.town?.[0] ?? null, town_km: +report.f.town.toFixed(1) },
    model: {
      what: 'AI model of where people in Oman have built (615,453 mapped buildings); percentile vs all of Oman\'s land, 100 = most like built land',
      percentile: report.score.percentile,
      validation_auc: model?.validation.auc_gam_mean,
      contributions: report.score.contributions.map((c) => ({ feature: c.feature.en, value: +c.value.toFixed(2), unit: c.feature.unit, points: +c.points.toFixed(2) })),
    },
    overall: verdict,
    checks: report.checks.map((c) => ({ topic: c.key, level: c.level, finding: t(`land.check.${c.key}.${c.code}`, c.vars) })),
    nearby: report.pois.map((p) => ({ kind: p.kind, distance_m: Math.round(p.m) })),
    limits: 'Pixel ~217 m; terrain NASADEM ~30 m averaged; roads from OpenStreetMap may be incomplete; no soil, ownership or permit data.',
  }) : null;

  const ask = async () => {
    const question = q.trim();
    const rep = assistantReport();
    if (!question || !rep || asking) return;
    const history = chat.filter((m) => !m.err).map((m) => ({ role: m.role, text: m.text }));
    setChat((c) => [...c, { role: 'user', text: question }]);
    setQ('');
    setAsking(true);
    try {
      const r = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, report: rep, history }) });
      const out = (await r.json().catch(() => ({}))) as { answer?: string; error?: string };
      if (r.ok && out.answer) setChat((c) => [...c, { role: 'assistant', text: out.answer! }]);
      else setChat((c) => [...c, { role: 'assistant', text: t(out.error === 'not_configured' ? 'land.ask.notConfigured' : 'land.ask.failed'), err: true }]);
    } catch {
      setChat((c) => [...c, { role: 'assistant', text: t('land.ask.failed'), err: true }]);
    } finally {
      setAsking(false);
    }
  };

  const submitText = () => {
    const ll = parseLatLon(text);
    setParseErr(!ll);
    if (ll) pick(ll[0], ll[1]);
  };

  const outside = plot && grid && !cell;
  const townName = report?.where.town ? (lang === 'ar' ? report.where.town[1] ?? report.where.town[0] : report.where.town[0]) : null;
  const govName = report?.where.gov ? (lang === 'ar' ? report.where.gov.ar : report.where.gov.en) : null;
  // name the town only when the plot is really in it; otherwise say how far it is
  const inTown = !!report && report.where.km <= 2.5;
  const placeName = [inTown ? townName : null, govName].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
  const nearLine = report && townName && !inTown ? t('land.near', { km: fmt(report.where.km, 0), town: townName }) : null;
  const dial = report ? rampRgb(report.score.percentile / 100) : null;
  const verdict: Check['level'] = report ? (report.checks.some((c) => c.level === 'bad') ? 'bad' : report.checks.some((c) => c.level === 'warn') ? 'warn' : 'ok') : 'ok';

  return (
    <div className="page land">
      <header className="land-head">
        <p className="kicker">{t('land.kicker')}</p>
        <h1>{t('land.title')}</h1>
        <p className="lead">{t('land.lead')}</p>
      </header>

      <div className="land-grid">
        <section className="panel land-map">
          <div className="land-find no-print">
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submitText()} placeholder={t('land.find.placeholder')} aria-label={t('land.find.placeholder')} dir="ltr" />
            <button type="button" className="btn small" onClick={submitText}>{t('land.find.go')}</button>
            <button type="button" className="btn ghost small" onClick={() => navigator.geolocation?.getCurrentPosition((p) => pick(p.coords.latitude, p.coords.longitude))}>{t('land.find.here')}</button>
          </div>
          {parseErr && <p className="small warn-text">{t('land.find.bad')}</p>}
          <MapContainer center={plot ?? [23.3, 57.6]} zoom={plot ? 15 : 7} minZoom={5} maxZoom={18} scrollWheelZoom className="land-leaflet">
            <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" attribution="Esri, Maxar, Earthstar Geographics" maxZoom={18} />
            <Picker onPick={pick} />
            <FlyTo to={plot} />
            {showAi && overlay && cell && <ImageOverlay url={overlay} bounds={cellBounds(cell)} opacity={0.75} />}
            {plot && <CircleMarker center={plot} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: '#ff8a3d', fillOpacity: 1 }} />}
            {plot && <Rectangle bounds={[[plot[0] - 15 / M, plot[1] - 15 / (M * Math.cos((plot[0] * Math.PI) / 180))], [plot[0] + 15 / M, plot[1] + 15 / (M * Math.cos((plot[0] * Math.PI) / 180))]]} pathOptions={{ color: '#ff8a3d', weight: 2, fill: false, dashArray: '4 3' }} />}
          </MapContainer>
          <div className="land-map-foot small muted">
            <label><input type="checkbox" checked={showAi} onChange={(e) => setShowAi(e.target.checked)} /> {t('land.map.aiLayer')}</label>
            <span className="land-legend"><i style={{ background: 'rgb(178,44,52)' }} />{t('land.map.low')}<i style={{ background: 'rgb(230,172,60)' }} /><i style={{ background: 'rgb(52,176,92)' }} />{t('land.map.high')}</span>
          </div>
          {!plot && <p className="center-msg small">{t('land.map.hint')}</p>}
        </section>

        <section className="panel land-report" aria-live="polite">
          {!plot && <p className="muted">{t('land.empty')}</p>}
          {outside && <p className="warn-text">{t('land.outside')}</p>}
          {plot && cell && (loading || !report) && <p className="muted">{t('common.loading')}</p>}
          {report && plot && (
            <>
              <div className="land-place">
                <h2>{placeName || t('land.unnamed')}</h2>
                {nearLine && <p className="small">{nearLine}</p>}
                <p className="small muted" dir="ltr">{plot[0].toFixed(5)}, {plot[1].toFixed(5)}</p>
              </div>

              <p className={`land-verdict ${verdict}`}><span className="ic" aria-hidden>{LEVEL_ICON[verdict]}</span>{t(`land.verdict.${verdict}`)}</p>

              <div className="land-score">
                <div className="land-dial" style={{ ['--p' as string]: report.score.percentile, ['--c' as string]: `rgb(${dial!.join(',')})` }}>
                  <b>{fmt(shownPct, 0)}</b><span>/100</span>
                </div>
                <div>
                  <p className="land-score-title">{t('land.ai.title')}</p>
                  <p className="small muted">{t('land.ai.meaning', { p: fmt(shownPct, 0) })}</p>
                </div>
              </div>

              <div className="land-why">
                <div>
                  <h3 className="small">{t('land.ai.up')}</h3>
                  <ul>{report.up.map((c) => <li key={c.feature.name}><span className="bar up" style={{ width: `${Math.min(100, c.points * 45)}%` }} />{featLabel(c.feature.name)}: <b>{valText(c.value, c.feature.unit)} {unitOf(c.feature.unit)}</b></li>)}</ul>
                  {!report.up.length && <p className="small muted">{t('land.ai.none')}</p>}
                </div>
                <div>
                  <h3 className="small">{t('land.ai.down')}</h3>
                  <ul>{report.down.map((c) => <li key={c.feature.name}><span className="bar down" style={{ width: `${Math.min(100, -c.points * 45)}%` }} />{featLabel(c.feature.name)}: <b>{valText(c.value, c.feature.unit)} {unitOf(c.feature.unit)}</b></li>)}</ul>
                  {!report.down.length && <p className="small muted">{t('land.ai.none')}</p>}
                </div>
              </div>

              <h3 className="land-sub">{t('land.checks.title')}</h3>
              <ul className="land-checks">
                {report.checks.map((c) => (
                  <li key={c.key} className={c.level}>
                    <span className="ic" aria-hidden>{LEVEL_ICON[c.level]}</span>
                    <span><b>{t(`land.checks.${c.key}`)}</b> {checkText(c)}</span>
                  </li>
                ))}
              </ul>
              <p className="small muted">{t('land.checks.note')}</p>

              <div className="land-actions no-print">
                <button type="button" className="btn primary" onClick={() => { setFly(true); setTimeout(() => droneBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}>{t('land.fly')}</button>
                <button type="button" className="btn ghost" onClick={() => window.print()}>{t('land.print')}</button>
                <button type="button" className="btn ghost" onClick={() => void navigator.clipboard?.writeText(window.location.href)}>{t('land.share')}</button>
              </div>

              <details className="land-model small">
                <summary>{t('land.model.title')}</summary>
                <p>{t('land.model.body', { auc: model ? fmt(model.validation.auc_gam_mean, 2) : '-', ref: model ? fmt(model.validation.auc_boosting_mean, 2) : '-', n: model ? fmt(model.validation.built_pixels, 0) : '-' })}</p>
                <p>{t('land.model.limits')}</p>
                <p className="muted">{t('land.model.sources')}</p>
              </details>
            </>
          )}
        </section>
      </div>

      {report && (
        <section className="panel land-ask no-print">
          <h2>{t('land.ask.title')}</h2>
          <p className="small muted">{t('land.ask.lead')}</p>
          <div className="land-chat">
            {chat.map((m, i) => <p key={i} className={`msg ${m.role}${m.err ? ' err' : ''}`} dir="auto">{m.text}</p>)}
            {asking && <p className="msg assistant muted">{t('land.ask.thinking')}</p>}
          </div>
          <div className="land-find">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void ask()} placeholder={t('land.ask.placeholder')} dir="auto" maxLength={600} />
            <button type="button" className="btn small primary" disabled={asking || !q.trim()} onClick={() => void ask()}>{t('land.ask.send')}</button>
          </div>
          <div className="land-chips">
            {['q1', 'q2', 'q3'].map((k) => <button key={k} type="button" className="chip" onClick={() => setQ(t(`land.ask.${k}`))}>{t(`land.ask.${k}`)}</button>)}
          </div>
          <p className="small muted">{t('land.ask.note')}</p>
        </section>
      )}

      {fly && cell && plotXZ && (
        <section className="panel land-drone no-print" ref={droneBox}>
          <div className="land-drone-bar">
            <h2>{t('land.drone.title')}</h2>
            <div className="land-drone-tools">
              <button type="button" className="btn primary small" onClick={startTour} disabled={!drone3d}>{t('land.drone.tour')}</button>
              <label className="small"><input type="checkbox" checked={showHouse} onChange={(e) => setShowHouse(e.target.checked)} /> {t('land.drone.house')}</label>
              <label className="small">{t('land.drone.turn')} <input type="range" min={0} max={90} value={houseDeg} onChange={(e) => setHouseDeg(Number(e.target.value))} /></label>
              <label className="small">{t('land.drone.sun')} <input type="range" min={6} max={18} step={0.5} value={hour} onChange={(e) => setHour(Number(e.target.value))} /> <span dir="ltr">{String(Math.floor(hour)).padStart(2, '0')}:{hour % 1 ? '30' : '00'}</span></label>
            </div>
          </div>
          {tourMsg && <p className="land-tour-msg">{tourMsg}</p>}
          <div className="land-drone-view">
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
                  lens="satellite"
                  body="mars"
                  wind={null}
                  draw={{ heights: data.hd, px: 256, resM: (cell.heightmap!.size_km * 1000) / 256 }}
                  layers={drone3d.layers}
                  buildings={drone3d.buildings}
                  start={{ x: plotXZ.x, z: plotXZ.z + 90 }}
                  house={showHouse ? { x: plotXZ.x, z: plotXZ.z, angle: (houseDeg * Math.PI) / 180 } : null}
                  onTelemetry={() => undefined}
                  onEvent={onEvent}
                />
              </SafeBox>
            ) : <p className="center-msg">{t('common.loading')}</p>}
          </div>
          <p className="small muted">{t('land.drone.note')}</p>
        </section>
      )}
    </div>
  );
}
