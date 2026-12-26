import type { Localized } from '../types';

/**
 * One job per page. The home page directory and the "Continue exploring" links at the end of each page
 * are built from this list, so every page says what only it does and points onward instead of repeating.
 */
export type PageId = 'explorer' | 'scout' | 'log' | 'companies' | 'atlas' | 'minerals' | 'methodology' | 'sources' | 'mission' | 'about' | 'present' | 'play' | 'live' | 'trust' | 'learn' | 'field';

export interface PageInfo {
  id: PageId;
  to: string;
  job: Localized;
}

export const PAGES: PageInfo[] = [
  { id: 'explorer', to: '/explorer', job: { en: 'Compare any Omani site with any Mars or Moon target, change the weights, or start from a target and find its best Omani analog.', ar: 'قارن أي موقع عُماني بأي هدف على المريخ أو القمر، وغيّر الأوزان، أو ابدأ من الهدف وابحث عن أقرب موقع عُماني له.' } },
  { id: 'scout', to: '/scout', job: { en: 'VEX Scout: screen all of Oman for Mars and Moon terrain and fly a virtual drone over it; check a plot of land before you drive there; or site a telecom tower by line of sight.', ar: 'VEX Scout: مسح عُمان كلها بحثاً عن تضاريس تشبه المريخ والقمر والطيران فوقها بدرون افتراضي، وفحص أرضك قبل أن تذهب إليها، واختيار موقع برج اتصالات بخط الرؤية.' } },
  { id: 'log', to: '/log', job: { en: 'The mission log: every drone flight with its route, photos, decision and the AI\'s explanation of why a place suits a Moon or Mars rehearsal (or why not), ready to print.', ar: 'سجل البعثة: كل رحلة درون بمسارها وصورها وقرارها، وشرح الذكاء الاصطناعي لماذا يناسب المكان تدريباً للقمر أو المريخ أو لماذا لا يناسب، جاهز للطباعة.' } },
  { id: 'companies', to: '/companies', job: { en: 'For companies and partners: how the same open data screens plots for landowners, sites telecom towers, checks access and flood risk for remote sites, and where Omani Earth-observation could take over. A prototype looking for partners.', ar: 'للشركات والشركاء: كيف تفرز البيانات المفتوحة نفسها الأراضي لملّاكها، وتختار مواقع أبراج الاتصالات، وتفحص الطرق وخطر السيول للمواقع البعيدة، وأين يمكن لرصد الأرض العُماني أن يحلّ محل الصور الأجنبية. نموذج أولي يبحث عن شركاء.' } },
  { id: 'atlas', to: '/atlas', job: { en: "Oman among the world's analog sites: challenge categories, a new cave candidate, field climate and NASA's Moon base regions.", ar: 'عُمان بين المواقع المماثلة في العالم: فئات التحدي، ومرشّح كهف جديد، ومناخ العمل الميداني، ومناطق قاعدة القمر لدى ناسا.' } },
  { id: 'minerals', to: '/minerals', job: { en: 'What serpentine, carbonate, chloride and olivine are, why they matter on Mars, and how strongly each site shows them.', ar: 'ما السربنتين والكربونات والكلوريد والأوليفين، ولماذا تهم على المريخ، وما قوة ظهورها في كل موقع.' } },
  { id: 'methodology', to: '/methodology', job: { en: 'The formula, the validation, the weight sensitivity test and the limits behind every score.', ar: 'المعادلة والتحقق واختبار حساسية الأوزان والحدود وراء كل درجة.' } },
  { id: 'sources', to: '/sources', job: { en: 'Every dataset and product ID, which values are missing and why, plus JSON and CSV downloads.', ar: 'كل مجموعة بيانات ومعرّف منتج، والقيم الناقصة وسببها، مع تنزيل JSON و CSV.' } },
  { id: 'mission', to: '/mission', job: { en: 'A nine-day field-campaign concept that tests the scores on the ground in the best season.', ar: 'تصوّر لحملة ميدانية من تسعة أيام تختبر الدرجات على الأرض في أنسب موسم.' } },
  { id: 'about', to: '/about', job: { en: 'The challenge and how each part is answered, Team VEX, use of AI, and how to cite the project.', ar: 'التحدي وكيف أجبنا عن كل جزء منه، وفريق VEX، واستخدام الذكاء الاصطناعي، وكيفية الاستشهاد بالمشروع.' } },
  { id: 'trust', to: '/trust', job: { en: 'Can we trust the results? The AI tested on analog sites it never saw, the land model\'s spatial cross-validation, the method checks and the limits, read live from the data.', ar: 'هل نثق بالنتائج؟ الذكاء الاصطناعي مُختبَر على مواقع نظيرة لم يرها، والتحقق المكاني لنموذج الأرض، وفحوص الطريقة وحدودها، مقروءة مباشرة من البيانات.' } },
  { id: 'field', to: '/field', job: { en: 'Field check mode: record slope, ground, water and access on the ground (works offline), then compare with what the satellites predicted.', ar: 'وضع التحقق الميداني: سجّل الانحدار والأرض والماء والوصول على الأرض (يعمل بدون إنترنت)، ثم قارنه بما توقعته الأقمار الصناعية.' } },
  { id: 'learn', to: '/learn', job: { en: 'For teachers: a ready 45-minute lesson for Omani schools that uses this site, with questions and an exit ticket.', ar: 'للمعلمين: درس جاهز من 45 دقيقة لمدارس عُمان يستخدم هذا الموقع، مع أسئلة وبطاقة خروج.' } },
  { id: 'live', to: '/live', job: { en: 'NASA live over Oman: when the space station crosses your sky tonight, Perseverance\'s newest pictures, natural events near Oman, and your own observations beside NASA\'s satellite view.', ar: 'ناسا مباشرة فوق عُمان: متى تعبر محطة الفضاء سماءك الليلة، وأحدث صور Perseverance، والأحداث الطبيعية قرب عُمان، ومشاهداتك بجانب منظر أقمار ناسا.' } },
  { id: 'play', to: '/play', job: { en: 'A game: guess Earth, Mars or the Moon from grey NASA images of real places, and learn why Omani deserts stand in for other worlds.', ar: 'لعبة: خمّن الأرض أو المريخ أو القمر من صور ناسا رمادية لأماكن حقيقية، وتعلّم لماذا تنوب صحارى عُمان عن عوالم أخرى.' } },
  { id: 'present', to: '/present', job: { en: 'The pitch deck: seven slides you can page through here or download as a PowerPoint file.', ar: 'العرض التقديمي: سبع شرائح تتصفحها هنا أو تنزّلها كملف PowerPoint.' } },
];

/** Where each page sends the reader next. Keys are page ids, plus 'site' for site pages. */
export const NEXT: Record<PageId | 'site', PageId[]> = {
  play: ['explorer', 'scout'],
  live: ['play', 'scout'],
  trust: ['methodology', 'sources'],
  learn: ['play', 'live'],
  explorer: ['scout', 'atlas'],
  scout: ['companies', 'log'],
  log: ['scout', 'companies'],
  companies: ['scout', 'about'],
  atlas: ['mission', 'explorer'],
  minerals: ['explorer', 'sources'],
  methodology: ['sources', 'explorer'],
  sources: ['methodology', 'about'],
  mission: ['field', 'scout'],
  field: ['trust', 'mission'],
  about: ['present', 'methodology'],
  present: ['explorer', 'about'],
  site: ['mission', 'minerals'],
};

export const pageInfo = (id: PageId) => PAGES.find((p) => p.id === id)!;
