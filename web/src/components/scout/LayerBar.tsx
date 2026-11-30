import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { layerPixels, MAP_LAYERS, type LayerInput, type MapLayer } from '../../lib/mapLayers';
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
