import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, ImageOverlay, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useSearchParams } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { loadBuildings, loadHeightmap, slopeField, useCellLayers, useScoutGrid, type ScoutCell } from '../../lib/scout';
import { usePlaces } from '../../lib/places';
import { cellAt, landChecks, loadLandCell, locate, plotFeatures, pointsOfInterest, wadiDistance, type Check } from '../../lib/land';
import { parseLocation } from '../../lib/geoParse';
import { horizonKm, shareInSight, type ViewshedInput } from '../../lib/viewshed';
import { emitVex, useVexPage } from '../../lib/vexBus';
import DroneView, { type DroneEvent, type DroneHandle, type Telemetry } from '../scout/DroneView';
import DroneControls, { DroneHud } from '../scout/DroneControls';
import { towerTour } from '../../lib/tours';
import SafeBox from '../common/SafeBox';
import { cellBounds } from '../land/LandCheck';
import OmanGrid, { gridColor, ZoomToCell } from '../land/OmanGrid';
import OmanRadar from '../scout/OmanRadar';
import { describePlace } from '../../lib/places';
import { loadBuildingsIndex, type BuildingsIndex } from '../../lib/scout';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const HEIGHTS = [30, 45, 60];
const TARGET_H = 2;
const LEVEL_ICON: Record<Check['level'], string> = { ok: '✓', warn: '!', bad: '✕' };

function Picker({ onPick }: { onPick: (lat: number, lon: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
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

interface Hm { id: string; heights: Float32Array; px: number; resM: number; slope: Float32Array; buildings: Float32Array | null }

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
  const drone = useRef<DroneHandle>(null);
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [touring, setTouring] = useState(false);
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

  // terrain and buildings of the cell
  useEffect(() => {
    if (!cell?.heightmap || hm?.id === cell.id) return;
    let alive = true;
    const resM = cell.heightmap.res_m;
    void Promise.all([loadHeightmap(cell), loadBuildings(cell).catch(() => null)]).then(([{ heights, px }, bld]) => {
      if (alive) setHm({ id: cell.id, heights, px, resM, slope: slopeField(heights, px, resM), buildings: bld });
    });
    return () => { alive = false; };
  }, [cell, hm]);

  const xz = useMemo(() => (cell && site ? locate(cell, site[0], site[1]) : null), [cell, site]);
  const key = site && cell ? `${cell.id}|${site.join(',')}|${h}` : '';

  // the viewshed, in a Web Worker so the page stays smooth
  useEffect(() => {
    if (!hm || !cell || !xz || hm.id !== cell.id || mask?.key === key) return;
    const size = cell.heightmap!.size_km * 1000;
    const res = size / hm.px;
    const input: ViewshedInput & { id: number } = {
      id: ++job.current, heights: hm.heights, n: hm.px, res,
      col: (xz.x + size / 2) / res - 0.5, row: (xz.z + size / 2) / res - 0.5, towerH: h, targetH: TARGET_H,
    };
    if (!worker.current) worker.current = new Worker(new URL('./towerWorker.ts', import.meta.url), { type: 'module' });
    const w = worker.current;
    setBusy(true);
    w.onmessage = (e: MessageEvent<{ id: number; mask: Uint8Array }>) => {
      if (e.data.id !== job.current) return;
      setMask({ data: e.data.mask, n: hm.px, key });
      setBusy(false);
    };
    w.postMessage(input);
  }, [hm, cell, xz, h, key, mask]);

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

  const stats = useMemo(() => {
    if (!mask || mask.key !== key || !cell || !hm) return null;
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
  }, [mask, key, cell, hm, places, lang]);

  const reported = useRef('');
  useEffect(() => {
    if (!stats || reported.current === key || !stats.bld.total) return;
    reported.current = key;
    emitVex({ type: 'progress', ev: { type: 'tower', bldPct: Math.round((stats.bld.seen / stats.bld.total) * 100) } });
  }, [stats, key]);
  const overlay = useMemo(() => (mask && mask.key === key ? maskUrl(mask.data, mask.n) : null), [mask, key]);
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
    if (!stats || !checks || presented.current === key) return;
    presented.current = key;
    const id = window.setTimeout(presentTower, 900);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, checks, key]);
  const droneMask = useMemo(() => (mask && mask.key === key ? { data: mask.data, n: mask.n } : null), [mask, key]);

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
            {HEIGHTS.map((x) => <button key={x} type="button" className={h === x ? 'active' : ''} onClick={() => { setH(x); if (site) setParams({ tab: 'tower', lat: site[0].toFixed(5), lon: site[1].toFixed(5), h: String(x) }, { replace: true }); }}>{num(x)} {t('land.unit.m')}</button>)}
          </div>
          {msg && <p className="small warn-text" role="status">{msg}</p>}
          <MapContainer center={site ?? [23.3, 57.6]} zoom={site ? 11 : 7} minZoom={5} maxZoom={17} scrollWheelZoom className="land-leaflet">
            <TileLayer url={ESRI} attribution="Imagery © Esri, Maxar, Earthstar Geographics" maxZoom={18} />
            {grid && <OmanGrid cells={grid.cells} cellDeg={grid.method.cell_deg} valueOf={bldOf} label={t('grid.bldLabel')} places={places} />}
            {grid && <ZoomToCell cell={radarCell} cellDeg={grid.method.cell_deg} />}
            <Picker onPick={pick} />
            <FlyTo to={site} />
            {overlay && cell && <ImageOverlay url={overlay} bounds={cellBounds(cell)} opacity={0.8} />}
            {site && <CircleMarker center={site} radius={8} interactive={false} pathOptions={{ color: '#fff', weight: 2, fillColor: '#e5484d', fillOpacity: 1 }} />}
          </MapContainer>
          <p className="small muted grid-legend"><span className="grid-ramp" aria-hidden="true" /> {t('grid.bldLegend')}</p>
          <p className="small muted">{t('tw.mapHint')}</p>
        </section>

        <aside className="panel lc-report tw-report" data-vex="tower-report" aria-live="polite">
          {!site && <p className="muted">{t('tw.empty')}</p>}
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
              <p className="small note">{t('tw.label')}</p>
              <div className="land-actions no-print">
                <button type="button" className="btn ghost" onClick={presentTower}>{t('lc.present')}</button>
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
                lens="satellite"
                body="mars"
                wind={null}
                buildings={hm.buildings}
                start={{ x: tower.x, z: tower.z + 500 }}
                tower={tower}
                mask={droneMask}
                hour={16}
                onTelemetry={(x) => { setTel(x); if (!x.auto && touring) setTouring(false); }}
                onEvent={onEvent}
              />
            </SafeBox>
          </div>
          <DroneControls drone={drone} tel={tel} onTour={startTour} touring={touring} />
          <p className="small muted">{t('tw.droneNote')}</p>
        </section>
      )}
    </div>
  );
}
