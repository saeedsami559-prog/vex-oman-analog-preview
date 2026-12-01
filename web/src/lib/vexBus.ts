/**
 * The little bus between the pages and VEX, the drone guide:
 *  - pages register what they show (context for "Ask VEX") and which elements VEX may point at;
 *  - pages tell VEX how to feel (an excellent plot -> excited, a wadi -> worried);
 *  - pages can open the chat with a question.
 */
import { useEffect } from 'react';
import type { Dataset, Lang } from '../types';
import { DATA_SOURCES } from './sources';
import type { ProgressEvent } from './missions';
import type { VexAction } from './vexActions';

export type Mood = 'happy' | 'excited' | 'worried' | 'thinking' | 'unsure';
export const MOODS: Mood[] = ['happy', 'excited', 'worried', 'thinking', 'unsure'];

export interface VexPage {
  page: string;
  data: unknown;
  /** ids of elements marked data-vex="id" that the answer may point at */
  targets: string[];
  /** i18n keys of the suggested questions for this page */
  chips: string[];
}

export type VexEvent =
  | { type: 'mood'; mood: Mood; sparkle?: boolean }
  | { type: 'open'; question?: string }
  | { type: 'point'; target: string }
  | { type: 'page' }
  | { type: 'hide' }
  | { type: 'progress'; ev: ProgressEvent }
  | { type: 'say'; text: string; ms?: number }
  | { type: 'present'; lines: { text: string; target?: string }[] }
  | { type: 'stopPresent' }
  /** a page did something VEX was asked to do: VEX says so and keeps it in its list of recent actions */
  | { type: 'did'; text: string };

const bus = new EventTarget();
let current: VexPage | null = null;

export function emitVex(e: VexEvent) {
  bus.dispatchEvent(new CustomEvent('vex', { detail: e }));
}
export function onVex(fn: (e: VexEvent) => void): () => void {
  const h = (ev: Event) => fn((ev as CustomEvent<VexEvent>).detail);
  bus.addEventListener('vex', h);
  return () => bus.removeEventListener('vex', h);
}
export const vexPage = () => current;

// ---- commands VEX was asked to carry out on a page (lib/vexActions.ts). They wait in a queue, so a page that is
// opened by the command itself still gets them once it has loaded.
const queue: { action: VexAction; at: number }[] = [];
export function sendCommands(actions: VexAction[]) {
  const now = Date.now();
  queue.push(...actions.map((action) => ({ action, at: now })));
  bus.dispatchEvent(new Event('cmd'));
}
/** Take the waiting commands a page handles (older than a minute are dropped). */
export function takeCommands(accept: (a: VexAction) => boolean): VexAction[] {
  const now = Date.now();
  const out: VexAction[] = [];
  for (let i = 0; i < queue.length; i++) {
    if (now - queue[i].at > 60_000) { queue.splice(i--, 1); continue; }
    if (accept(queue[i].action)) { out.push(queue[i].action); queue.splice(i--, 1); }
  }
  return out;
}
export function onCommands(fn: () => void): () => void {
  bus.addEventListener('cmd', fn);
  return () => bus.removeEventListener('cmd', fn);
}

/** A page says what it shows; cleared when it unmounts. */
export function useVexPage(page: VexPage | null) {
  const key = page ? JSON.stringify(page) : '';
  useEffect(() => {
    if (!page) return;
    current = page;
    emitVex({ type: 'page' });
    return () => {
      if (current?.page === page.page) current = null;
      emitVex({ type: 'page' });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** Valid mood or null (for answers that come back from the network). */
export const asMood = (m: unknown): Mood | null => (MOODS.includes(m as Mood) ? (m as Mood) : null);

/**
 * The project facts every answer may use: Omani sites with their best Moon and Mars matches (similarity %),
 * the datasets, and the limits. Built from the same data the pages show, so VEX cannot quote anything else.
 */
export function projectKnowledge(data: Dataset, lang: Lang) {
  const name = (s: { name: { en: string; ar: string } }) => (lang === 'ar' ? s.name.ar : s.name.en);
  const target = (id: string) => data.targets.find((t) => t.id === id);
  const sites = data.earth_sites.map((s) => {
    const rows = data.scores.filter((x) => x.earth === s.id && x.overall != null);
    const best = (body: string) => rows.filter((x) => target(x.target)?.body === body).sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0))[0];
    const m = best('mars'), mo = best('moon');
    return {
      id: s.id,
      name: name(s),
      best_mars: m ? { target: name(target(m.target)!), similarity_pct: Math.round((m.overall ?? 0) * 100) } : null,
      best_moon: mo ? { target: name(target(mo.target)!), similarity_pct: Math.round((mo.overall ?? 0) * 100) } : null,
      summary: (s.card?.[lang] ?? s.card?.en)?.summary?.slice(0, 280) ?? null,
    };
  });
  return {
    project: 'Oman Analog Explorer by Team VEX (UTAS Al Musannah), NASA Space Apps 2026. Open data, student prototype.',
    similarity: 'Similarity (0-100 %) combines terrain, mineralogy and surface criteria with weights; it is a screening index, not proof that a site is a Mars or Moon analog. Field visits confirm.',
    sites,
    datasets: DATA_SOURCES.map((d) => `${d.name} (${d.provider}, ${d.resolution}): ${lang === 'ar' ? d.use.ar : d.use.en}`),
    other_data: 'Building footprints: Overture Maps (ODbL). Building heights: JRC GHS-BUILT-H R2023A (CC BY 4.0), estimated, not measured per building. Roads: OpenStreetMap (ODbL). Land cover: ESA WorldCover. Surface water: JRC Global Surface Water. Place names: GeoNames (CC BY). Satellite imagery: Esri World Imagery, for demonstration.',
    land_model: 'Check my land uses an explainable AI model (generalised additive model) trained on 615,453 mapped buildings in Oman to say how much a plot looks like land people build on, plus fixed rules for floods/wadis, slope, road access and heat. It is a first screening from satellite data, not a soil test, engineering study or permit.',
    scout: 'VEX Scout splits Oman into 449 cells of about 27 km, scores each against Moon and Mars terrain, and lets you fly a virtual drone over real NASADEM terrain and scan for GO / CONDITIONAL / NO-GO.',
  };
}
