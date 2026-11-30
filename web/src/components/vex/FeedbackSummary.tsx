import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { loadFeedback, saveFeedback, summary } from '../../lib/feedback';

/** For the team: how the answers on this device were rated, why the bad ones failed, and an export. */
export default function FeedbackSummary() {
  const { t, num } = useI18n();
  const [list, setList] = useState(loadFeedback);
  useEffect(() => { const h = () => setList(loadFeedback()); window.addEventListener('vex-feedback', h); return () => window.removeEventListener('vex-feedback', h); }, []);
  const s = summary(list);
  const exportJson = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' }));
    a.download = 'vex-ratings.json'; a.click();
  };
  return (
    <section className="panel fb-summary" data-vex="feedback">
      <h2>⭐ {t('fb.title')}</h2>
      <p className="small muted">{t('fb.lead')}</p>
      {!s.total ? <p>{t('fb.none')}</p> : (
        <>
          <p className="fb-big">👍 {num(s.up)} · 👎 {num(s.down)} · <b>{num(s.pct ?? 0)}%</b> {t('fb.good')}</p>
          {Object.keys(s.reasons).length > 0 && <p className="small">{t('fb.reasons')} {Object.entries(s.reasons).map(([r, n]) => `${t(`fb.${r}`)} ${num(n)}`).join(' · ')}</p>}
          <p className="small">{t('fb.bySource')} {Object.entries(s.bySource).map(([k, v]) => `${k}: 👍 ${num(v.up)} / 👎 ${num(v.down)}`).join(' · ')}</p>
          {s.down > 0 && (
            <>
              <p className="small">{t('fb.recent')}</p>
              <ul className="small">{list.filter((x) => x.vote === 'down').slice(0, 5).map((x) => <li key={x.at} dir="auto">{x.q}{x.reason ? ` (${t(`fb.${x.reason}`)})` : ''}</li>)}</ul>
            </>
          )}
          <div className="land-actions">
            <button type="button" className="btn ghost small" onClick={exportJson}>⬇ {t('fb.export')}</button>
            <button type="button" className="btn ghost small" onClick={() => { saveFeedback([]); setList([]); }}>{t('fb.clear')}</button>
          </div>
        </>
      )}
    </section>
  );
}
