import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { losDemo } from '../../lib/viewshed';

/**
 * How we compute, by playing: move the tower height, the distance and a hill, and watch the line of sight clear
 * the ground or hit it. The same rule the tower page runs over the real NASADEM terrain.
 */
export default function LosExplainer() {
  const { t, num } = useI18n();
  const [h, setH] = useState(45);
  const [dist, setDist] = useState(20);
  const [hill, setHill] = useState(60);
  const [at, setAt] = useState(0.5);
  const r = useMemo(() => losDemo(h, dist, at, hill), [h, dist, at, hill]);
  const W = 340, H = 170, P = 8;
  const all = r.pts.flatMap((p) => [p.ground, p.sight]).concat(0, h);
  const lo = Math.min(...all) - 5, hi = Math.max(...all) + 10;
  const x = (d: number) => P + ((W - 2 * P) * d) / r.length;
  const y = (v: number) => H - P - ((H - 2 * P) * (v - lo)) / (hi - lo);
  const ground = `M${x(0)} ${H} ` + r.pts.map((p) => `L${x(p.d).toFixed(1)} ${y(p.ground).toFixed(1)}`).join(' ') + ` L${x(r.length)} ${H} Z`;
  const flat = r.pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)} ${y(p.flat).toFixed(1)}`).join(' ');
  const first = r.pts[0], last = r.pts[r.pts.length - 1];
  const verdict = r.blockedAt == null ? t('lx.clear') : r.byHill ? t('lx.hill', { km: num(r.blockedAt / 1000, 1) }) : t('lx.curve');
  const slider = (label: string, v: number, set: (n: number) => void, min: number, max: number, step: number, unit: string) => (
    <label className="lx-slider small">{label}<input type="range" min={min} max={max} step={step} value={v} onChange={(e) => set(Number(e.target.value))} /><b>{num(v, step < 1 ? 1 : 0)} {unit}</b></label>
  );
  return (
    <div className="los-explainer" data-vex="explainer">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('lx.label')}>
        <path d={ground} fill="rgba(180,140,90,0.6)" stroke="rgb(180,140,90)" />
        <path d={flat} fill="none" stroke="var(--muted)" strokeDasharray="3 4" />
        <line x1={x(0)} y1={y(first.sight)} x2={x(last.d)} y2={y(last.sight)} stroke={r.blockedAt == null ? '#22c55e' : '#ef4444'} strokeWidth="2.5" />
        <line x1={x(0)} y1={y(0)} x2={x(0)} y2={y(h)} stroke="var(--text)" strokeWidth="3" />
        <text x={x(0) + 4} y={y(h) - 4} fontSize="11" fill="var(--text)">📡 {num(h)} m</text>
        <text x={x(last.d) - 2} y={y(last.sight) - 6} fontSize="12" textAnchor="end">🧍</text>
        {r.blockedAt != null && <circle cx={x(r.blockedAt)} cy={y(r.pts.find((p) => p.d >= r.blockedAt!)!.ground)} r="5" fill="#ef4444" />}
      </svg>
      <p className={`small ${r.blockedAt == null ? 'ok-text' : 'warn-text'}`}><b>{verdict}</b></p>
      <div className="lx-grid">
        {slider(t('lx.tower'), h, setH, 10, 120, 5, t('land.unit.m'))}
        {slider(t('lx.dist'), dist, setDist, 2, 60, 1, t('land.unit.km'))}
        {slider(t('lx.hillH'), hill, setHill, 0, 300, 10, t('land.unit.m'))}
        {slider(t('lx.hillAt'), Math.round(at * 100), (v) => setAt(v / 100), 10, 90, 5, '%')}
      </div>
      <ul className="small lx-facts">
        <li>{t('lx.drop', { km: num(dist), m: num(r.curveDropM, 1) })}</li>
        <li>{t('lx.horizon', { h: num(h), km: num(r.horizonKm, 1) })}</li>
        <li className="muted">{t('lx.how')}</li>
      </ul>
    </div>
  );
}
