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

      <section className="co-cases" data-vex="co-cases">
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

      <section className="panel oman-space" data-vex="oman-space">
        <h2>🇴🇲 {t('os.title')}</h2>
        <ul>{(['p1', 'p2', 'p3', 'p4'] as const).map((k) => <li key={k}>{t(`os.${k}`)}</li>)}</ul>
        <p><b>{t('os.fitTitle')}</b> {t('os.fit')}</p>
        <ul className="small muted source-list">
          <li><a href="https://mzv.gov.cz/public/ca/26/c9/4951093_2996439_OMAN_SPACE_POLICY_AND_EXECUTIVE_PROGRAM.pdf" target="_blank" rel="noreferrer">Oman Space Policy and Executive Program (MTCIT, 2023)</a></li>
          <li><a href="https://www.fm.gov.om/en/58792/" target="_blank" rel="noreferrer">Oman Ministry of Foreign Affairs: Duqm Etlaq spaceport test launch</a></li>
          <li><a href="https://www.fm.gov.om/en/31610/" target="_blank" rel="noreferrer">Oman Ministry of Foreign Affairs: agreement for the first Omani satellite</a></li>
          <li><a href="https://en.wikipedia.org/wiki/Etlaq_Spaceport" target="_blank" rel="noreferrer">Etlaq Spaceport (Wikipedia)</a></li>
        </ul>
      </section>
      <ContinueExploring from="companies" />
    </div>
  );
}
