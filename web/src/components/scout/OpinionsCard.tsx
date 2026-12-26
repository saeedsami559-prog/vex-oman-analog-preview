import { useI18n } from '../../i18n';
import { rv } from '../../lib/rules';
import { compareOpinions } from '../../lib/opinions';
import type { Body, ScoutCell, ScoutGrid, Verdict } from '../../lib/scout';

interface Props { grid: ScoutGrid; cell: ScoutCell; body: Body; terrainRank?: number; terrainTotal: number; verdict: Verdict | null }

/** "Why do the two opinions differ?": what each opinion measures, the facts behind a gap, and what to check on the ground. */
export default function OpinionsCard({ grid, cell, body, terrainRank, terrainTotal, verdict }: Props) {
  const { t, num } = useI18n();
  if (!grid.ai) return null;
  const aiTotal = grid.cells.filter((c) => c.ai?.[body]).length;
  const o = compareOpinions(cell, body, grid.ai.features, terrainRank, terrainTotal, aiTotal);
  const b = t(`scout.body_${body}`);
  const differ = o.state === 'differ_terrain' || o.state === 'differ_ai';
  const notGo = terrainRank != null && terrainRank / terrainTotal <= rv('R-SCI', 'warn') && verdict && verdict !== 'go';
  return (
    <div className={`op-card ${differ ? 'differ' : ''}`} data-vex="opinions">
      <h3>{differ ? t('od.title') : t('od.titleSame')}</h3>
      {o.state === 'no_ai' && <p className="small muted">{t('od.no_ai')}</p>}
      {o.state === 'no_rank' && <p className="small muted">{t('od.no_rank')}</p>}
      {o.state !== 'no_ai' && o.state !== 'no_rank' && (
        <>
          {!differ && <p className="small">{t(`od.${o.state}`, { body: b })}</p>}
          {differ && (
            <>
              <p className="small"><strong>{t(`od.${o.state}`, { body: b })}</strong></p>
              <ul className="op-two small">
                <li><b>{t('od.terrainHead', { rank: num(o.terrainRank ?? 0), n: num(o.terrainTotal) })}</b> {t('od.terrainWhat', { body: b })}</li>
                <li><b>{t('od.aiHead', { rank: num(o.aiRank ?? 0), n: num(o.aiTotal) })}</b> {t('od.aiWhat', { body: b })}</li>
              </ul>
              {o.facts.length > 0 && (
                <>
                  <p className="small"><strong>{t('od.factsTitle')}</strong></p>
                  <ul className="small">
                    {o.facts.map((f) => (
                      <li key={f.feature}>{t(`scout.ai.${f.z > 0 ? 'more' : 'less'}_${f.feature}`)} <span className="muted">({t(`od.g_${f.group}`)}, {t('od.sd', { z: num(Math.abs(f.z), 1) })})</span></li>
                    ))}
                  </ul>
                </>
              )}
              {o.state === 'differ_terrain' && o.close.length > 0 && <p className="small">{t('od.close', { list: o.close.map((f) => t(`od.f_${f.feature}`)).join(t('ae.listSep')) })}</p>}
              {o.checks.length > 0 && (
                <>
                  <p className="small"><strong>{t('od.checksTitle')}</strong></p>
                  <ul className="small">{o.checks.map((f) => <li key={f}>{t(`od.check_${f}`)}</li>)}</ul>
                </>
              )}
            </>
          )}
          {notGo && <p className="small note">{t('od.rankNotGo', { verdict: t(`scout.vShort_${verdict}`) })}</p>}
        </>
      )}
    </div>
  );
}
