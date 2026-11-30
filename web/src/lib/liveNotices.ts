/**
 * VEX's live news (loaded on demand, so the orbit code stays out of the first page load): the next visible ISS pass
 * over Muscat and the newest natural event NASA's EONET tracks near Oman. Kept for an hour in sessionStorage.
 */
import type { Notice } from './notices';
import { compass16, findPasses, loadIssTle } from './iss';
import { EONET_URL, eventIcon, MUSCAT, nearEvents } from './nasaLive';

const KEY = 'vex-live-news';

export async function liveNotices(lang: string): Promise<Notice[]> {
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (c && c.lang === lang && Date.now() - c.at < 3_600_000) return c.items;
  } catch { /* no cache */ }
  const out: Notice[] = [];
  const fmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { timeZone: 'Asia/Muscat', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const [tle, ev] = await Promise.all([
    loadIssTle().catch(() => null),
    fetch(EONET_URL, { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => null),
  ]);
  if (tle) {
    const p = findPasses(tle.line1, tle.line2, MUSCAT[0], MUSCAT[1], new Date(), 72).find((x) => x.visible);
    if (p) out.push({ id: 'iss', icon: '🛰️', key: 'notice.iss', vars: { when: fmt.format(p.start), from: compass16(p.startAz), el: Math.round(p.maxEl) }, source: 'notice.srcIss', to: '/live' });
  }
  const near = ev?.events ? nearEvents(ev.events, MUSCAT, 1)[0] : null;
  if (near) out.push({ id: 'eonet', icon: eventIcon(near.cat), key: 'notice.eonet', vars: { title: near.title, km: Math.round(near.km), date: near.date.slice(0, 10) }, source: 'notice.srcEonet', to: '/live' });
  try { sessionStorage.setItem(KEY, JSON.stringify({ lang, at: Date.now(), items: out })); } catch { /* ignore */ }
  return out;
}
