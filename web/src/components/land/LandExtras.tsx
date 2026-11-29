import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import type { LandModel } from '../../lib/land';
import type { Places } from '../../lib/places';
import type { CellLayerStats, ScoutCell } from '../../lib/scout';
import { runPlot, type PlotSummary } from '../../lib/landRun';
import { bestPlot, qiblaBearing, sunPath, sunPosition } from '../../lib/plotTools';
import { distanceParts } from '../../lib/landReport';
import { emitVex } from '../../lib/vexBus';

const LEVEL_ICON = { ok: '✓', warn: '!', bad: '✕' } as const;
type Deps = { cells: ScoutCell[]; model: LandModel; places: Places; layers: Record<string, CellLayerStats> | null };

/** Example plots across Oman. Only the places are chosen; every verdict below is computed live from the data. */
export const EXAMPLES: { lat: number; lon: number; en: string; ar: string }[] = [
  { lat: 23.392, lon: 57.425, en: 'Rustaq town', ar: 'بلدة الرستاق' },
  { lat: 23.5905, lon: 58.417, en: 'Al Khuwair, Muscat', ar: 'الخوير، مسقط' },
  { lat: 22.933, lon: 57.53, en: 'Nizwa outskirts', ar: 'أطراف نزوى' },
  { lat: 23.237, lon: 57.263, en: 'Jebel Shams slopes', ar: 'سفوح جبل شمس' },
  { lat: 23.226, lon: 56.515, en: 'Ibri', ar: 'عبري' },
  { lat: 23.5925, lon: 58.544, en: 'Ruwi, Muscat', ar: 'روي، مسقط' },
];

