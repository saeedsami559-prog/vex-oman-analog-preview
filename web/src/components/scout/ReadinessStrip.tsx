import { useState } from 'react';
import { useI18n } from '../../i18n';
import { readiness, type CellClimate, type MonthInfo } from '../../lib/readiness';
import type { ScoutCell } from '../../lib/scout';
import { monthSpan } from './AiExplain';

export const MONTH_COL: Record<MonthInfo['level'], string> = { ok: '#3fb67a', caution: '#e0a63f', no: '#d9534f' };

/** A 12-month strip for one cell: suitable / caution / not suitable, the reason on tap, and every month as text. */
export default function ReadinessStrip({ cell, clim, month, onMonth }: { cell: ScoutCell; clim: CellClimate | undefined; month: number | null; onMonth: (m: number | null) => void }) {
  const { t, num, lang } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const months = readiness(cell, clim);
  const name = (m: number, style: 'short' | 'long') => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM' : 'en-GB', { month: style }).format(new Date(2025, m, 15));
  if (!months) return <div className="rd-card"><h3>{t('rd.title')}</h3><p className="small muted">{t('rd.none')}</p></div>;
  const why = (m: MonthInfo) => (m.reasons.length
    ? m.reasons.map((r) => t(`rd.r_${r.key}_${r.level}`, { v: num(r.value, r.key === 'wind' ? 1 : 0) })).join(t('ae.listSep'))
    : t('rd.allOk', { heat: num(m.heat, 0), wind: num(m.wind, 1) }));
  const sel = open ?? month;
  return (
    <div className="rd-card" data-vex="readiness">
      <h3>{t('rd.title')}</h3>
      <p className="small muted">{t('rd.label')}</p>
      <div className="rd-strip" role="group" aria-label={t('rd.title')}>
        {months.map((m) => (
          <button key={m.month} type="button" className={`rd-m ${m.level} ${sel === m.month ? 'on' : ''}`} style={{ background: MONTH_COL[m.level] }}
            aria-pressed={sel === m.month} aria-label={`${name(m.month, 'long')}: ${t(`rd.l_${m.level}`)}`}
            onClick={() => { const v = sel === m.month ? null : m.month; setOpen(v); onMonth(v); }}>
            {name(m.month, 'short').slice(0, lang === 'ar' ? 3 : 1)}
          </button>
        ))}
      </div>
      {sel != null && <p className="small rd-why" aria-live="polite"><b>{name(sel, 'long')} · {t(`rd.l_${months[sel].level}`)}:</b> {why(months[sel])}</p>}
      <p className="small">{t('rd.best', { months: monthSpan(cell.env?.coolest ?? [], lang) })}</p>
      <details className="small">
        <summary>{t('rd.asText')}</summary>
        <ul>{months.map((m) => <li key={m.month}><b>{name(m.month, 'long')}</b>: {t(`rd.l_${m.level}`)}. {why(m)}</li>)}</ul>
      </details>
      <p className="small muted">{t('rd.honest')}</p>
    </div>
  );
}
