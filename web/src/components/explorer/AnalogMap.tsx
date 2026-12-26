import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { mds2d, pairwiseSimilarity } from '../../lib/analysis';
import { useDataset } from '../../lib/data';
import type { Site } from '../../types';
import { photoLocal, SITE_PHOTOS } from '../../lib/photos';

/** The picture shown in a point: the site's NASA photo if we have one, else its own terrain relief; none for the Moon pole. */
const thumbOf = (s: Site, layers: Set<string>) =>
  SITE_PHOTOS[s.id] ? photoLocal(s.id) : layers.has(s.id) ? `${import.meta.env.BASE_URL}layers/${s.id}/elevation.png` : null;
const R = 24;

const W = 820;
const H = 540;
const PAD = 80;

/** 2-D "analog map": sites placed so that distance ≈ 1 − similarity (default weights). */
export default function AnalogMap({ onOpen }: { onOpen: (site: Site) => void }) {
  const { t, loc, num } = useI18n();
  const data = useDataset();
  const { sites, sim, pts } = useMemo(() => {
    const p = pairwiseSimilarity(data);
    return { ...p, pts: mds2d(p.sim) };
  }, [data]);
  const [hover, setHover] = useState<number | null>(null);
  // sites with a terrain-relief image (web/public/layers/<id>/elevation.png)
  const layerIds = useMemo(() => new Set(sites.filter((x) => x.body !== 'moon').map((x) => x.id)), [sites]);
  // each Omani site's closest Mars or Moon target: always drawn, so the picture says something without hovering
  const best = useMemo(() => sites.map((a, i) => {
    if (a.body !== 'earth') return null;
    let j = -1;
    sites.forEach((b, k) => { if (b.body !== 'earth' && (j < 0 || sim[i][k] > sim[i][j])) j = k; });
    return j < 0 ? null : { i, j, s: sim[i][j] };
  }).filter((x): x is { i: number; j: number; s: number } => x != null), [sites, sim]);

  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  // One scale for both axes (distances must stay true), as large as the frame allows.
  const scale = Math.min((W - 2 * PAD) / (Math.max(...xs) - Math.min(...xs) || 1), (H - 2 * PAD) / (Math.max(...ys) - Math.min(...ys) || 1));
  const px = (i: number) => W / 2 + (pts[i].x - cx) * scale;
  const py = (i: number) => H / 2 - (pts[i].y - cy) * scale;
  // lines too short to carry their score: the score is added to the Omani site's name
  const shortBest = new Map(best.filter(({ i, j }) => Math.hypot(px(j) - px(i), py(j) - py(i)) < R * 5.5).map((b) => [b.i, b.s]));
  // Simple label placement: above the point, or below if it would overlap a label already placed.
  const labelDy = (() => {
    const placed: { x: number; y: number; w: number }[] = [];
    return sites.map((s, i) => {
      const w = Math.min(loc(s.name).replace(/\s*\(.*\)$/, '').length, 28) * 6.6;
      for (const dy of [R + 16, -R - 8, R + 32, -R - 24]) {
        const box = { x: px(i), y: py(i) + dy, w };
        if (!placed.some((p) => Math.abs(p.x - box.x) < (p.w + box.w) / 2 && Math.abs(p.y - box.y) < 15)) {
          placed.push(box);
          return dy;
        }
      }
      return R + 16;
    });
  })();

  // For the hovered site: its three most similar other sites.
  const near =
    hover === null
      ? []
      : sim[hover]
          .map((s, j) => ({ j, s }))
          .filter((x) => x.j !== hover)
          .sort((a, b) => b.s - a.s)
          .slice(0, 3);

  return (
    <div className="analog-map">
      <div className="finder-head">
        <h2>{t('explorer.mapTitle')}</h2>
        <p className="muted">{t('explorer.mapIntro')}</p>
      </div>
      <div className="analog-map-body">
        <div className="panel analog-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('explorer.mapTitle')} style={{ direction: 'ltr' }}>
            <defs>
              <clipPath id="am-clip"><circle r={R} /></clipPath>
              <radialGradient id="am-glow-earth"><stop offset="0" stopColor="var(--earth)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--earth)" stopOpacity="0" /></radialGradient>
              <radialGradient id="am-glow-mars"><stop offset="0" stopColor="var(--mars)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--mars)" stopOpacity="0" /></radialGradient>
              <radialGradient id="am-glow-moon"><stop offset="0" stopColor="var(--moon)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--moon)" stopOpacity="0" /></radialGradient>
            </defs>
            {/* similarity rings around the centre: decoration only, distances are what matter */}
            {[1, 2, 3].map((k) => <circle key={k} cx={W / 2} cy={H / 2} r={k * 85} className="am-ring" />)}
            {sites.map((s, i) => <circle key={`g${s.id}`} cx={px(i)} cy={py(i)} r={R * 3.2} fill={`url(#am-glow-${s.body})`} />)}
            {best.map(({ i, j }) => (
              <g key={`b${i}`} className="am-best">
                <line x1={px(i)} y1={py(i)} x2={px(j)} y2={py(j)} />
              </g>
            ))}
            {near.map(({ j, s }) => (
              <line key={j} x1={px(hover!)} y1={py(hover!)} x2={px(j)} y2={py(j)} className="am-link" style={{ opacity: 0.3 + 0.6 * s }} />
            ))}
            {sites.map((s, i) => (
              <g
                key={s.id}
                className={`am-pt ${s.body}${hover === i ? ' hot' : ''}`}
                transform={`translate(${px(i)},${py(i)})`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => onOpen(s)}
                tabIndex={0}
                role="button"
                aria-label={loc(s.name)}
              >
                <circle r={R + 3} className="am-ring-body" />
                {thumbOf(s, layerIds) ? (
                  <image href={thumbOf(s, layerIds)!} x={-R} y={-R} width={R * 2} height={R * 2} preserveAspectRatio="xMidYMid slice" clipPath="url(#am-clip)" />
                ) : (
                  <text className="am-icon" y={8} textAnchor="middle">{s.body === 'moon' ? '🌙' : '•'}</text>
                )}
                <text y={labelDy[i]} textAnchor="middle">
                  {loc(s.name).replace(/\s*\(.*\)$/, '')}
                </text>
                {shortBest.has(i) && <text className="am-score-in" y={labelDy[i] + (labelDy[i] > 0 ? 15 : -15)} textAnchor="middle">{num(shortBest.get(i)! * 100)}%</text>}
              </g>
            ))}
            {/* scores on top of the pictures, in a pill on the line; a short line's score goes into the site's name instead */}
            {best.filter((b) => !shortBest.has(b.i)).map(({ i, j, s }) => {
              const x = (px(i) + px(j)) / 2, y = (py(i) + py(j)) / 2;
              return (
                <g key={`s${i}`} className="am-score" transform={`translate(${x},${y})`}>
                  <rect x={-19} y={-10} width={38} height={19} rx={9.5} />
                  <text y={4} textAnchor="middle">{num(s * 100)}%</text>
                </g>
              );
            })}
          </svg>
          <p className="muted small">{t('explorer.mapAxes')}</p>
        </div>
        <div className="panel analog-side">
          <ul className="am-legend">
            {(['earth', 'mars', 'moon'] as const).map((b) => (
              <li key={b}>
                <span className={`dot ${b}`} /> {t(`body.${b}`)}
              </li>
            ))}
          </ul>
          {hover !== null ? (
            <>
              <h3>{t('explorer.mapNearest', { name: loc(sites[hover].name) })}</h3>
              <ol className="am-near">
                {near.map(({ j, s }) => (
                  <li key={j}>
                    <span>
                      <span className={`dot ${sites[j].body}`} /> {loc(sites[j].name)}
                    </span>
                    <strong>{num(s * 100)}%</strong>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="muted small">{t('explorer.mapHint')}</p>
          )}
        </div>
      </div>
    </div>
  );
}
