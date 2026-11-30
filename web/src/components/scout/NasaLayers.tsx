import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pane, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useI18n } from '../../i18n';
import { imergPixel, isoDay, lastRain, LAYERS, PAST_YEARS, tileUrl, type NasaMode } from '../../lib/nasaGibs';
import { emitVex } from '../../lib/vexBus';

export interface NasaState { mode: NasaMode; day: string; year: number; swipe: number }
const MODES: NasaMode[] = ['off', 'today', 'rain', 'lights', 'past'];
export const modeFrom = (q: string | null): NasaMode | null => (q && (MODES as string[]).includes(q) ? (q as NasaMode) : null);
/** The starting state; `?nasa=past` (or today, rain, lights) opens a layer straight away. */
export const nasaInitial = (): NasaState => {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '').get('nasa') as NasaMode | null;
  return { mode: q && MODES.includes(q) ? q : 'off', day: isoDay(1), year: 1990, swipe: 50 };
};

/** Clip the Landsat pane to the left of the divider, kept right while the map pans and zooms. */
function PastClip({ swipe, onSwipe, left, right }: { swipe: number; onSwipe: (v: number) => void; left: string; right: string }) {
  const map = useMap();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const drag = useRef(false);
  useEffect(() => {
    const clip = () => {
      const pane = map.getPane('nasa-past');
      if (!pane) return;
      const size = map.getSize();
      const nw = map.containerPointToLayerPoint([0, 0]);
      const se = map.containerPointToLayerPoint(size);
      const cut = map.containerPointToLayerPoint([(size.x * swipe) / 100, 0]).x;
      pane.style.clip = `rect(${nw.y}px, ${cut}px, ${se.y}px, ${nw.x}px)`;
    };
    clip();
    map.on('move zoom resize viewreset', clip);
    return () => { map.off('move zoom resize viewreset', clip); };
  }, [map, swipe]);
  useEffect(() => {
    const el = L.DomUtil.create('div', 'tm-line-host', map.getContainer());
    L.DomEvent.disableClickPropagation(el);
    setHost(el);
    return () => { el.remove(); };
  }, [map]);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!drag.current) return;
      const r = map.getContainer().getBoundingClientRect();
      onSwipe(Math.min(98, Math.max(2, ((e.clientX - r.left) / r.width) * 100)));
    };
    const up = () => { drag.current = false; map.dragging.enable(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [map, onSwipe]);
  if (!host) return null;
  return createPortal(
    <div className="tm-line" style={{ left: `${swipe}%` }} onPointerDown={(e) => { e.stopPropagation(); drag.current = true; map.dragging.disable(); }}>
      <span className="tm-tag tm-l">{left}</span><span className="tm-handle" aria-hidden="true">⇆</span><span className="tm-tag tm-r">{right}</span>
    </div>,
    host,
  );
}

/** The NASA layer on a Leaflet map (place inside MapContainer). */
export function NasaMapLayers({ s, onSwipe }: { s: NasaState; onSwipe: (v: number) => void }) {
  const { t } = useI18n();
  const map = useMap();
  // each layer reads best at its own scale: MODIS 250 m, night lights 500 m, IMERG ~10 km, Landsat 30 m
  useEffect(() => {
    const want = { off: 99, today: 10, lights: 9, rain: 7, past: 14 }[s.mode];
    if (map.getZoom() > want) map.setZoom(want);
  }, [s.mode, map]);
  if (s.mode === 'off') return null;
  if (s.mode === 'past') {
    const l = LAYERS.past;
    return (
      <>
        <Pane name="nasa-past" style={{ zIndex: 260 }}>
          <TileLayer key={s.year} url={tileUrl(l, `${s.year}-12-01`)} maxNativeZoom={l.maxNative} maxZoom={19} attribution={l.credit} />
        </Pane>
        <PastClip swipe={s.swipe} onSwipe={onSwipe} left={`Landsat ${s.year}`} right={t('nasa.nowTag')} />
      </>
    );
  }
  const l = LAYERS[s.mode];
  const time = s.mode === 'lights' ? '2016-01-01' : s.day;
  return <TileLayer key={`${s.mode}-${time}`} url={tileUrl(l, time)} maxNativeZoom={l.maxNative} maxZoom={19} opacity={s.mode === 'rain' ? 0.9 : 1} zIndex={5} attribution={l.credit} />;
}

