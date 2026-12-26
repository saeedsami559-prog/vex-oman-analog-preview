import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useI18n } from '../../i18n';

/** Title and description per page (HashRouter: one index.html, so set them on navigation). */
export default function PageMeta() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  useEffect(() => {
    const seg = pathname.split('/')[1] || 'home';
    const tab = seg === 'scout' ? params.get('tab') : null;
    const key = tab === 'land' ? 'land' : tab === 'tower' ? 'tower' : seg;
    const known = ['home', 'explorer', 'scout', 'land', 'tower', 'log', 'atlas', 'companies', 'minerals', 'methodology', 'sources', 'mission', 'about', 'present', 'site', 'play', 'live', 'trust', 'learn', 'privacy', 'field'];
    const k = known.includes(key) ? key : 'home';
    const title = t(`meta.${k}.title`);
    document.title = k === 'home' ? title : `${title} · ${t('app.title')}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', t(`meta.${k}.desc`));
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
  }, [pathname, params, t]);
  return null;
}
