import { HashRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import Layout from './components/Layout';
import { useI18n } from './i18n';
import { useDataState } from './lib/data';
import { lazy, Suspense, type ReactNode } from 'react';
import Home from './pages/Home';
import PageMeta from './components/common/PageMeta';

// heavy pages load on first visit, so the home page stays light
const Explorer = lazy(() => import('./pages/Explorer'));
const Play = lazy(() => import('./pages/Play'));
const Live = lazy(() => import('./pages/Live'));
const Trust = lazy(() => import('./pages/Trust'));
const Learn = lazy(() => import('./pages/Learn'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Methodology = lazy(() => import('./pages/Methodology'));
const Minerals = lazy(() => import('./pages/Minerals'));
const Mission = lazy(() => import('./pages/Mission'));
const About = lazy(() => import('./pages/About'));
const Atlas = lazy(() => import('./pages/Atlas'));
const Present = lazy(() => import('./pages/Present'));
const SiteDetail = lazy(() => import('./pages/SiteDetail'));
const Scout = lazy(() => import('./pages/Scout'));
const Log = lazy(() => import('./pages/Log'));
const Sources = lazy(() => import('./pages/Sources'));
const Companies = lazy(() => import('./pages/Companies'));
const Field = lazy(() => import('./pages/Field'));

function Lazy({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <Suspense fallback={<div className="page-fallback"><p className="center-msg">{t('common.loading')}</p></div>}>{children}</Suspense>;
}

/** The old VEX Land page now lives in Scout's "Check my land" tab; old links keep working. */
function LandRedirect() {
  const [params] = useSearchParams();
  const next = new URLSearchParams({ tab: 'land' });
  for (const k of ['lat', 'lon']) { const v = params.get(k); if (v) next.set(k, v); }
  return <Navigate to={`/scout?${next}`} replace />;
}

/** Old /compare?earth=..&target=.. links open the Compare tab of the Explorer. */
function CompareRedirect() {
  const [params] = useSearchParams();
  const next = new URLSearchParams({ view: 'compare' });
  const earth = params.get('earth');
  const target = params.get('target');
  if (earth) next.set('site', earth);
  if (target) next.set('target', target);
  return <Navigate to={`/explorer?${next}`} replace />;
}

export default function App() {
  const state = useDataState();
  const { t } = useI18n();

  if (state.status === 'loading') return <div className="center-msg">{t('app.loading')}</div>;
  if (state.status === 'error') return <div className="center-msg error">{t('app.loadError')}</div>;

  // HashRouter: static hosting (GitHub Pages / Firebase) needs no rewrite rules.
  return (
    <HashRouter>
      <PageMeta />
      <Routes>
        <Route path="present" element={<Lazy><Present /></Lazy>} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="explorer" element={<Lazy><Explorer /></Lazy>} />
          <Route path="site/:id" element={<Lazy><SiteDetail /></Lazy>} />
          <Route path="compare" element={<CompareRedirect />} />
          <Route path="minerals" element={<Lazy><Minerals /></Lazy>} />
          <Route path="methodology" element={<Lazy><Methodology /></Lazy>} />
          <Route path="sources" element={<Lazy><Sources /></Lazy>} />
          <Route path="mission" element={<Lazy><Mission /></Lazy>} />
          <Route path="about" element={<Lazy><About /></Lazy>} />
          <Route path="atlas" element={<Lazy><Atlas /></Lazy>} />
          <Route path="scout" element={<Lazy><Scout /></Lazy>} />
          <Route path="log" element={<Lazy><Log /></Lazy>} />
          <Route path="field" element={<Lazy><Field /></Lazy>} />
          <Route path="companies" element={<Lazy><Companies /></Lazy>} />
          <Route path="play" element={<Lazy><Play /></Lazy>} />
          <Route path="live" element={<Lazy><Live /></Lazy>} />
          <Route path="trust" element={<Lazy><Trust /></Lazy>} />
          <Route path="learn" element={<Lazy><Learn /></Lazy>} />
          <Route path="privacy" element={<Lazy><Privacy /></Lazy>} />
          <Route path="land" element={<LandRedirect />} />
          <Route path="*" element={<Home />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
