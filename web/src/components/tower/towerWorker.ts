/// <reference lib="webworker" />
import { bestSites, coverageByHeight, viewshed, type ViewshedInput } from '../../lib/viewshed';

// The sweeps take a moment, so they run here, off the page's main thread.
// kind 'view': one viewshed; 'best': search the cell for the best sites; 'curve': coverage at several heights.
type Job =
  | ({ kind?: 'view'; id: number } & ViewshedInput)
  | { kind: 'best'; id: number; heights: Float32Array; n: number; res: number; towerH: number; weights: Float32Array; already: Uint8Array | null }
  | { kind: 'curve'; id: number; heights: Float32Array; n: number; res: number; col: number; row: number; weights: Float32Array; heightsM: number[] };

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<Job>) => {
  const j = e.data;
  if (j.kind === 'best') {
    const sites = bestSites({ heights: j.heights, n: j.n, res: j.res, towerH: j.towerH, weights: j.weights, step: Math.max(4, Math.round(j.n / 14)), top: 3, minSep: Math.round(j.n / 10), already: j.already });
    post({ id: j.id, kind: 'best', sites });
  } else if (j.kind === 'curve') {
    post({ id: j.id, kind: 'curve', curve: coverageByHeight(j) });
  } else {
    const mask = viewshed(j);
    post({ id: j.id, kind: 'view', mask }, [mask.buffer]);
  }
};
