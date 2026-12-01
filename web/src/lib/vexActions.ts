/**
 * What VEX can do on the site when a visitor asks: open any page, go to a place in VEX Scout, switch the Moon or
 * Mars view, a map layer or the colouring, fly the drone (take off, scan, photo, mark, survey, land, come home),
 * check a plot of land or site a tower at a place. Only things the visitor could do with a click: nothing leaves
 * the browser and nothing is changed on any server.
 *
 * parseCommand understands plain commands in Arabic and English without the AI (fast, and it works when the AI is
 * busy); the AI may also return the same actions, which cleanActions checks. Places come from the project's own
 * sites and the GeoNames towns of Oman, never from a guess. Pure; tested in vexActions.test.ts.
 */

export const PAGES = ['home', 'explorer', 'atlas', 'scout', 'land', 'tower', 'log', 'companies', 'play', 'live', 'trust', 'learn', 'privacy', 'about', 'sources', 'methodology', 'minerals', 'mission', 'present'] as const;
export type PageId = (typeof PAGES)[number];
export const LENSES = ['satellite', 'relief', 'hazard', 'cover', 'slope', 'mars'] as const;
export type LensId = (typeof LENSES)[number];
export const DRONE = ['takeoff', 'land', 'home', 'scan', 'photo', 'mark', 'survey', 'cine'] as const;
export type DroneDo = (typeof DRONE)[number];
export const COLORS = ['rules', 'verdict', 'ai'] as const;
export const NASA = ['past', 'today', 'rain', 'lights'] as const;

export interface VexAction {
  type: 'open' | 'scout' | 'drone' | 'land' | 'tower' | 'start';
  /** start: where the drone is now */
  here?: boolean;
  /** start: back to the default (Muscat) */
  reset?: boolean;
  page?: PageId;
  place?: string; // as the visitor wrote it
  name?: string; // the matched place, in the visitor's language
  lat?: number;
  lon?: number;
  body?: 'moon' | 'mars';
  lens?: LensId;
  color?: (typeof COLORS)[number];
  do?: DroneDo;
  nasa?: (typeof NASA)[number];
  flood?: boolean;
}

/** A place VEX can go to: the project's sites and Oman's towns. */
export interface GazPlace { en: string; ar: string | null; lat: number; lon: number; rank: number }

/** Oman, with a margin: coordinates outside it are not accepted. */
export const inOman = (lat: number, lon: number) => lat >= 16 && lat <= 27 && lon >= 51.5 && lon <= 60.5;

// ---------------------------------------------------------------- text
/** Lower case, Arabic letters unified (hamzas, taa marbuta, alef maqsura), vowel marks and tatweel removed. */
export function norm(s: string): string {
  return s.toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}.,\s-]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}
/** Words, with the Arabic article and a leading و/ب/ل/ف (and, in, to) taken off long enough words. */
export function words(s: string): string[] {
  return norm(s).split(/[\s,،-]+/).filter(Boolean).map((w) => {
    let x = w;
    if (/^[وبفل]ال/.test(x) && x.length > 4) x = x.slice(1);
    if (/^ال/.test(x) && x.length > 3) x = x.slice(2);
    else if (/^لل/.test(x) && x.length > 3) x = x.slice(2);
    return x;
  });
}

// ---------------------------------------------------------------- places
/** The names of a project site ("Jebel Shams / Wadi Ghul") as separate names. */
export function siteNames(name: { en: string; ar: string }): { en: string[]; ar: string[] } {
  const split = (s: string) => s.split(/[/()]/).map((x) => x.trim()).filter((x) => x.length > 2);
  return { en: split(name.en), ar: split(name.ar) };
}

/** Places from the project sites (first) and the towns ([en, ar, lat, lon, rank]). */
export function gazetteer(sites: { name: { en: string; ar: string }; lat: number; lon: number }[], towns: [string, string | null, number, number, number][]): GazPlace[] {
  const out: GazPlace[] = [];
  for (const s of sites) {
    const n = siteNames(s.name);
    const k = Math.max(n.en.length, n.ar.length);
    for (let i = 0; i < k; i++) out.push({ en: n.en[i] ?? n.en[0], ar: n.ar[i] ?? n.ar[0] ?? null, lat: s.lat, lon: s.lon, rank: 9 });
  }
  for (const [en, ar, lat, lon, rank] of towns) out.push({ en, ar, lat, lon, rank });
  return out;
}

