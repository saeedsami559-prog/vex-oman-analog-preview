import { useI18n } from '../../i18n';
import { rule } from '../../lib/rules';

/** A small tag beside a criterion: the rule's ID and its basis (sourced or a team assumption), with its meaning on hover. */
export default function RuleTag({ id }: { id: string }) {
  const { t, loc } = useI18n();
  const r = rule(id);
  return (
    <small className={`rule-tag ${r.basis}`} title={loc(r.meaning)}>
      <a href="#/methodology#rules">{r.id}</a> · {t(`rules.basis_${r.basis}`)}
    </small>
  );
}
