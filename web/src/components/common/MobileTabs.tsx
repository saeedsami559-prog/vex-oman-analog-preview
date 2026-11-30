import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useI18n } from '../../i18n';

/**
 * Phone layout, as in the Smart Plant Pot: a bottom tab bar for the five places people use most, clear of the
 * iPhone home bar. Shown only on narrow screens (CSS); the top menu stays for everything else.
 */
const TABS = [
  { id: 'home', to: '/', icon: '🏠' },
  { id: 'scout', to: '/scout', icon: '🚁' },
  { id: 'land', to: '/scout?tab=land', icon: '🏡' },
  { id: 'live', to: '/live', icon: '🛰️' },
  { id: 'play', to: '/play', icon: '🎮' },
];

export default function MobileTabs() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const tab = params.get('tab');
  const active = (id: string) =>
    id === 'home' ? pathname === '/' : id === 'land' ? pathname === '/scout' && (tab === 'land' || tab === 'tower') : id === 'scout' ? pathname === '/scout' && tab !== 'land' && tab !== 'tower' : pathname.startsWith(`/${id}`);
  return (
    <nav className="mobile-tabs no-print" aria-label={t('mt.label')}>
      {TABS.map((x) => (
        <Link key={x.id} to={x.to} className={active(x.id) ? 'on' : ''} aria-current={active(x.id) ? 'page' : undefined}>
          <span aria-hidden="true">{x.icon}</span>{t(`mt.${x.id}`)}
        </Link>
      ))}
    </nav>
  );
}

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** "Install the app" when the browser offers it (Android, desktop Chrome/Edge); iPhone users get the Share-menu hint. */
export function InstallButton() {
  const { t } = useI18n();
  const [ev, setEv] = useState<BIP | null>(null);
  const [ios, setIos] = useState(false);
  const [done, setDone] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setEv(e as BIP); };
    window.addEventListener('beforeinstallprompt', h);
    window.addEventListener('appinstalled', () => setDone(true));
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent));
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  if (done) return null;
  if (ev) return <button type="button" className="btn small primary" onClick={() => { void ev.prompt(); void ev.userChoice.then(() => setEv(null)); }}>📲 {t('mt.install')}</button>;
  if (ios) return <p className="small muted">📲 {t('mt.iosHint')}</p>;
  return null;
}