/** The place named in `text`: the longest name found word for word, then the more important place. */
export function findPlace(text: string, gaz: GazPlace[]): { place: GazPlace; said: string } | null {
  const tw = words(text);
  const joined = ` ${tw.join(' ')} `;
  // "لمسقط", "بنزوى", "وصور": the same words without a one-letter prefix (to, in, and)
  const bare = ` ${tw.map((w) => (/^[وبلف]/.test(w) && w.length > 3 ? w.slice(1) : w)).join(' ')} `;
  let best: { place: GazPlace; said: string; len: number } | null = null;
  for (const p of gaz) {
    for (const name of [p.en, p.ar]) {
      if (!name) continue;
      const nw = words(name);
      const key = nw.join(' ');
      // short names (one short word) only for real towns, so ordinary words are not taken for villages
      if (!key || key.length < 3 || (nw.length === 1 && key.length < 4 && p.rank < 2) || (p.rank === 0 && nw.length === 1 && key.length < 6)) continue;
      if (STOP.has(key)) continue;
      if (!joined.includes(` ${key} `) && !bare.includes(` ${key} `)) continue;
      // a name that is also a common word ("صور": photograph / the town of Sur) only after "to, in, near"
      if (AMBIG.has(key) && !new RegExp(` (الي|الى|في|نحو|عند|قرب|مدينه|ولايه|to|in|near|at|over) ${key} `).test(joined) && !tw.some((w) => /^[لب]/.test(w) && w.slice(1) === key)) continue;
      const len = key.length + p.rank * 0.5;
      if (!best || len > best.len) best = { place: p, said: name, len };
    }
  }
  return best ? { place: best.place, said: best.said } : null;
}
const AMBIG = new Set(['صور']);
// words that are also names of small places in Oman
const STOP = new Set(['go', 'open', 'land', 'home', 'mars', 'moon', 'scan', 'tower', 'drone', 'map', 'live', 'play', 'mark', 'photo', 'sur me', 'قمر', 'مريخ', 'خريطه', 'برج', 'درون', 'صوره', 'خطر', 'ارض', 'وادي', 'جبل', 'رمل', 'رمال', 'صحراء', 'مسح']);

// ---------------------------------------------------------------- commands
const GO = /(^| )(go|goto|open|show|take me|bring me|navigate|fly|head|move|switch|zoom|select|pick|choose|اذهب|ذهب|روح|رح|انتقل|افتح|افتحي|خذني|وديني|ودني|اعرض|اعرضي|طر|طير|حلق|انطلق|توجه|سافر|اختر|اختار|حدد|انقلني|ورني|وريني|ارني|اريني|شغل|غير|حول|ابي|ابغي|ابغى|اريد|بدي)( |$)/;
const ASK = /^(what|why|how|who|when|where is|is |are |does|do |can |which|ما |ماذا|لماذا|ليش|كيف|من |متي|هل|اي |ايش|وش|شو|كم )/;
const PAGE_WORDS: [PageId, RegExp][] = [
  ['tower', /(tower|telecom|برج|ابراج|الابراج|البرج)/],
  ['land', /(check (my )?land|my land|plot|افحص (ال)?ارض|فحص (ال)?ارض|ارضي|قطعه ارض|قطعه|تحقق من (ال)?ارض|افحص ارضي)/],
  ['scout', /(scout|سكاوت|سكوت|كشاف|vex code|فيكس كود|فيكس سكاوت|فيكس سكوت)/],
  ['explorer', /(explorer|المستكشف|مستكشف|قارن|compare)/],
  ['atlas', /(atlas|اطلس|الاطلس)/],
  ['log', /(flight log|mission log|my flights|سجل|رحلاتي)/],
  ['companies', /(compan|شركات|الشركات)/],
  ['play', /(play|game|العب|لعبه|العاب|الالعاب)/],
  ['live', /(live|مباشر|الان من ناسا|محطه الفضاء|space station|iss)/],
  ['trust', /(trust|validation|الثقه|موثوقيه|التحقق من الدقه|دقه النموذج)/],
  ['learn', /(learn|lesson|تعلم|التعلم|دروس|الدروس)/],
  ['privacy', /(privacy|الخصوصيه|خصوصيه)/],
  ['about', /(about|team|عن المشروع|الفريق|من نحن)/],
  ['sources', /(sources|data sources|المصادر|مصادر البيانات)/],
  ['methodology', /(method|المنهجيه|منهجيه|الطريقه)/],
  ['minerals', /(mineral|المعادن|معادن)/],
  ['mission', /(the mission|mission page|صفحه المهمه|المهمه)/],
  ['present', /(presentation|present mode|العرض التقديمي|وضع العرض)/],
  ['home', /(home|start page|main page|الرئيسيه|البدايه|الصفحه الاولي)/],
];
const DRONE_WORDS: [DroneDo, RegExp][] = [
  ['takeoff', /(take ?off|lift off|launch the drone|اقلع|اقلاع|ارتفع|طير الدرون|شغل الدرون)/],
  ['home', /(return home|come back|rth|go home|ارجع للقاعده|عد للقاعده|ارجع الي القاعده|عد الي القاعده|العوده للقاعده|ارجع للبيت)/],
  ['land', /(land the drone|land now|^land$|اهبط|هبوط|انزل|نزل الدرون)/],
  ['scan', /(scan|survey this|analy[sz]e (the )?(ground|cell|square)|افحص المكان|افحص المربع|افحص هنا|امسح المكان|افحص التضاريس|حلل المكان|^افحص$|فحص المكان|قيم المكان)/],
  ['photo', /(photo|picture|snapshot|التقط|صوره|صور لي|خذ صوره|(^| )و?صور( |$))/],
  ['mark', /(mark|marker|pin|علامه|ضع علامه|علم المكان)/],
  ['survey', /(auto ?survey|survey flight|automatic|مسح تلقائي|مسح اوتوماتيكي|طيران تلقائي|جوله تلقائيه)/],
  ['cine', /(cinematic|cinema|سينمائي|سينما)/],
];
const LENS_WORDS: [LensId, RegExp][] = [
  ['hazard', /(hazard|danger|risk|خطر|الخطر|خطيره|الخطيره|المخاطر)/],
  ['relief', /(relief|terrain|elevation|تضاريس|التضاريس|الارتفاع)/],
  ['slope', /(slope|steep|انحدار|الانحدار|الميل)/],
  ['cover', /(land ?cover|vegetation|غطاء|الغطاء|الغطاء الارضي)/],
  ['satellite', /(satellite|قمر صناعي|اقمار صناعيه|الاقمار الصناعيه|صور فضائيه)/],
  ['mars', /(mars colou?rs|الوان المريخ|لون المريخ)/],
];

