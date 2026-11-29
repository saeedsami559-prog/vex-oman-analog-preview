import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import ContinueExploring from '../components/common/ContinueExploring';
import { useVexPage } from '../lib/vexBus';

const WHATSAPP = 'https://wa.me/96894797747';
const CASES = [
  { id: 'land', icon: '🏠', to: '/scout?tab=land' },
  { id: 'telecom', icon: '📡', to: '/scout?tab=tower' },
  { id: 'energy', icon: '🛢️', to: '/scout?tab=land' },
  { id: 'space', icon: '🛰️', to: '/scout' },
] as const;

/** For companies: the use cases of the same open-data screening, presented as a prototype looking for partners. */
export default function Companies() {
  const { t } = useI18n();
  useVexPage({
    page: 'companies',
    data: { note: 'Prototype looking for partners, not a product for sale. Use cases: landowners screen a plot; telecom tower siting by line of sight; oil and gas access routes and flood risk to remote sites; Omani Earth-observation data (Oman Lens) could replace foreign imagery. Business ideas: free screening plus a paid detailed report; referrals to survey offices and soil labs; a plot comparison helper for the Ministry of Housing digital plot selection.' },
    targets: [],
    chips: ['vex.chips.land', 'vex.chips.data'],
  });
  return (
    <div className="page companies">
      <header>
        <p className="kicker">{t('co.kicker')}</p>
        <h1>{t('co.title')}</h1>
        <p className="lead">{t('co.lead')}</p>
        <p className="note small">{t('co.prototype')}</p>
      </header>

      <section className="co-cases">
        {CASES.map((c) => (
          <article key={c.id} className="panel co-case">
            <p className="co-ic" aria-hidden="true">{c.icon}</p>
            <h2>{t(`co.${c.id}.title`)}</h2>
            <p>{t(`co.${c.id}.body`)}</p>
            <p className="small muted">{t(`co.${c.id}.data`)}</p>
            <Link className="btn small" to={c.to}>{t(`co.${c.id}.cta`)}</Link>
          </article>
        ))}
      </section>

      <section className="panel">
        <h2>{t('co.modelTitle')}</h2>
        <ul>
          <li>{t('co.model1')}</li>
          <li>{t('co.model2')}</li>
          <li>{t('co.model3')}</li>
        </ul>
        <p className="small muted">{t('co.honest')}</p>
      </section>

      <section className="panel co-contact">
        <h2>{t('co.contactTitle')}</h2>
        <p>{t('co.contactBody')}</p>
        <a className="btn primary" href={WHATSAPP} target="_blank" rel="noopener noreferrer">{t('co.whatsapp')}</a>
        <p className="small muted" dir="ltr">+968 9479 7747</p>
      </section>

      <ContinueExploring from="companies" />
    </div>
  );
}