function useSummaries(points: { lat: number; lon: number }[], deps: Deps | null) {
  const [out, setOut] = useState<Record<string, PlotSummary | null>>({});
  const key = points.map((p) => `${p.lat},${p.lon}`).join('|');
  useEffect(() => {
    if (!deps) return;
    let alive = true;
    void (async () => {
      for (const p of points) {
        const k = `${p.lat},${p.lon}`;
        const s = await runPlot(p.lat, p.lon, deps).catch(() => null);
        if (!alive) return;
        setOut((o) => ({ ...o, [k]: s }));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, deps]);
  return out;
}

/** The start of "Check my land": how it works in three steps, and example plots with their live verdicts. */
export function LandStart({ deps, onPick }: { deps: Deps | null; onPick: (lat: number, lon: number) => void }) {
  const { t, lang, num } = useI18n();
  const sums = useSummaries(EXAMPLES, deps);
  return (
    <div className="land-start">
      <ol className="ls-steps">
        <li><span aria-hidden="true">📍</span><b>{t('ls.s1')}</b><small>{t('ls.s1d')}</small></li>
        <li><span aria-hidden="true">🚁</span><b>{t('ls.s2')}</b><small>{t('ls.s2d')}</small></li>
        <li><span aria-hidden="true">📋</span><b>{t('ls.s3')}</b><small>{t('ls.s3d')}</small></li>
      </ol>
      <h3 className="small">{t('ls.examples')}</h3>
      <div className="ls-cards">
        {EXAMPLES.map((e) => {
          const s = sums[`${e.lat},${e.lon}`];
          return (
            <button key={`${e.lat},${e.lon}`} type="button" className={`ls-card ${s ? s.level : ''}`} onClick={() => onPick(e.lat, e.lon)}>
              <b>{lang === 'ar' ? e.ar : e.en}</b>
              {s === undefined && <small className="muted">{t('common.loading')}</small>}
              {s === null && <small className="muted">–</small>}
              {s && <><span className="ls-verdict"><i aria-hidden="true">{LEVEL_ICON[s.level]}</i>{t(`lc.verdict.${s.verdict}`)}</span><small className="muted">{t('lc.top')} {num(s.top)}%</small></>}
            </button>
          );
        })}
      </div>
      <p className="small muted">{t('ls.note')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- comparison
const CMP_KEY = 'vex-compare';
export function loadCompare(): { lat: number; lon: number }[] {
  try { const v = JSON.parse(localStorage.getItem(CMP_KEY) || '[]'); return Array.isArray(v) ? v.slice(0, 3) : []; } catch { return []; }
}
export function saveCompare(v: { lat: number; lon: number }[]) {
  try { localStorage.setItem(CMP_KEY, JSON.stringify(v.slice(0, 3))); } catch { /* ignore */ }
  window.dispatchEvent(new Event('vex-compare'));
}

/** Compare up to three plots side by side; VEX says which is best and why. */
export function PlotCompare({ deps, onPick }: { deps: Deps | null; onPick: (lat: number, lon: number) => void }) {
  const { t, lang, num } = useI18n();
  const [list, setList] = useState(loadCompare);
  useEffect(() => { const h = () => setList(loadCompare()); window.addEventListener('vex-compare', h); return () => window.removeEventListener('vex-compare', h); }, []);
  const sums = useSummaries(list, deps);
  if (!list.length) return null;
  const rows = list.map((p, i) => ({ p, s: sums[`${p.lat},${p.lon}`], letter: String.fromCharCode(65 + i) }));
  const ready = rows.filter((r) => r.s) as { p: { lat: number; lon: number }; s: PlotSummary; letter: string }[];
  const best = ready.length >= 2 ? bestPlot(ready.map((r) => ({ id: r.letter, top: r.s.top, checks: r.s.checks }))) : null;
  const name = (s: PlotSummary) => {
    const tw = s.where.at ?? s.where.from?.town;
    return tw ? (lang === 'ar' ? tw[1] ?? tw[0] : tw[0]) : `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}`;
  };
  const km = (v: number) => { const d = distanceParts(v); return d.key === 'lt100' ? t('lc.lt100') : `${d.km} ${t('land.unit.km')}`; };
  const cell = (s: PlotSummary, key: 'flood' | 'slope' | 'access' | 'heat', rk: string) => {
    const c = s.checks.find((x) => x.key === key);
    const txt = key === 'slope' ? `${num(s.slope, 1)}°` : key === 'access' ? (Number.isFinite(s.paved) ? km(s.paved) : '–') : key === 'heat' ? `${num(Math.round(s.heat))} °C` : t(`cmp.flood_${c?.level ?? 'ok'}`);
    return <td key={rk} className={`cmp-${c?.level ?? 'ok'}`}><i aria-hidden="true">{LEVEL_ICON[c?.level ?? 'ok']}</i> {txt}</td>;
  };
  const sayBest = () => {
    if (!best) return;
    const r = ready.find((x) => x.letter === best.id)!;
    emitVex({ type: 'present', lines: [{ text: t('cmp.say', { letter: best.id, name: name(r.s), top: num(r.s.top), warn: num(best.warn), bad: num(best.bad) }), target: 'compare' }, { text: t('lc.say.outro') }] });
  };
  return (
    <section className="panel land-compare" data-vex="compare">
      <div className="cmp-head">
        <h2>{t('cmp.title')}</h2>
        {best && <button type="button" className="btn small primary" onClick={sayBest}>🎙 {t('cmp.ask')}</button>}
      </div>
      <div className="table-wrap">
        <table className="table cmp-table">
          <thead>
            <tr><th />{rows.map((r) => <th key={r.letter} className={best?.id === r.letter ? 'cmp-best' : ''}>{r.letter}{best?.id === r.letter ? ` ⭐ ${t('cmp.best')}` : ''}</th>)}</tr>
          </thead>
          <tbody>
            <tr><th>{t('cmp.place')}</th>{rows.map((r) => <td key={r.letter}>{r.s ? <button type="button" className="linkish" onClick={() => onPick(r.p.lat, r.p.lon)}>{name(r.s)}</button> : t('common.loading')}</td>)}</tr>
            <tr><th>{t('cmp.verdict')}</th>{rows.map((r) => <td key={r.letter} className={r.s ? `cmp-${r.s.level}` : ''}>{r.s ? t(`lc.verdict.${r.s.verdict}`) : '…'}</td>)}</tr>
            <tr><th>{t('cmp.ai')}</th>{rows.map((r) => <td key={r.letter}>{r.s ? `${t('lc.top')} ${num(r.s.top)}%` : '…'}</td>)}</tr>
            {(['flood', 'slope', 'access', 'heat'] as const).map((k) => <tr key={k}><th>{t(`land.checks.${k}`)}</th>{rows.map((r) => (r.s ? cell(r.s, k, r.letter) : <td key={r.letter}>…</td>))}</tr>)}
            <tr><th />{rows.map((r) => <td key={r.letter}><button type="button" className="btn ghost tiny" onClick={() => saveCompare(list.filter((x) => x !== r.p))}>{t('cmp.remove')}</button></td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">{list.length < 3 ? t('cmp.hint') : t('cmp.full')}</p>
    </section>
  );
}

// ---------------------------------------------------------------- sun and Qibla
/** A compass for the plot: the sun's path in summer and winter, and the direction of the Qibla. */
export function SunCard({ lat, lon }: { lat: number; lon: number }) {
  const { t, num } = useI18n();
  const R = 70, C = 80;
  const proj = (az: number, el: number): [number, number] => {
    const r = ((90 - el) / 90) * R, a = (az * Math.PI) / 180;
    return [C + r * Math.sin(a), C - r * Math.cos(a)];
  };
  const arc = (day: number) => sunPath(lat, day).map((p, i) => `${i ? 'L' : 'M'}${proj(p.az, p.el).map((v) => v.toFixed(1)).join(' ')}`).join(' ');
  const q = qiblaBearing(lat, lon);
  const [qx, qy] = proj(q, 25);
  const summerNoon = sunPosition(lat, 172, 12).el, winterNoon = sunPosition(lat, 355, 12).el;
  return (
    <div className="sun-card" data-vex="sun">
      <svg viewBox="0 0 160 160" width="160" height="160" role="img" aria-label={t('sun.label')}>
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--border)" />
        <circle cx={C} cy={C} r={R * (2 / 3)} fill="none" stroke="var(--border)" strokeDasharray="2 3" />
        <circle cx={C} cy={C} r={R / 3} fill="none" stroke="var(--border)" strokeDasharray="2 3" />
        {[['N', 0], ['E', 90], ['S', 180], ['W', 270]].map(([l, a]) => { const [x, y] = proj(a as number, -8); return <text key={l as string} x={x} y={y + 4} textAnchor="middle" fontSize="11" fill="var(--muted)">{l}</text>; })}
        <path d={arc(172)} fill="none" stroke="#f59e0b" strokeWidth="2.5" />
        <path d={arc(355)} fill="none" stroke="#60a5fa" strokeWidth="2.5" />
        <line x1={C} y1={C} x2={qx} y2={qy} stroke="#22c55e" strokeWidth="2.5" markerEnd="url(#qarrow)" />
        <defs><marker id="qarrow" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#22c55e" /></marker></defs>
        <rect x={C - 6} y={C - 4} width="12" height="8" fill="var(--text)" opacity="0.8" />
      </svg>
      <ul className="small">
        <li><i className="sw" style={{ background: '#f59e0b' }} /> {t('sun.summer', { el: num(Math.round(summerNoon)) })}</li>
        <li><i className="sw" style={{ background: '#60a5fa' }} /> {t('sun.winter', { el: num(Math.round(winterNoon)) })}</li>
        <li><i className="sw" style={{ background: '#22c55e' }} /> {t('sun.qibla', { deg: num(Math.round(q)) })}</li>
        <li className="muted">{t('sun.tip')}</li>
      </ul>
    </div>
  );
}
