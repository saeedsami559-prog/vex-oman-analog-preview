import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { HIGHLIGHTS, isDemo, LIVE_URL, preloadUrls, setDemo, SHOWCASE } from '../../lib/demo';
import { atlasUrl, useScoutGrid } from '../../lib/scout';
import { cellAt } from '../../lib/land';
import QrCode from './QrCode';

const KIOSK_IDLE_MS = 60_000;
const KIOSK_STEP_MS = 45_000;

/** The event panel: showcase plots, analog highlights, a QR code to the live site, and a kiosk tour when idle. */
export default function DemoBar() {
  const { t, lang } = useI18n();
  const [on, setOn] = useState(isDemo);
  const [open, setOpen] = useState(false);
  const [kiosk, setKiosk] = useState(false);
  const { grid } = useScoutGrid();
  const nav = useNavigate();
  const step = useRef(0);

  useEffect(() => {
    const h = () => setOn(isDemo());
    window.addEventListener('vex-demo', h);
    window.addEventListener('hashchange', h);
    return () => { window.removeEventListener('vex-demo', h); window.removeEventListener('hashchange', h); };
  }, []);

  // preload the showcase data so the demo works on weak Wi-Fi (the service worker keeps what was fetched)
  useEffect(() => {
    if (!on || !grid) return;
    const base = import.meta.env.BASE_URL;
    const urls = new Set(preloadUrls(base));
    for (const p of SHOWCASE) {
      const c = cellAt(grid.cells, p.lat, p.lon);
      const a = c?.heightmap?.atlas;
      if (!a) continue;
      for (const pre of ['atlas', 'hd', 'land', 'layers', 'roads']) urls.add(atlasUrl(a.replace('atlas_', `${pre}_`)));
      urls.add(atlasUrl(a.replace('atlas_', 'bld_').replace('.png', '.bin')));
    }
    for (const u of urls) void fetch(u).catch(() => undefined);
  }, [on, grid]);

  // kiosk: after 60 s without input, visit the showcase plots one after another; any input stops it
  useEffect(() => {
    if (!on) return;
    let idle = 0, tick = 0;
    const stop = () => {
      window.clearTimeout(idle); window.clearInterval(tick); tick = 0;
      setKiosk(false);
      idle = window.setTimeout(start, KIOSK_IDLE_MS);
    };
    const visit = () => {
      const p = SHOWCASE[step.current++ % SHOWCASE.length];
      nav(`/scout?tab=land&lat=${p.lat}&lon=${p.lon}`);
    };
    function start() {
      setKiosk(true);
      visit();
      tick = window.setInterval(visit, KIOSK_STEP_MS);
    }
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    idle = window.setTimeout(start, KIOSK_IDLE_MS);
    return () => { evs.forEach((e) => window.removeEventListener(e, stop)); window.clearTimeout(idle); window.clearInterval(tick); };
  }, [on, nav]);

  if (!on) return null;
  const name = (x: { en: string; ar: string }) => (lang === 'ar' ? x.ar : x.en);
  return (
    <aside className={`demo-bar no-print ${open ? 'open' : ''}`} aria-label={t('demo.label')}>
      <button type="button" className="demo-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {kiosk ? t('demo.kiosk') : t('demo.title')}
      </button>
      {open && (
        <div className="demo-body">
          <p className="small"><b>{t('demo.plots')}</b></p>
          <div className="demo-list">
            {SHOWCASE.map((p) => <Link key={p.id} className="chip" to={`/scout?tab=land&lat=${p.lat}&lon=${p.lon}`}>{name(p)}</Link>)}
          </div>
          <p className="small"><b>{t('demo.analogs')}</b></p>
          <div className="demo-list">
            {HIGHLIGHTS.map((h) => <Link key={h.to} className="chip" to={h.to}>{name(h)}</Link>)}
          </div>
          <div className="demo-qr">
            <QrCode text={LIVE_URL} size={120} label={t('demo.qr')} />
            <p className="small">{t('demo.qr')}<br /><span dir="ltr" className="muted">{LIVE_URL.replace('https://', '')}</span></p>
          </div>
          <button type="button" className="btn ghost small" onClick={() => setDemo(false)}>{t('demo.exit')}</button>
        </div>
      )}
    </aside>
  );
}
