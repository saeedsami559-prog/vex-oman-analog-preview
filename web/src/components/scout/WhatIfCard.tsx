import { useI18n } from '../../i18n';
import { plan, type DecideInput, type Gap } from '../../lib/whatIf';

/** "What would change this decision?": the gaps to the next level and the smallest change to the next verdict (lib/whatIf.ts). */
export default function WhatIfCard({ input, before }: { input: DecideInput; before: boolean }) {
  const { t, num } = useI18n();
  const p = plan(input);
  const v = (k: string) => t(`scout.vShort_${k}`);
  const line = (g: Gap) => {
    const vars = { v: num(g.value, g.key === 'science' || g.key === 'access' ? 0 : 1), limit: num(g.limit), gap: num(g.gap, g.key === 'science' || g.key === 'access' ? 0 : 1), to: t(`wi.to_${g.to}`) };
    if (g.key === 'pristine' && Number.isNaN(g.value)) return t('wi.g_pristine_unknown');
    return t(`wi.g_${g.key}`, vars);
  };
  return (
    <div className="wi-card" data-vex="whatif">
      <h3>{t('wi.title')} <small className="muted">{before ? t('wi.before') : t('wi.after')}</small></h3>
      {!p.next && <p className="small">{t('wi.go')}</p>}
      {p.next && (
        <>
          <ul className="small wi-gaps">
            {p.gaps.map((g) => (
              <li key={g.key} className={`lvl-${g.level}`}>
                <span>{line(g)}</span>
                <small className={`wi-lever ${g.lever}`}>{t(`wi.lever_${g.lever}`)}</small>
              </li>
            ))}
          </ul>
          <p className="small"><strong>{t('wi.needed', { next: v(p.next), list: p.needed.map((k) => t(`wi.k_${k}`)).join(t('ae.listSep')) })}</strong></p>
          {p.blocked && <p className="small warn-text">{t('wi.blocked', { next: v(p.next) })}</p>}
        </>
      )}
      <p className="small muted">{t('wi.checked')}</p>
    </div>
  );
}