/** Did the visitor ask what VEX did? */
export const asksWhatDone = (text: string) => /(what (did|have) you (do|done)|what you did|your last actions|ماذا فعلت|ماذا عملت|ايش سويت|وش سويت|شو عملت|اخر ما فعلت|اخر الاشياء|ما الذي فعلته|ماذا نفذت)/.test(norm(text));

/**
 * The actions in a plain command, or null when the text is a question rather than a command. `gaz` gives the
 * places; an unknown place name is left to the AI.
 */
export function parseCommand(text: string, gaz: GazPlace[], ar = /[\u0600-\u06FF]/.test(text)): VexAction[] | null {
  const n = norm(text);
  if (!n) return null;
  const go = GO.test(` ${n} `.replace(/^ | $/g, '')) || GO.test(n);
  const drone = DRONE_WORDS.filter(([, re]) => re.test(n)).map(([d]) => d);
  // a question ("what is the hazard layer?") is for the answer, not a command
  if (ASK.test(n) && !go) return null;
  const page = PAGE_WORDS.find(([, re]) => re.test(n))?.[0] ?? null;
  const lens = LENS_WORDS.find(([, re]) => re.test(n))?.[0];
  const satellite = lens === 'satellite';
  const body = /(mars|المريخ|مريخ)/.test(n) && lens !== 'mars' ? 'mars' : /(moon|lunar|القمر|قمر)/.test(n) && !satellite ? 'moon' : undefined;
  const color = /(verdict|go.?no.?go|صالح|القرار|قرار)/.test(n) ? 'verdict' : /(ai colou?r|ai layer|بالذكاء الاصطناعي|ذكاء اصطناعي)/.test(n) ? 'ai' as const : undefined;
  const coords = /(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)/.exec(n);
  let place: VexAction | null = null;
  if (coords && inOman(+coords[1], +coords[2])) place = { type: 'scout', lat: +coords[1], lon: +coords[2], place: `${coords[1]}, ${coords[2]}` };
  else {
    const f = findPlace(text, gaz);
    if (f) place = { type: 'scout', lat: f.place.lat, lon: f.place.lon, place: f.said, name: ar ? f.place.ar ?? f.place.en : f.place.en };
  }
  // "صور" was the town of Sur, not "take a photo"
  if (place?.lat != null && words(place.place ?? '').join(' ') === 'صور') drone.splice(drone.indexOf('photo') >>> 0, drone.includes('photo') ? 1 : 0);
  const flood = /(flood|سيول|سيل|فيضان)/.test(n);
  const nasa = /(rain|امطار|المطر|مطر)/.test(n) ? 'rain' : /(night lights|lights|اضواء|الاضواء|ليلا)/.test(n) ? 'lights' : /(past|1990|in the past|قديما|زمان|قبل سنوات)/.test(n) ? 'past' : undefined;

  // the start point of VEX Scout: "make Nizwa the start point", "start from here", "reset the start point"
  if (/(start ?point|starting point|launch point|start from|take ?off point|home point|نقطه (ال)?انطلاق|نقطه (ال)?بدايه|نقطه (ال)?اقلاع|مكان (ال)?انطلاق|ابدا من|انطلق دائما)/.test(n)) {
    if (/(reset|default|back to muscat|الافتراضي|اعد ضبط|اعاده ضبط|ارجع(ها)? (الي|ل)?(ال)?افتراضي|ارجع(ها)? لمسقط)/.test(n)) return [{ type: 'start', reset: true }];
    if (place) return [{ type: 'start', lat: place.lat, lon: place.lon, place: place.place, name: place.name }];
    if (/(here|this (spot|place)|where the drone is|هنا|هذا المكان|هذه النقطه|مكان الدرون|موقع الدرون|الحالي)/.test(n)) return [{ type: 'start', here: true }];
  }
  // check a plot / site a tower at a place
  if ((page === 'land' || page === 'tower') && place) {
    return [{ type: page, lat: place.lat, lon: place.lon, place: place.place, name: place.name, ...(page === 'land' && flood ? { flood: true } : {}), ...(nasa ? { nasa } : {}) }];
  }
  if (!go && !drone.length && !(place && (lens || body))) return null;
  // a page other than Scout, with nothing to do on the map
  if (page && page !== 'scout' && !drone.length && !lens && !(place && page === 'home')) return [{ type: 'open', page }];
  const out: VexAction[] = [];
  // drone orders alone need no separate Scout step (they open Scout themselves)
  if (place || lens || body || color || (page === 'scout' && !drone.length)) {
    const a: VexAction = { type: 'scout', ...(place ?? {}) };
    if (body) a.body = body;
    if (lens) a.lens = lens;
    if (color) a.color = color;
    a.type = 'scout';
    out.push(a);
  }
  for (const d of drone) out.push({ type: 'drone', do: d });
  return out.length ? out : null;
}

