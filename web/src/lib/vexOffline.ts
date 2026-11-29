/**
 * VEX's built-in answers: like the Smart Plant Pot's Ask Sprout without a key, VEX answers the common
 * questions on its own, from the page's data, with no AI and no network. Used when the AI is off, busy or
 * unreachable. Every answer is put together from the same numbers the page shows; anything it cannot answer
 * returns null, and VEX says what it can answer instead. Tested in vexOffline.test.ts.
 */
export type OfflineMood = 'happy' | 'excited' | 'worried' | 'thinking' | 'unsure';
export interface OfflineAnswer { answer: string; mood: OfflineMood; point_to?: string }

interface SiteBest { target: string; similarity_pct: number }
interface Ctx {
  project?: { sites?: { name: string; best_mars?: SiteBest | null; best_moon?: SiteBest | null }[]; datasets?: string[] };
  page?: Record<string, unknown> | null;
}

const has = (q: string, re: RegExp) => re.test(q.toLowerCase());
const AR = (lang: string) => lang === 'ar';

/** A check of the land or tower report by topic, if the page holds one. */
function checkOf(page: Record<string, unknown> | null | undefined, topic: string) {
  const checks = (page?.checks ?? page?.site_checks) as { topic: string; level: string; finding: string }[] | undefined;
  return checks?.find((c) => c.topic === topic) ?? null;
}

