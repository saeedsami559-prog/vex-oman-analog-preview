/**
 * What VEX says while it flies around: a line when it arrives on a page, small talk now and then, and
 * reactions (waking up, being carried, getting dizzy). The lines live in i18n (talk.*) as lists; facts in them
 * are the project's own numbers. Pure helpers here, tested in vexTalk.test.ts.
 */
export type TalkPage = 'home' | 'explorer' | 'scout' | 'land' | 'tower' | 'log' | 'atlas' | 'companies' | 'minerals' | 'methodology' | 'sources' | 'mission' | 'about' | 'site' | 'other';

export function pageKeyOf(pathname: string, tab: string | null): TalkPage {
  const seg = pathname.split('/')[1] || 'home';
  if (seg === 'scout') return tab === 'land' ? 'land' : tab === 'tower' ? 'tower' : 'scout';
  const known: TalkPage[] = ['home', 'explorer', 'log', 'atlas', 'companies', 'minerals', 'methodology', 'sources', 'mission', 'about', 'site'];
  return (known as string[]).includes(seg) ? (seg as TalkPage) : 'other';
}

/** Pick a line from a list without repeating the last few (`recent` holds the last picks). */
export function pickLine(lines: string[], recent: string[], r: number): string | null {
  if (!lines.length) return null;
  const fresh = lines.filter((l) => !recent.includes(l));
  const pool = fresh.length ? fresh : lines;
  return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))];
}

/** Seconds until the next bit of small talk: not too chatty, a bit random. */
export const nextChatter = (r: number) => 55 + r * 40;
