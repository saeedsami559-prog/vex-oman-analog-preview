import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { useVexPage } from '../lib/vexBus';

/**
 * For teachers: a 45-minute lesson for Omani schools (grades 7-12) that uses the site itself: what an analog site
 * is, the game, a VEX Scout scan, the space station tonight. Printable, in Arabic and English.
 */
const STEPS = [
  { id: 's1', min: 5, to: '/' },
  { id: 's2', min: 10, to: '/play' },
  { id: 's3', min: 12, to: '/scout' },
  { id: 's4', min: 8, to: '/scout?tab=land' },
  { id: 's5', min: 5, to: '/live' },
  { id: 's6', min: 5, to: null },
] as const;

export default function Learn() {
  const { t, num } = useI18n();
  useVexPage({ page: 'learn', data: { lesson: '45-minute lesson for Omani schools using the site' }, targets: ['lesson'], chips: [] });
  return (
    <div className="page learn-page">
      <header className="lc-head">
        <p className="kicker">{t('ln.kicker')}</p>
        <h1>{t('ln.title')}</h1>
        <p className="lead">{t('ln.lead')}</p>
        <p className="no-print"><button type="button" className="btn primary" onClick={() => window.print()}>🖨️ {t('ln.print')}</button></p>
      </header>
      <section className="panel">
        <h2>🎯 {t('ln.goalsTitle')}</h2>
        <ul>{['g1', 'g2', 'g3'].map((g) => <li key={g}>{t(`ln.${g}`)}</li>)}</ul>
        <p className="small muted">{t('ln.needs')}</p>
      </section>
      <section className="panel" data-vex="lesson">
        <h2>🕒 {t('ln.planTitle')}</h2>
        <ol className="ln-steps">
          {STEPS.map((s) => (
            <li key={s.id}>
              <div className="ln-head"><b>{t(`ln.${s.id}.title`)}</b><span className="pill soft">{num(s.min)} {t('ln.min')}</span></div>
              <p>{t(`ln.${s.id}.do`)}</p>
              <p className="small"><b>{t('ln.ask')}</b> {t(`ln.${s.id}.q`)}</p>
              {s.to && <Link className="btn tiny ghost no-print" to={s.to}>{t('ln.open')} →</Link>}
            </li>
          ))}
        </ol>
      </section>
      <section className="panel">
        <h2>📝 {t('ln.exitTitle')}</h2>
        <ol>{['e1', 'e2', 'e3'].map((e) => <li key={e}>{t(`ln.${e}`)}</li>)}</ol>
        <p className="small muted">{t('ln.answers')}</p>
      </section>
    </div>
  );
}
