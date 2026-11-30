/**
 * "Earth, Mars or the Moon?": real NASA images of real places, shown in grey so colour gives nothing away.
 * Earth: Landsat WELD/GLS 2000 true colour from NASA GIBS (Omani analog sites and famous analog sites);
 * Mars: Viking MDIM 2.1 colour mosaic (232 m) from NASA Mars Trek; Moon: LRO WAC global mosaic from NASA Moon
 * Trek. Places and tile maths are tested in analogGame.test.ts.
 */
export type Body = 'earth' | 'mars' | 'moon';
export interface Place { id: string; body: Body; lat: number; lon: number; en: string; ar: string }

export const PLACES: Place[] = [
  { id: 'samail', body: 'earth', lat: 22.9, lon: 58.45, en: 'Samail Ophiolite, Oman', ar: 'أفيوليت سمائل، عُمان' },
  { id: 'ummassamim', body: 'earth', lat: 21.3, lon: 56.0, en: 'Umm as Samim salt flat, Oman', ar: 'سبخة أم السميم، عُمان' },
  { id: 'sharqiya', body: 'earth', lat: 21.9, lon: 58.8, en: 'Sharqiya Sands, Oman', ar: 'رمال الشرقية، عُمان' },
  { id: 'jebelshams', body: 'earth', lat: 23.24, lon: 57.26, en: 'Jebel Shams, Oman', ar: 'جبل شمس، عُمان' },
  { id: 'dhofar', body: 'earth', lat: 18.8, lon: 55.4, en: 'Dhofar desert (AMADEE-18 site), Oman', ar: 'صحراء ظفار (موقع AMADEE-18)، عُمان' },
  { id: 'meteor', body: 'earth', lat: 35.03, lon: -111.02, en: 'Meteor Crater, Arizona', ar: 'فوهة النيزك، أريزونا' },
  { id: 'deathvalley', body: 'earth', lat: 36.5, lon: -117.1, en: 'Death Valley, California', ar: 'وادي الموت، كاليفورنيا' },
  { id: 'wadirum', body: 'earth', lat: 29.57, lon: 35.42, en: 'Wadi Rum, Jordan (filmed as Mars)', ar: 'وادي رم، الأردن (صُوّر فيه المريخ سينمائياً)' },
  { id: 'jezero', body: 'mars', lat: 18.44, lon: 77.45, en: 'Jezero Crater (Perseverance)', ar: 'فوهة Jezero (مركبة Perseverance)' },
  { id: 'gale', body: 'mars', lat: -5.4, lon: 137.8, en: 'Gale Crater (Curiosity)', ar: 'فوهة Gale (مركبة Curiosity)' },
  { id: 'nili', body: 'mars', lat: 22.0, lon: 76.5, en: 'Nili Fossae', ar: 'Nili Fossae' },
  { id: 'candor', body: 'mars', lat: -6.5, lon: -71.0, en: 'Candor Chasma, Valles Marineris', ar: 'Candor Chasma، وادي مارينر' },
  { id: 'olympus', body: 'mars', lat: 18.65, lon: -133.8, en: 'Olympus Mons summit', ar: 'قمة أوليمبوس مونس' },
  { id: 'tycho', body: 'moon', lat: -43.3, lon: -11.2, en: 'Tycho crater', ar: 'فوهة تيخو' },
  { id: 'copernicus', body: 'moon', lat: 9.6, lon: -20.1, en: 'Copernicus crater', ar: 'فوهة كوبرنيكوس' },
  { id: 'hadley', body: 'moon', lat: 26.1, lon: 3.6, en: 'Hadley Rille (Apollo 15)', ar: 'أخدود هادلي (أبولو 15)' },
  { id: 'tranquillity', body: 'moon', lat: 0.67, lon: 23.47, en: 'Sea of Tranquillity (Apollo 11)', ar: 'بحر الهدوء (أبولو 11)' },
  { id: 'aristarchus', body: 'moon', lat: 23.7, lon: -47.4, en: 'Aristarchus plateau', ar: 'هضبة أريستارخوس' },
];

/** Web-Mercator tile (GIBS) and plate carrée tile (Trek: 2^(z+1) x 2^z tiles from 90°N, 180°W). */
export const mercTile = (lat: number, lon: number, z: number) => {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
  return { x: Math.floor(((lon + 180) / 360) * n), y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n) };
};
export const eqTile = (lat: number, lon: number, z: number) => {
  const d = 180 / 2 ** z;
  return { col: Math.floor((lon + 180) / d), row: Math.floor((90 - lat) / d) };
};

export function imageOf(p: Place): { url: string; credit: string } {
  if (p.body === 'earth') {
    const { x, y } = mercTile(p.lat, p.lon, 10);
    return { url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/2000-12-01/GoogleMapsCompatible_Level12/10/${y}/${x}.jpg`, credit: 'NASA GIBS · Landsat WELD/GLS 2000' };
  }
  if (p.body === 'mars') {
    const { col, row } = eqTile(p.lat, p.lon, 7);
    return { url: `https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/7/${row}/${col}.jpg`, credit: 'NASA Mars Trek · Viking MDIM 2.1' };
  }
  const { col, row } = eqTile(p.lat, p.lon, 7);
  return { url: `https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm/7/${row}/${col}.jpg`, credit: 'NASA Moon Trek · LRO WAC' };
}

/** A game: `n` places, shuffled with a seed, never two of the same place. */
export function makeGame(n: number, seed: number): Place[] {
  const a = [...PLACES];
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, Math.min(n, a.length));
}
