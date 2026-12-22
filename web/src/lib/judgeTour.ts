/**
 * The judges' tour: one button, about three minutes, VEX walks through the whole site and tells the story.
 * Each stop opens a page (with its own live data) and VEX presents it; the tour moves on when VEX has finished.
 * The running step lives in sessionStorage so it survives the page changes. Tested in judgeTour.test.ts.
 */
export interface TourStep { id: string; route: string; lines: number; target: string[] }

export const TOUR: TourStep[] = [
  { id: 'intro', route: '/', lines: 2, target: ['hero', 'stats'] },
  { id: 'analog', route: '/site/samail_ophiolite', lines: 2, target: ['site-head', 'site-matches'] },
  { id: 'scout', route: '/scout', lines: 2, target: ['scout-map', 'decision|drone'] },
  { id: 'land', route: '/scout?tab=land&lat=23.392&lon=57.425&flood=1', lines: 3, target: ['map', 'verdict', 'flood'] },
  { id: 'past', route: '/scout?tab=land&lat=23.5905&lon=58.417&nasa=past', lines: 2, target: ['map', 'nasa'] },
  { id: 'tower', route: '/scout?tab=tower&lat=23.392&lon=57.43&h=45&nasa=lights', lines: 2, target: ['tower-map', 'tower-report'] },
  { id: 'impact', route: '/companies', lines: 2, target: ['co-cases', 'oman-space'] },
];

/**
 * The parts of the page the green frame goes to for line `line` of a stop, best first ("a|b": a, else b), then the
 * page's title as a last resort so the frame never waits on a part that is not there.
 */
export function targetsFor(s: TourStep, line: number): string[] {
  const t = s.target[Math.min(line, s.target.length - 1)] ?? '';
  return [...t.split('|').filter(Boolean).map((x) => `[data-vex="${x}"]`), 'main h1'];
}

/** Where the tour is, as a share of the whole (0..1): stops and the lines inside a stop. */
export const tourShare = (step: number, line: number) => (step + (line + 1) / TOUR[step].lines) / TOUR.length;

const KEY = 'vex-tour';
export function tourStep(): number | null {
  try { const v = sessionStorage.getItem(KEY); return v == null ? null : Math.max(0, Math.min(TOUR.length - 1, Number(v) || 0)); } catch { return null; }
}
export function setTourStep(i: number | null) {
  try { if (i == null) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, String(i)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('vex-tour'));
}
/** Pages skip their own automatic presentation while the tour is talking. */
export const tourRunning = () => tourStep() != null;

/** The step after `i`, or null at the end. */
export const nextStep = (i: number) => (i + 1 < TOUR.length ? i + 1 : null);
