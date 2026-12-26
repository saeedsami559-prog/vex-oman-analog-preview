/**
 * The AI's leave-one-out test with baselines (web/public/data/ai_eval.json, written by
 * `cd analysis && PYTHONPATH=src python -m analog.ai_eval`). Read by the Trust page. Tested in aiEval.test.ts.
 */
export interface EvalRow { n: number; median_pct: number; top10_share: number; top10_count: number; median_ci95: [number, number]; top10_ci95: [number, number] }
export type MethodId = 'model_before' | 'model' | 'terrain_only' | 'climate_only' | 'nearest_one' | 'random';
export interface AiEval {
  seed: number;
  bootstrap: number;
  cells: number;
  bodies: Record<'moon' | 'mars', { methods: Record<MethodId, EvalRow>; sites: Record<string, Record<MethodId, number>> }>;
  kinds: { rows: { id: string; kind: string; all?: number; same_kind: number | null }[]; tested: number; better_with_kind: number };
}
export const METHODS: MethodId[] = ['model', 'model_before', 'terrain_only', 'climate_only', 'nearest_one', 'random'];
export const BASELINES: MethodId[] = ['terrain_only', 'climate_only', 'nearest_one', 'random'];

/** Baselines that do better than the honest model on the same folds (more sites in the top 10 %, or the same count and a higher median). */
export function beatsModel(m: Record<MethodId, EvalRow>): MethodId[] {
  const a = m.model;
  return BASELINES.filter((b) => m[b].top10_count > a.top10_count || (m[b].top10_count === a.top10_count && m[b].median_pct > a.median_pct));
}

let cache: Promise<AiEval | null> | null = null;
export function loadAiEval(): Promise<AiEval | null> {
  if (!cache) cache = fetch(`${import.meta.env.BASE_URL}data/ai_eval.json`).then((r) => (r.ok ? (r.json() as Promise<AiEval>) : null)).catch(() => null);
  return cache;
}
