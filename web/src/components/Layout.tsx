import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
// VEX and the demo bar load after the page has appeared, so the first paint on a phone is not held up
const VexBuddy = lazy(() => import('./vex/VexBuddy'));
const DemoBar = lazy(() => import('./common/DemoBar'));
import JudgeTour from './common/JudgeTour';
import MobileTabs, { InstallButton } from './common/MobileTabs';
import CrewModal, { openCrew } from './crew/CrewModal';
import { loadCrew, type Crew } from '../lib/crew';
import { isDemo, setDemo } from '../lib/demo';
import { emitVex } from '../lib/vexBus';
import { useI18n } from '../i18n';
import StarField from './common/StarField';

type Theme = 'dark' | 'light';
const THEME_KEY = 'oae-theme';

export function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

const NAV = [
  { to: '/', key: 'home', end: true },
  { to: '/explorer', key: 'explorer' },
  { to: '/scout', key: 'scout' },
  { to: '/log', key: 'log' },
  { to: '/atlas', key: 'atlas' },
  { to: '/companies', key: 'companies' },
];
/** Reference pages, behind "More" so the bar fits on a laptop screen. */
const MORE = [
  { to: '/live', key: 'live' },
  { to: '/play', key: 'play' },
  { to: '/minerals', key: 'minerals' },
  { to: '/methodology', key: 'methodology' },
  { to: '/trust', key: 'trust' },
  { to: '/learn', key: 'learn' },
  { to: '/sources', key: 'sources' },
  { to: '/mission', key: 'mission' },
  { to: '/field', key: 'field' },
  { to: '/about', key: 'about' },
  { to: '/present', key: 'present' },
  { to: '/privacy', key: 'privacy' },
];

function MoreMenu() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const active = MORE.some((m) => pathname.startsWith(m.to));
  return (
    <div className="more-menu" ref={box}>
      <button type="button" className={`more-btn ${active ? 'active' : ''}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        <span className="more-label">{t('nav.more')} <span aria-hidden="true">▾</span></span>
        <span className="menu-label"><span aria-hidden="true">☰</span> {t('nav.menu')}</span>
      </button>
      {open && (
        <div className="more-list" role="menu">
          {/* on phones the top links are hidden (the bottom tab bar has the main ones), so the menu lists every page */}
          {NAV.map((n) => <NavLink key={n.key} to={n.to} end={n.end} role="menuitem" className="phone-only">{t(`nav.${n.key}`)}</NavLink>)}
          {MORE.map((n) => <NavLink key={n.key} to={n.to} role="menuitem">{t(`nav.${n.key}`)}</NavLink>)}
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(() => setLate(true), { timeout: 2500 });
    else window.setTimeout(() => setLate(true), 1200);
  }, []);
  const { t, toggle } = useI18n();
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable: the theme just won't persist */
    }
  }, [theme]);
  const pressTimer = useRef(0);
  const [crew, setCrew] = useState<Crew | null>(loadCrew);
  useEffect(() => {
    const h = () => setCrew(loadCrew());
    window.addEventListener('vex-crew', h);
    return () => window.removeEventListener('vex-crew', h);
  }, []);
  const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <div className="app">
      <StarField />
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        {t('common.skip')}
      </a>
      <header className="topbar">
        <NavLink
          to="/"
          className="brand"
          // hidden demo toggle for the event: hold the logo for 1.5 s
          onPointerDown={() => { pressTimer.current = window.setTimeout(() => { setDemo(!isDemo()); pressTimer.current = 0; }, 1500); }}
          onPointerUp={() => window.clearTimeout(pressTimer.current)}
          onPointerLeave={() => window.clearTimeout(pressTimer.current)}
        >
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}brand/vex-mark.png`} width="34" height="34" alt="" />
          <span>{t('app.title')}</span>
        </NavLink>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.key} to={n.to} end={n.end}>
              {t(`nav.${n.key}`)}
            </NavLink>
          ))}
        </nav>
        <MoreMenu />
        <div className="top-actions">
          <button type="button" className={`btn small crew-btn ${crew ? 'joined' : 'primary'}`} onClick={openCrew} aria-haspopup="dialog" aria-label={crew ? crew.callSign : t('crew.join')}>
            <span aria-hidden="true">🧑‍🚀</span> <span className="crew-btn-text" dir="auto">{crew ? crew.callSign : t('crew.join')}</span>
          </button>
          <button
            type="button"
            className="btn ghost small theme-toggle"
            onClick={() => setTheme(nextTheme)}
            aria-label={t(nextTheme === 'light' ? 'theme.toLight' : 'theme.toDark')}
            title={t(nextTheme === 'light' ? 'theme.toLight' : 'theme.toDark')}
          >
            {theme === 'dark' ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4.2" />
                <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
              </svg>
            )}
          </button>
          <button type="button" className="btn ghost small lang" onClick={toggle} aria-label={t('lang.switchLabel')}>
            {t('lang.switch')}
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <img className="vex-logo" src={`${import.meta.env.BASE_URL}brand/vex-logo.jpg`} width="120" height="90" alt="Team VEX" loading="lazy" />
            <div>
              <p className="footer-built">{t('home.footerBuilt')}</p>
              <p className="muted small">
                <NavLink to="/about">{t('common.meetTeam')}</NavLink>
              </p>
            </div>
          </div>
          <p className="footer-challenge">
            <span className="muted">{t('home.footerChallenge')}:</span> {t('home.kicker')}
            <span className="footer-theme">The Next Frontier</span>
          </p>
          <p className="muted small">{t('home.footerData')}</p>
          <div className="footer-links">
            <a href="https://github.com/Abdulmnom/NASA-Oman-Analog-Explorer" target="_blank" rel="noreferrer">
              {t('home.footerCode')}
            </a>
            <a href="https://www.spaceappschallenge.org" target="_blank" rel="noreferrer">
              {t('home.footerSpaceApps')}
            </a>
          </div>
          <p className="muted small footer-note">{t('home.footerNote')}</p>
          <InstallButton />
          <p className="muted small no-print">
            <button type="button" className="linkish" onClick={() => emitVex({ type: 'open' })}>{t('vex.unhide')}</button>{' · '}
            <button type="button" className="linkish" onClick={() => emitVex({ type: 'hide' })}>{t('vex.hide')}</button>
          </p>
        </div>
      </footer>
      <CrewModal />
      <JudgeTour />
      {late && <Suspense fallback={null}><DemoBar /><VexBuddy /></Suspense>}
      <MobileTabs />
    </div>
  );
}
