/// <reference lib="webworker" />
import { viewshed, type ViewshedInput } from '../../lib/viewshed';

// The sweep takes a moment on big grids, so it runs here, off the page's main thread.
self.onmessage = (e: MessageEvent<ViewshedInput & { id: number }>) => {
  const mask = viewshed(e.data);
  (self as unknown as Worker).postMessage({ id: e.data.id, mask }, [mask.buffer]);
};