/** The AI's actions, checked: known types and values only, places inside Oman, at most 6. */
export function cleanActions(raw: unknown): VexAction[] {
  if (!Array.isArray(raw)) return [];
  const out: VexAction[] = [];
  const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);
  for (const r of raw.slice(0, 6)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const type = pick(o.type, ['open', 'scout', 'drone', 'land', 'tower', 'start'] as const);
    if (!type) continue;
    const a: VexAction = { type };
    const page = pick(o.page, PAGES);
    if (page) a.page = page;
    if (typeof o.place === 'string' && o.place.trim()) a.place = o.place.trim().slice(0, 60);
    const lat = Number(o.lat), lon = Number(o.lon);
    if (o.lat != null && o.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && inOman(lat, lon)) { a.lat = lat; a.lon = lon; }
    const body = pick(o.body, ['moon', 'mars'] as const); if (body) a.body = body;
    const lens = pick(o.lens, LENSES); if (lens) a.lens = lens;
    const color = pick(o.color, COLORS); if (color) a.color = color;
    const d = pick(o.do, DRONE); if (d) a.do = d;
    const nasa = pick(o.nasa, NASA); if (nasa) a.nasa = nasa;
    if (o.flood === true) a.flood = true;
    if (o.here === true) a.here = true;
    if (o.reset === true) a.reset = true;
    if (type === 'open' && !a.page) continue;
    if (type === 'drone' && !a.do) continue;
    out.push(a);
  }
  return out;
}

/** Give each action a place from the gazetteer when it names one; drop land/tower actions without a place. */
export function resolveActions(actions: VexAction[], gaz: GazPlace[], ar: boolean): VexAction[] {
  return actions.map((a) => {
    if (a.lat != null || !a.place) return a;
    const f = findPlace(a.place, gaz);
    return f ? { ...a, lat: f.place.lat, lon: f.place.lon, name: ar ? f.place.ar ?? f.place.en : f.place.en } : a;
  }).filter((a) => !((a.type === 'land' || a.type === 'tower' || (a.type === 'start' && !a.here && !a.reset)) && a.lat == null));
}

/** Where an action takes the visitor (a hash route), or null when it is done on the page itself. */
export function actionRoute(a: VexAction): string | null {
  const ll = a.lat != null && a.lon != null ? `&lat=${a.lat.toFixed(5)}&lon=${a.lon.toFixed(5)}` : '';
  if (a.type === 'land') return `/scout?tab=land${ll}${a.flood ? '&flood=1' : ''}${a.nasa ? `&nasa=${a.nasa}` : ''}`;
  if (a.type === 'tower') return `/scout?tab=tower${ll}${a.nasa ? `&nasa=${a.nasa}` : ''}`;
  if (a.type === 'scout' || a.type === 'drone' || a.type === 'start') return '/scout';
  if (a.type === 'open' && a.page) return a.page === 'home' ? '/' : a.page === 'land' ? '/scout?tab=land' : a.page === 'tower' ? '/scout?tab=tower' : `/${a.page}`;
  return null;
}
