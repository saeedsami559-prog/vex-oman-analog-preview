import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { beatsModel, loadAiEval, METHODS, type AiEval } from '../../lib/aiEval';

/** The AI's leave-one-out next to simple baselines on the same folds, with bootstrap intervals (lib/aiEval.ts). */
export default function AiEvalTable() {
  const { t, num } = useI18n();
  const [e, setE] = useState<AiEval | null | undefined>(undefined);
  useEffect(() => { void loadAiEval().then(setE); }, []);
  if (e === undefined) return <p className="muted">{t('common.loading')}</p>;
  if (!e) return <p className="muted">{t('ae.missing')}</p>;
  return (
    <div className="ae">
      <h3>{t('ae.title')}</h3>
      <p className="small">{t('ae.lead')}</p>
      {(['moon', 'mars'] as const).map((b) => {
        const m = e.bodies[b].methods;
        const better = beatsModel(m);
        return (
          <div key={b} className="tr-block">
            <h4>{b === 'mars' ? '🔴' : '🌕'} {t(`tr.${b}`)}</h4>
            <div className="table-wrap">
              <table className="table ae-table">
                <thead><tr><th>{t('ae.method')}</th><th>{t('ae.median')}</th><th>{t('ae.top')}</th></tr></thead>
                <tbody>
                  {METHODS.map((id) => (
                    <tr key={id} className={id === 'model' ? 'ae-ours' : better.includes(id) ? 'ae-better' : undefined}>
                      <th scope="row">{t(`ae.m_${id}`)}{better.includes(id) && <small className="ae-flag"> · {t('ae.beats')}</small>}</th>
                      <td>{num(m[id].median_pct, 1)} <small className="muted" dir="ltr">({num(m[id].median_ci95[0], 1)}–{num(m[id].median_ci95[1], 1)})</small></td>
                      <td>{t('ae.of', { n: num(m[id].top10_count), of: num(m[id].n) })} <small className="muted" dir="ltr">({num(Math.round(m[id].top10_ci95[0] * 100))}–{num(Math.round(m[id].top10_ci95[1] * 100))}%)</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {better.length > 0 && <p className="small warn-text">{t('ae.betterNote', { list: better.map((x) => t(`ae.m_${x}`)).join(t('ae.listSep')) })}</p>}
          </div>
        );
      })}
      <p className="small">{t('ae.kinds', { n: num(e.kinds.better_with_kind), of: num(e.kinds.tested) })}</p>
      <p className="small muted">{t('ae.how', { seed: e.seed, boot: num(e.bootstrap), cells: num(e.cells) })}</p>
    </div>
  );
}