const shift = (day: string, d: number) => {
  const t = new Date(`${day}T12:00:00Z`).getTime() + d * 86400000;
  return new Date(t).toISOString().slice(0, 10);
};

/** The NASA bar under a map: live layers, the date, the time machine, and "when did it last rain here?". */
export function NasaBar({ s, set, at }: { s: NasaState; set: (s: NasaState) => void; at: [number, number] | null }) {
  const { t, num } = useI18n();
  const [rain, setRain] = useState<{ busy: boolean; text: string | null }>({ busy: false, text: null });
  const max = isoDay(1);
  const findRain = async () => {
    if (!at) return;
    setRain({ busy: true, text: null });
    const r = await lastRain(at[0], at[1], imergPixel, 60);
    const text = r ? t('nasa.rainFound', { day: r.day, n: num(r.daysAgo), mmh: num(r.mmh, 1) }) : t('nasa.rainNone', { n: num(60) });
    setRain({ busy: false, text });
    if (r) set({ ...s, mode: 'rain', day: r.day });
    emitVex({ type: 'say', text });
  };
  return (
    <div className="nasa-bar no-print" data-vex="nasa">
      <div className="lens-row seg-lens" role="group" aria-label={t('nasa.title')}>
        <span className="deck-label" aria-hidden="true">🛰️</span>
        {MODES.map((m) => (
          <button key={m} type="button" className={`btn small ${s.mode === m ? 'primary' : 'ghost'}`} aria-pressed={s.mode === m} onClick={() => set({ ...s, mode: m })}>{t(`nasa.${m}`)}</button>
        ))}
      </div>
      {(s.mode === 'today' || s.mode === 'rain') && (
        <div className="nasa-date small">
          <button type="button" className="btn tiny ghost" onClick={() => set({ ...s, day: shift(s.day, -1) })} aria-label={t('nasa.prev')}>◀</button>
          <input type="date" value={s.day} min="2000-06-01" max={max} onChange={(e) => e.target.value && set({ ...s, day: e.target.value })} dir="ltr" />
          <button type="button" className="btn tiny ghost" disabled={s.day >= max} onClick={() => set({ ...s, day: shift(s.day, 1) })} aria-label={t('nasa.next')}>▶</button>
          {s.mode === 'rain' && <button type="button" className="btn tiny" disabled={!at || rain.busy} onClick={() => void findRain()}>🔎 {rain.busy ? t('nasa.rainBusy') : t('nasa.rainFind')}</button>}
        </div>
      )}
      {s.mode === 'past' && (
        <div className="nasa-date small">
          <span>{t('nasa.year')}</span>
          {PAST_YEARS.map((y) => <button key={y} type="button" className={`btn tiny ${s.year === y ? 'primary' : 'ghost'}`} onClick={() => set({ ...s, year: y })}>{y}</button>)}
          <input type="range" min={2} max={98} value={s.swipe} onChange={(e) => set({ ...s, swipe: Number(e.target.value) })} aria-label={t('nasa.swipe')} className="tm-range" />
        </div>
      )}
      {s.mode !== 'off' && (
        <p className="small muted">
          {s.mode === 'rain' && <><span className="rain-ramp" aria-hidden="true" /> 0.1 → 50 {t('nasa.mmh')} · </>}
          {t(`nasa.${s.mode}Note`, { year: s.year })} <span className="nasa-credit">{LAYERS[s.mode].credit}</span>
        </p>
      )}
      {rain.text && s.mode === 'rain' && <p className="small note" role="status">{rain.text}</p>}
    </div>
  );
}