export function offlineAnswer(question: string, lang: string, pageName: string, ctx: Ctx): OfflineAnswer | null {
  const q = question.trim();
  const ar = AR(lang);
  const page = ctx.page ?? null;
  const sites = ctx.project?.sites ?? [];
  const reminder = ar ? ' هذا فرز أولي من بيانات الأقمار الصناعية، وليس فحص تربة ولا تصريحاً.' : ' This is a first screening from satellite data, not a soil test or a permit.';

  // ---------- the land report
  if (page && 'verdict' in page && pageName === 'scout-land') {
    const topic = has(q, /flood|wadi|rain|water|سيول|سيل|وادي|واد|مطر|أمطار|فيضان|ماء/) ? 'flood'
      : has(q, /car|road|reach|access|drive|track|سيارة|طريق|وصول|تصل|يصل|شارع/) ? 'access'
        : has(q, /slope|steep|flat|hill|انحدار|منحدر|مستوية|مستوي|جبل/) ? 'slope'
          : has(q, /heat|hot|temperature|sun|حرارة|حار|الحر|شمس/) ? 'heat' : null;
    if (topic) {
      const c = checkOf(page, topic);
      if (c) return { answer: c.finding + (topic === 'flood' && c.level !== 'ok' ? reminder : ''), mood: c.level === 'bad' ? 'worried' : c.level === 'warn' ? 'thinking' : 'happy', point_to: `check-${topic}` };
    }
    if (has(q, /why|score|percent|top|rank|model|لماذا|ليش|درجة|تقييم|نسبة|النموذج/)) {
      const m = page.model as { top_percent?: number; factors_up?: { label?: string; feature: string }[]; factors_down?: { label?: string; feature: string }[] } | undefined;
      const up = (m?.factors_up ?? []).map((f) => f.label ?? f.feature).slice(0, 2).join(ar ? ' و' : ' and ');
      const down = (m?.factors_down ?? []).map((f) => f.label ?? f.feature).slice(0, 2).join(ar ? ' و' : ' and ');
      const answer = ar
        ? `يضع النموذج هذه الأرض ضمن أفضل ${m?.top_percent ?? '–'}% من أراضي عُمان شبهاً بالأماكن المبنية.${up ? ` رفعها: ${up}.` : ''}${down ? ` خفّضها: ${down}.` : ''} الفحوص الثابتة (السيول والانحدار والطريق والحرارة) تأتي قبل الدرجة.`
        : `The model puts this plot in the top ${m?.top_percent ?? '–'}% of Oman's land for looking built-on.${up ? ` Pushing it up: ${up}.` : ''}${down ? ` Pulling it down: ${down}.` : ''} The fixed checks (floods, slope, road, heat) come before the score.`;
      return { answer, mood: 'thinking', point_to: 'score' };
    }
    if (has(q, /build|suitable|good|buy|safe|ok|بناء|ابني|أبني|مناسب|صالح|جيد|أشتري|اشتري|آمن|امن|تنفع/)) {
      const bad = (page.checks as { level: string }[] | undefined)?.some((c) => c.level === 'bad');
      return { answer: `${page.verdict}${reminder}`, mood: bad ? 'worried' : 'happy', point_to: 'verdict' };
    }
  }

  // ---------- the tower report
  if (page && pageName === 'scout-tower' && 'area_in_sight_km2' in page) {
    const towns = (page.towns_in_sight as string[] | undefined) ?? [];
    const b = page.buildings_in_sight as { seen: number; total: number } | undefined;
    if (has(q, /far|see|range|cover|reach|how much|مسافة|يرى|تغطية|يغطي|مدى|كم/)) {
      const pct = b?.total ? Math.round((b.seen / b.total) * 100) : null;
      const answer = ar
        ? `يرى البرج ${page.area_in_sight_km2} كم² (${page.share_of_cell_in_sight_pct}% من المربع)${pct != null ? `، و${pct}% من مبانيه` : ''}${towns.length ? `، ومنها ${towns.slice(0, 3).join('، ')}` : ''}. خط رؤية فقط، وليس نموذجاً راديوياً.`
        : `The tower sees ${page.area_in_sight_km2} km² (${page.share_of_cell_in_sight_pct}% of the cell)${pct != null ? ` and ${pct}% of its buildings` : ''}${towns.length ? `, including ${towns.slice(0, 3).join(', ')}` : ''}. Line of sight only, not a radio model.`;
      return { answer, mood: 'happy', point_to: 'tower-report' };
    }
  }

  // ---------- the analog sites
  const best = (body: 'mars' | 'moon') => sites
    .map((s) => ({ name: s.name, b: body === 'mars' ? s.best_mars : s.best_moon }))
    .filter((x): x is { name: string; b: SiteBest } => !!x.b)
    .sort((a, b) => b.b.similarity_pct - a.b.similarity_pct)[0];
  const isMars = has(q, /mars|المريخ|مريخ/), isMoon = has(q, /moon|lunar|القمر|قمر/);
  if ((isMars || isMoon) && sites.length) {
    const x = best(isMars ? 'mars' : 'moon');
    if (x) {
      const answer = ar
        ? `أكثر مكان في عُمان يشبه ${isMars ? 'المريخ' : 'القمر'} في بياناتنا هو ${x.name}، بتشابه ${x.b.similarity_pct}% مع ${x.b.target}. التشابه مؤشر فرز، والزيارة الميدانية هي التي تؤكده.`
        : `In our data, the place in Oman most like ${isMars ? 'Mars' : 'the Moon'} is ${x.name}, ${x.b.similarity_pct}% similar to ${x.b.target}. Similarity is a screening index; a field visit confirms it.`;
      return { answer, mood: 'excited' };
    }
  }
  if (has(q, /data|dataset|nasa|source|satellite|بيانات|ناسا|مصدر|مصادر|أقمار/) && ctx.project?.datasets?.length) {
    const names = ctx.project.datasets.map((d) => d.split(' (')[0].split(':')[0]).slice(0, 12).join(ar ? '، ' : ', ');
    return { answer: ar ? `استخدمنا بيانات ناسا وشركائها: ${names}. كل مجموعة مع ترخيصها في صفحة المصادر.` : `We used NASA and partner data: ${names}. Each one, with its licence, is on the Sources page.`, mood: 'happy' };
  }
  if (has(q, /go|no-go|conditional|scan|جاهز|مشروط|المسح/) && pageName === 'scout-explore') {
    return {
      answer: ar
        ? 'بعد المسح: «جاهز» إذا كانت الأرض ضمن أفضل 15% علمياً و40% منها على الأقل آمنة للهبوط؛ «مشروط» إذا كان أحد الشرطين متوسطاً؛ و«غير جاهز» إذا فشل أي شرط. التضاريس فقط، والمعادن ليست في VEX Scout.'
        : 'After a scan: GO if the cell is in the top 15 % for science and at least 40 % of the ground is safe to land on; CONDITIONAL if one is only moderate; NO-GO if any fails. Terrain only: minerals are not in VEX Scout.',
      mood: 'thinking', point_to: 'decision',
    };
  }
  // a land question away from the land check: show the way there
  if (pageName !== 'scout-land' && has(q, /land|plot|build|أرض|ارض|بناء|ابني|أبني/)) {
    return { answer: ar ? 'افتح VEX Scout ثم تبويب «افحص أرضي»، والمس أرضك على الخريطة أو الصق رابط خرائط جوجل، وسأطير إليها وأفحص السيول والانحدار والطريق والحرارة.' : 'Open VEX Scout, then the "Check my land" tab, and tap your plot on the map or paste a Google Maps link: I will fly there and check floods, slope, road access and heat.', mood: 'happy' };
  }
  if (has(q, /who|team|made|built|فريق|من صنع|من بنى|مين/)) {
    return { answer: ar ? 'صنعه فريق VEX من جامعة التقنية والعلوم التطبيقية بالمصنعة لتحدي ناسا Space Apps 2026، من بيانات مفتوحة. وأنا VEX، عضو في الفريق!' : 'Team VEX from UTAS Al Musannah made it for NASA Space Apps 2026, from open data. And I am VEX, part of the team!', mood: 'happy' };
  }
  return null;
}
