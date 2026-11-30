/**
 * Ratings of VEX's answers, like the rating flow in Mansoorah: 👍 or 👎 with a reason. Kept only in this browser;
 * the About page shows the team a summary and lets them export it. Tested in feedback.test.ts.
 */
export type Vote = 'up' | 'down';
export type Reason = 'wrong' | 'unclear' | 'offtopic' | 'language';
export interface Feedback { at: string; q: string; a: string; vote: Vote; reason?: Reason; page: string; source: string }

const KEY = 'vex-feedback';
const MAX = 200;

export function loadFeedback(): Feedback[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function saveFeedback(list: Feedback[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage full or off */ }
  window.dispatchEvent(new Event('vex-feedback'));
}

/** Add or replace the rating of the same answer (one vote per answer). */
export function rate(list: Feedback[], f: Feedback): Feedback[] {
  return [f, ...list.filter((x) => !(x.q === f.q && x.a === f.a))].slice(0, MAX);
}

export function summary(list: Feedback[]) {
  const up = list.filter((x) => x.vote === 'up').length, down = list.length - up;
  const reasons: Record<string, number> = {};
  for (const x of list) if (x.vote === 'down' && x.reason) reasons[x.reason] = (reasons[x.reason] ?? 0) + 1;
  const bySource: Record<string, { up: number; down: number }> = {};
  for (const x of list) { const s = (bySource[x.source] ??= { up: 0, down: 0 }); s[x.vote] += 1; }
  return { total: list.length, up, down, pct: list.length ? Math.round((up / list.length) * 100) : null, reasons, bySource };
}
