import { useMemo } from 'react';
import { useMapEvents } from 'react-leaflet';
import { useI18n } from '../../i18n';
import { layerPixels, MAP_LAYERS, type LayerInput, type MapLayer, type Probe } from '../../lib/mapLayers';
import { HAZARD_DEG, SAFE_DEG, WORLDCOVER } from '../../lib/scout';
import { COVER_RGB } from './DroneView';
import Icon from './Icon';

/** The chosen layer of a cell as an image for a Leaflet overlay (row 0 = north), or null for the satellite base. */
export function useLayerUrl(kind: MapLayer, d: Omit<LayerInput, 'coverRgb'> | null): string | null {
  return useMemo(() => {
    if (!d) return null;
    const px = layerPixels(kind, { ...d, coverRgb: COVER_RGB });
    if (!px) return null;
    const c = document.createElement('canvas');
    c.width = c.height = d.n;
    const g = c.getContext('2d');
    if (!g) return null;
    const img = g.createImageData(d.n, d.n);
    img.data.set(px);
    g.putImageData(img, 0, 0);
    return c.toDataURL();
  }, [kind, d]);
}

/**
 * Layers as in VEX Scout, for the land and tower maps and their drones: satellite, terrain, hazard, slope and
 * ground cover, with a key for each. `extra` holds the page's own overlays (the tower's coverage, the AI layer).
 */
export function LayerBar({ value, onChange, hasCover, extra }: { value: MapLayer; onChange: (l: MapLayer) => void; hasCover: boolean; extra?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="layer-bar no-print" data-vex="layers">
      <div className="lens-row seg-lens" role="group" aria-label={t('scout.lens')}>
        <span className="deck-label"><Icon name="layers" size={16} /></span>
        {MAP_LAYERS.map((l) => (
          <button key={l} type="button" className={`btn small ${value === l ? 'primary' : 'ghost'} ${l === 'hazard' ? 'hz' : ''}`} onClick={() => onChange(l)} disabled={l === 'cover' && !hasCover} aria-pressed={value === l}>
            {t(`scout.lens_${l}`)}
          </button>
        ))}
      </div>
      {extra}
      <LayerKey kind={value} />
    </div>
  );
}

export function LayerKey({ kind }: { kind: MapLayer }) {
  const { t } = useI18n();
  if (kind === 'slope') return <p className="small slope-key"><i className="k pass" /> &lt; {SAFE_DEG}° · <i className="k warn" /> {SAFE_DEG}–{HAZARD_DEG}° · <i className="k fail" /> &gt; {HAZARD_DEG}° <span className="muted">{t('ml.slopeKey')}</span></p>;
  if (kind === 'hazard') return (
    <p className="small slope-key hazard-key">
      <i className="k safest" /> {t('scout.hz_safest')} · <i className="k pass" /> {t('scout.hz_safe')} · <i className="k warn" /> {t('scout.hz_caution')} · <i className="k fail" /> {t('scout.hz_hazard')} · <i className="k flood" /> {t('ml.wadi')}
      <br /><span className="muted">{t('scout.hzNote')}</span>
    </p>
  );
  if (kind === 'cover') return (
    <p className="small slope-key cover-key">
      {[60, 20, 30, 10, 40, 50, 80, 95].map((c) => (
        <span key={c}><i className="k" style={{ background: `rgb(${COVER_RGB[c].map((v) => Math.round(v * 255)).join(',')})` }} /> {t(`scout.lc_${WORLDCOVER[c].key}`)} </span>
      ))}
    </p>
  );
  if (kind === 'relief') return <p className="small slope-key"><span className="relief-ramp" aria-hidden="true" /> {t('ml.reliefKey')}</p>;
  return null;
}

/** Map clicks: place the plot or tower, or, in inspect mode, read the point. */
export function MapClick({ inspect, onPick, onProbe }: { inspect: boolean; onPick: (lat: number, lon: number) => void; onProbe: (lat: number, lon: number) => void }) {
  useMapEvents({ click: (e) => (inspect ? onProbe : onPick)(e.latlng.lat, e.latlng.lng) });
  return null;
}

export function InspectToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className={`btn small ${on ? 'primary' : 'ghost'}`} aria-pressed={on} onClick={() => onChange(!on)}>
      🔎 {on ? t('ip.on') : t('ip.inspect')}
    </button>
  );
}

/** What the data says at the inspected point. */
export function ProbeCard({ p, lat, lon, onClose, children }: { p: Probe; lat: number; lon: number; onClose: () => void; children?: React.ReactNode }) {
  const { t, num } = useI18n();
  const wc = p.cover != null ? WORLDCOVER[p.cover] : null;
  return (
    <div className="probe-card" role="status" data-vex="probe">
      <div className="probe-head"><b>🔎 {t('ip.title')}</b><small className="muted" dir="ltr">{lat.toFixed(4)}, {lon.toFixed(4)}</small>
        <button type="button" className="btn tiny ghost" onClick={onClose} aria-label={t('ip.close')}>✕</button></div>
      <dl>
        <div><dt>{t('ip.elev')}</dt><dd>{num(Math.round(p.elev))} {t('land.unit.m')}</dd></div>
        <div><dt>{t('ip.slope')}</dt><dd>{num(p.slope, 1)}°</dd></div>
        <div><dt>{t('ip.ground')}</dt><dd><i className={`k ${{ safest: 'safest', safe: 'pass', caution: 'warn', hazard: 'fail' }[p.level]}`} /> {t(`scout.hz_${p.level}`)}</dd></div>
        {wc && <div><dt>{t('ip.cover')}</dt><dd>{t(`scout.lc_${wc.key}`)}</dd></div>}
        {p.water != null && <div><dt>{t('ip.water')}</dt><dd>{p.water > 0 ? t('ip.waterPct', { pct: num(p.water) }) : t('ip.waterNone')}</dd></div>}
      </dl>
      {children}
      <p className="small muted">{t('ip.note')}</p>
    </div>
  );
}
