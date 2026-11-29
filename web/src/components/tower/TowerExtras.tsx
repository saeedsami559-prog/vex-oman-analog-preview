import { useI18n } from '../../i18n';

/** Places to try a tower. Only the places are chosen; the coverage is computed when you open one. */
export const TOWER_EXAMPLES: { lat: number; lon: number; en: string; ar: string }[] = [
  { lat: 23.6, lon: 58.45, en: 'Muscat, above the city', ar: 'مسقط، فوق المدينة' },
  { lat: 23.392, lon: 57.43, en: 'Rustaq valley', ar: 'وادي الرستاق' },
  { lat: 22.93, lon: 57.53, en: 'Nizwa', ar: 'نزوى' },
  { lat: 23.226, lon: 56.515, en: 'Ibri', ar: 'عبري' },
];

/** The start of "Tower siting": the steps, and places to try. */
export function TowerStart({ onPick }: { onPick: (lat: number, lon: number) => void }) {
  const { t, lang } = useI18n();
  return (
    <div className="land-start">
      <ol className="ls-steps">
        <li><span aria-hidden="true">📡</span><b>{t('ts.s1')}</b><small>{t('ts.s1d')}</small></li>
        <li><span aria-hidden="true">🔍</span><b>{t('ts.s2')}</b><small>{t('ts.s2d')}</small></li>
        <li><span aria-hidden="true">🗺️</span><b>{t('ts.s3')}</b><small>{t('ts.s3d')}</small></li>
      </ol>
      <h3 className="small">{t('ts.examples')}</h3>
      <div className="ls-cards">
        {TOWER_EXAMPLES.map((e) => (
          <button key={`${e.lat},${e.lon}`} type="button" className="ls-card" onClick={() => onPick(e.lat, e.lon)}>
            <b>{lang === 'ar' ? e.ar : e.en}</b><small className="muted">{t('ts.tryHere')}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/** How the share of buildings in sight grows with the tower's height. */
export function HeightCurve({ curve, current, onPick }: { curve: { h: number; share: number }[]; current: number; onPick: (h: number) => void }) {
  const { t, num } = useI18n();
  const W = 300, H = 140, P = 28;
  const maxH = Math.max(...curve.map((c) => c.h));
  const x = (h: number) => P + ((W - P - 24) * h) / maxH;
  const y = (s: number) => H - P - (H - P - 10) * s;
  const d = curve.map((c, i) => `${i ? 'L' : 'M'}${x(c.h).toFixed(1)} ${y(c.share).toFixed(1)}`).join(' ');
  return (
    <figure className="tw-curve" data-vex="tower-curve">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('tc.label')}>
        {[0, 0.5, 1].map((s) => <g key={s}><line x1={P} x2={W - 10} y1={y(s)} y2={y(s)} stroke="var(--border)" /><text x={P - 4} y={y(s) + 3} textAnchor="end" fontSize="9" fill="var(--muted)">{num(s * 100)}%</text></g>)}
        <path d={d} fill="none" stroke="var(--accent-2)" strokeWidth="2.5" />
        {curve.map((c) => (
          <g key={c.h} className="tc-pt" onClick={() => onPick(c.h)} style={{ cursor: 'pointer' }}>
            <circle cx={x(c.h)} cy={y(c.share)} r={c.h === current ? 6 : 4} fill={c.h === current ? 'var(--accent)' : 'var(--accent-2)'} />
            <text x={x(c.h)} y={H - P + 14} textAnchor="middle" fontSize="9" fill="var(--muted)">{num(c.h)} m</text>
            <text x={x(c.h)} y={y(c.share) - 8} textAnchor="middle" fontSize="9" fill="var(--text)">{num(Math.round(c.share * 100))}%</text>
          </g>
        ))}
      </svg>
      <figcaption className="small muted">{t('tc.caption')}</figcaption>
    </figure>
  );
}

/** The ground between the tower and a place, the Earth's curve included, and the line of sight over it. */
export function ProfileChart({ p, name }: { p: { pts: { d: number; ground: number; sight: number }[]; length: number; blockedAt: number | null }; name: string }) {
  const { t, num } = useI18n();
  const W = 320, H = 130, P = 6;
  const all = p.pts.flatMap((q) => [q.ground, q.sight]);
  const lo = Math.min(...all), hi = Math.max(...all);
  const x = (d: number) => P + ((W - 2 * P) * d) / Math.max(1, p.length);
  const y = (v: number) => H - P - ((H - 2 * P) * (v - lo)) / Math.max(1, hi - lo);
  const ground = `M${x(0)} ${H - P} ` + p.pts.map((q) => `L${x(q.d).toFixed(1)} ${y(q.ground).toFixed(1)}`).join(' ') + ` L${x(p.length)} ${H - P} Z`;
  const first = p.pts[0], last = p.pts[p.pts.length - 1];
  return (
    <figure className="tw-profile">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('tp.label', { name })}>
        <path d={ground} fill="rgba(180,140,90,0.55)" stroke="rgb(180,140,90)" />
        <line x1={x(0)} y1={y(first.sight)} x2={x(last.d)} y2={y(last.sight)} stroke={p.blockedAt == null ? '#22c55e' : '#ef4444'} strokeWidth="2" strokeDasharray="5 4" />
        {p.blockedAt != null && <circle cx={x(p.blockedAt)} cy={y(p.pts.find((q) => q.d >= p.blockedAt!)!.ground)} r="5" fill="#ef4444" />}
        <text x={x(0) + 2} y={y(first.sight) - 4} fontSize="9" fill="var(--text)">📡</text>
        <text x={x(last.d) - 2} y={y(last.sight) - 4} textAnchor="end" fontSize="9" fill="var(--text)">{name}</text>
      </svg>
      <figcaption className="small">
        {p.blockedAt == null ? t('tp.clear', { name, km: num(p.length / 1000, 1) }) : t('tp.blocked', { name, km: num(p.length / 1000, 1), at: num(p.blockedAt / 1000, 1) })}
        <span className="muted"> {t('tp.note')}</span>
      </figcaption>
    </figure>
  );
}
