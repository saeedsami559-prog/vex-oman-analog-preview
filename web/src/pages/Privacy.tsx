import { useI18n } from '../i18n';

/** What the site keeps (in the visitor's own browser) and what it sends where; and how AI is used. */
const ROWS = ['crew', 'missions', 'land', 'field', 'obs', 'fb', 'voice', 'ask', 'tts', 'maps', 'nasa'] as const;

export default function Privacy() {
  const { t } = useI18n();
  const clear = () => {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('vex-')) localStorage.removeItem(k);
      sessionStorage.clear();
      // field check records (IndexedDB); the button says 'everything', so they go too
      if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('vex-field');
    } catch { /* ignore */ }
    window.location.reload();
  };
  return (
    <div className="page privacy-page">
      <header className="lc-head">
        <p className="kicker">{t('pv.kicker')}</p>
        <h1>{t('pv.title')}</h1>
        <p className="lead">{t('pv.lead')}</p>
      </header>
      <section className="panel">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{t('pv.what')}</th><th>{t('pv.where')}</th></tr></thead>
            <tbody>{ROWS.map((r) => <tr key={r}><td>{t(`pv.${r}`)}</td><td>{t(`pv.${r}W`)}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="small">{t('pv.law')}</p>
        <p className="no-print"><button type="button" className="btn ghost" onClick={clear}>🧹 {t('pv.clear')}</button></p>
      </section>
      <section className="panel">
        <h2>🤖 {t('pv.aiTitle')}</h2>
        <p>{t('pv.ai')}</p>
      </section>
    </div>
  );
}
