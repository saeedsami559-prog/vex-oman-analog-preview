import type { Localized } from '../types';

/**
 * One job per page. The home page directory and the "Continue exploring" links at the end of each page
 * are built from this list, so every page says what only it does and points onward instead of repeating.
 */
export type PageId = 'explorer' | 'scout' | 'log' | 'land' | 'atlas' | 'minerals' | 'methodology' | 'sources' | 'mission' | 'about' | 'present';

export interface PageInfo {
  id: PageId;
  to: string;
  job: Localized;
}

export const PAGES: PageInfo[] = [
  { id: 'explorer', to: '/explorer', job: { en: 'Compare any Omani site with any Mars or Moon target, change the weights, or start from a target and find its best Omani analog.', ar: 'قارن أي موقع عُماني بأي هدف على المريخ أو القمر، وغيّر الأوزان، أو ابدأ من الهدف وابحث عن أقرب موقع عُماني له.' } },
  { id: 'scout', to: '/scout', job: { en: 'VEX Scout: screen all of Oman for Mars and Moon terrain, then fly a virtual drone over any cell, scan it and get a GO / NO-GO.', ar: 'VEX Scout: مسح عُمان كلها بحثاً عن تضاريس تشبه المريخ والقمر، ثم الطيران بدرون افتراضي فوق أي مربع ومسحه والحصول على قرار جاهز أو غير جاهز.' } },
  { id: 'log', to: '/log', job: { en: 'The mission log: every drone flight with its route, photos, decision and the AI\'s explanation of why a place suits a Moon or Mars rehearsal (or why not), ready to print.', ar: 'سجل البعثة: كل رحلة درون بمسارها وصورها وقرارها، وشرح الذكاء الاصطناعي لماذا يناسب المكان تدريباً للقمر أو المريخ أو لماذا لا يناسب، جاهز للطباعة.' } },
  { id: 'land', to: '/land', job: { en: 'VEX Land: check a plot before you drive there. An AI trained on 615,453 Omani buildings, flood, slope, road and heat checks, an Arabic assistant and a drone flight over your planned house.', ar: 'VEX Land: افحص أرضك قبل أن تذهب إليها. ذكاء اصطناعي تدرّب على 615,453 مبنى في عُمان، وفحوص السيول والانحدار والطريق والحرارة، ومساعد يجيب بالعربية، وطيران بالدرون فوق بيتك المخطط.' } },
  { id: 'atlas', to: '/atlas', job: { en: "Oman among the world's analog sites: challenge categories, a new cave candidate, field climate and NASA's Moon base regions.", ar: 'عُمان بين المواقع المماثلة في العالم: فئات التحدي، ومرشّح كهف جديد، ومناخ العمل الميداني، ومناطق قاعدة القمر لدى ناسا.' } },
  { id: 'minerals', to: '/minerals', job: { en: 'What serpentine, carbonate, chloride and olivine are, why they matter on Mars, and how strongly each site shows them.', ar: 'ما السربنتين والكربونات والكلوريد والأوليفين، ولماذا تهم على المريخ، وما قوة ظهورها في كل موقع.' } },
  { id: 'methodology', to: '/methodology', job: { en: 'The formula, the validation, the weight sensitivity test and the limits behind every score.', ar: 'المعادلة والتحقق واختبار حساسية الأوزان والحدود وراء كل درجة.' } },
  { id: 'sources', to: '/sources', job: { en: 'Every dataset and product ID, which values are missing and why, plus JSON and CSV downloads.', ar: 'كل مجموعة بيانات ومعرّف منتج، والقيم الناقصة وسببها، مع تنزيل JSON و CSV.' } },
  { id: 'mission', to: '/mission', job: { en: 'A nine-day field-campaign concept that tests the scores on the ground in the best season.', ar: 'تصوّر لحملة ميدانية من تسعة أيام تختبر الدرجات على الأرض في أنسب موسم.' } },
  { id: 'about', to: '/about', job: { en: 'The challenge and how each part is answered, Team VEX, use of AI, and how to cite the project.', ar: 'التحدي وكيف أجبنا عن كل جزء منه، وفريق VEX، واستخدام الذكاء الاصطناعي، وكيفية الاستشهاد بالمشروع.' } },
  { id: 'present', to: '/present', job: { en: 'The pitch deck: seven slides you can page through here or download as a PowerPoint file.', ar: 'العرض التقديمي: سبع شرائح تتصفحها هنا أو تنزّلها كملف PowerPoint.' } },
];

/** Where each page sends the reader next. Keys are page ids, plus 'site' for site pages. */
export const NEXT: Record<PageId | 'site', PageId[]> = {
  explorer: ['scout', 'atlas'],
  scout: ['land', 'log'],
  log: ['scout', 'land'],
  land: ['scout', 'methodology'],
  atlas: ['mission', 'explorer'],
  minerals: ['explorer', 'sources'],
  methodology: ['sources', 'explorer'],
  sources: ['methodology', 'about'],
  mission: ['scout', 'about'],
  about: ['present', 'methodology'],
  present: ['explorer', 'about'],
  site: ['mission', 'minerals'],
};

export const pageInfo = (id: PageId) => PAGES.find((p) => p.id === id)!;
