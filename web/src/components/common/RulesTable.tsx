import { useI18n } from '../../i18n';
import { RULES } from '../../lib/rules';

/** Every VEX Scout threshold from web/src/data/rules.json: ID, values, unit, meaning and basis. */
export default function RulesTable() {
  const { t, loc } = useI18n();
  return (
    <section id="rules" aria-labelledby="rules-title">
      <h2 id="rules-title">{t('rules.title')}</h2>
      <p>{t('rules.lead')}</p>
      <div className="table-wrap">
        <table className="table rules-table">
          <thead>
            <tr><th>{t('rules.colId')}</th><th>{t('rules.colValues')}</th><th>{t('rules.colMeaning')}</th><th>{t('rules.colBasis')}</th></tr>
          </thead>
          <tbody>
            {RULES.map((r) => (
              <tr key={r.id} id={r.id}>
                <td><code>{r.id}</code></td>
                <td dir="ltr"><span className="rule-vals">{Object.entries(r.values).map(([k, v]) => `${k} = ${v}`).join(' · ')}</span><br /><small className="muted">{r.unit}</small></td>
                <td>{loc(r.meaning)}{r.note && <><br /><small className="muted">{loc(r.note)}</small></>}</td>
                <td>
                  <span className={`rule-tag ${r.basis}`}>{t(`rules.basis_${r.basis}`)}</span>
                  {r.source && <><br /><a href={r.source.url} target="_blank" rel="noreferrer">{r.source.title}</a></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">{t('rules.honest')}</p>
    </section>
  );
}
