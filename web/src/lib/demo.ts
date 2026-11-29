/**
 * Demo mode for the event: ?demo=1 (or a long press on the logo) preloads showcase plots and the analog
 * highlights, answers suggested questions from saved answers when the Wi-Fi is weak, and starts a kiosk tour
 * after 60 s without input. Kept in sessionStorage, so it ends when the tab closes.
 */
export const LIVE_URL = 'https://vex-oman-analog-preview.vercel.app/';
const KEY = 'vex-demo';

export function isDemo(): boolean {
  try {
    if (new URLSearchParams(location.hash.split('?')[1] ?? '').get('demo') === '1' || new URLSearchParams(location.search).get('demo') === '1') {
      sessionStorage.setItem(KEY, '1');
      return true;
    }
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
export function setDemo(on: boolean) {
  try {
    if (on) sessionStorage.setItem(KEY, '1');
    else sessionStorage.removeItem(KEY);
  } catch { /* ignore */ }
  window.dispatchEvent(new Event('vex-demo'));
}

/** Showcase plots: places chosen to show different verdicts; the report itself is computed live from the data. */
export const SHOWCASE: { id: string; lat: number; lon: number; en: string; ar: string }[] = [
  { id: 'ruwi', lat: 23.5925, lon: 58.544, en: 'Ruwi, Muscat (city centre)', ar: 'روي، مسقط (وسط المدينة)' },
  { id: 'khuwair', lat: 23.5905, lon: 58.417, en: 'Al Khuwair, Muscat', ar: 'الخوير، مسقط' },
  { id: 'rustaq', lat: 23.392, lon: 57.425, en: 'Rustaq (town)', ar: 'الرستاق (البلدة)' },
  { id: 'nizwa', lat: 22.933, lon: 57.53, en: 'Nizwa outskirts', ar: 'أطراف نزوى' },
  { id: 'sur', lat: 22.566, lon: 59.528, en: 'Sur (coast)', ar: 'صور (الساحل)' },
  { id: 'mountain', lat: 23.237, lon: 57.263, en: 'Jebel Shams slopes', ar: 'سفوح جبل شمس' },
];
export const HIGHLIGHTS: { to: string; en: string; ar: string }[] = [
  { to: '/site/jebel_shams', en: 'Jebel Shams: Moon analog', ar: 'جبل شمس: نظير للقمر' },
  { to: '/site/samail_ophiolite', en: 'Samail Ophiolite: Mars minerals', ar: 'أفيوليت سمائل: معادن المريخ' },
  { to: '/site/umm_as_samim', en: 'Umm as Samim: Mars salts', ar: 'أم السميم: أملاح المريخ' },
  { to: '/scout', en: 'VEX Scout: the drone', ar: 'VEX Scout: الدرون' },
];

/** Files the showcase needs, fetched once so they sit in the service worker's cache. */
export function preloadUrls(base: string): string[] {
  const files = ['data/oman_grid.json', 'data/land_model.json', 'data/oman_places.json', 'data/cell_layers.json', 'data/buildings.json', 'data/roads.json', 'data/sites.json'];
  return files.map((f) => base + f);
}
