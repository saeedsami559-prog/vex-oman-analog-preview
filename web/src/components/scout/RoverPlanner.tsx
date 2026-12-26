import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { layerPixels } from '../../lib/mapLayers';
import { routeStats, safeRoute, straightRoute, type Px, type RouteStats } from '../../lib/rover';
import { emitVex } from '../../lib/vexBus';
import { HAZARD_DEG } from '../../lib/scout';

/**
 * Plan a rover traverse on the cell, like Perseverance's planners: tap waypoints on the hazard map, read the
 * route's length, steepest point and drive time, then ask for a safer route that avoids slopes over 25°.
 */
export default function RoverPlanner({ heights, slope, px, resM, layers }: {
  heights: Float32Array; slope: Float32Array; px: number; resM: number; layers?: { cover: Uint8Array; water: Uint8Array } | null;
}) {
  const { t, num } = useI18n();
  const cv = useRef<HTMLCanvasElement>(null);
  const [pts, setPts] = useState<Px[]>([]);
  const [safe, setSafe] = useState<Px[] | null | 'none'>(null);
  const base = useMemo(() => layerPixels('hazard', { heights, slope, n: px, res: resM, layers }), [heights, slope, px, resM, layers]);
  const straight = useMemo(() => (pts.length > 1 ? straightRoute(pts) : null), [pts]);
  const sStats = straight ? routeStats(straight, slope, px, resM) : null;
  const safeStats = safe && safe !== 'none' ? routeStats(safe, slope, px, resM) : null;

  useEffect(() => {
    const c = cv.current;
    if (!c || !base) return;
    const S = 4; // 4 screen pixels per heightmap pixel, sharp lines
    c.width = c.height = px * S;
    const g = c.getContext('2d')!;
    const img = new ImageData(px, px);
    img.data.set(base);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = px; tmp.getContext('2d')!.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(tmp, 0, 0, px * S, px * S);
    const path = (p: Px[], color: string, dash: number[]) => {
      g.strokeStyle = color; g.lineWidth = 3; g.setLineDash(dash); g.beginPath();
      p.forEach(([x, y], i) => (i ? g.lineTo((x + 0.5) * S, (y + 0.5) * S) : g.moveTo((x + 0.5) * S, (y + 0.5) * S)));
      g.stroke(); g.setLineDash([]);
    };
    if (straight) path(straight, '#ffffff', [8, 6]);
    if (safe && safe !== 'none') path(safe, '#22e07a', []);
    pts.forEach(([x, y], i) => {
      g.fillStyle = i === 0 ? '#22e07a' : i === pts.length - 1 ? '#ff8a3d' : '#ffffff';
      g.beginPath(); g.arc((x + 0.5) * S, (y + 0.5) * S, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0b0f17'; g.font = 'bold 9px system-ui'; g.textAlign = 'center'; g.fillText(String(i + 1), (x + 0.5) * S, (y + 0.5) * S + 3);
    });
  }, [base, px, pts, straight, safe]);

  const add = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const c = Math.min(px - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * px)));
    const w = Math.min(px - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * px)));
    if (pts.length >= 8) return;
    setPts((p) => [...p, [c, w]]);
    setSafe(null);
  };
  const findSafe = () => {
    const r = safeRoute(pts, slope, px);
    setSafe(r ?? 'none');
    if (r && sStats) {
      const st = routeStats(r, slope, px, resM);
      emitVex({ type: 'say', text: t('rv.say', { km: num(st.lengthM / 1000, 1), extra: num(Math.max(0, (st.lengthM - sStats.lengthM) / 1000), 1), max: num(st.maxSlope, 0), h: num(st.hours, 1) }) });
    } else if (!r) emitVex({ type: 'say', text: t('rv.none', { hz: HAZARD_DEG }) });
  };
  const row = (label: string, s: RouteStats, cls: string) => (
    <tr className={cls}><th>{label}</th><td>{num(s.lengthM / 1000, 2)} km</td><td>{num(s.maxSlope, 0)}°</td><td>{num(Math.round(s.hazardPct))}%</td><td>{num(s.hours, 1)} {t('rv.h')}</td></tr>
  );

  return (
    <section className="panel rover-plan" data-vex="rover">
      <h2>🛤️ {t('rv.title')}</h2>
      <p className="small">{t('rv.lead', { hz: HAZARD_DEG })}</p>
      <div className="rover-grid">
        <canvas ref={cv} className="rover-canvas" onClick={add} role="img" aria-label={t('rv.label')} />
        <div>
          <div className="land-actions">
            <button type="button" className="btn small primary" disabled={pts.length < 2} onClick={findSafe}>🧭 {t('rv.safer')}</button>
            <button type="button" className="btn small ghost" disabled={!pts.length} onClick={() => { setPts((p) => p.slice(0, -1)); setSafe(null); }}>↶ {t('rv.undo')}</button>
            <button type="button" className="btn small ghost" disabled={!pts.length} onClick={() => { setPts([]); setSafe(null); }}>{t('rv.clear')}</button>
          </div>
          {!sStats && <p className="small muted">{t('rv.hint')}</p>}
          {sStats && (
            <div className="table-wrap">
              <table className="table small">
                <thead><tr><th /><th>{t('rv.len')}</th><th>{t('rv.max')}</th><th>{t('rv.haz', { hz: HAZARD_DEG })}</th><th>{t('rv.time')}</th></tr></thead>
                <tbody>
                  {row(t('rv.straight'), sStats, sStats.hazardPct > 0 ? 'bad' : '')}
                  {safeStats && row(t('rv.safe'), safeStats, 'good')}
                </tbody>
              </table>
            </div>
          )}
          {safe === 'none' && <p className="small warn-text">{t('rv.none', { hz: HAZARD_DEG })}</p>}
          <p className="small muted">{t('rv.note')}</p>
        </div>
      </div>
    </section>
  );
}
