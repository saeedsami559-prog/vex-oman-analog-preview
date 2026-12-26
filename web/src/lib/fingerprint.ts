/**
 * "Verify in my browser": recompute the SHA-256 of each served data file with Web Crypto and compare it
 * with data-manifest.json (written by `python -m analog.manifest`). A match proves the file is unchanged;
 * it does not prove the data are correct. Tested in fingerprint.test.ts.
 */
export interface ManifestEntry { path: string; bytes: number; sha256: string; source: string; made_by: string; date: string }
export interface Manifest { algorithm: string; note: string; files: ManifestEntry[] }
export type FileResult = { path: string; ok: boolean; status: 'match' | 'mismatch' | 'missing' };

export const MANIFEST_URL = `${import.meta.env.BASE_URL}data-manifest.json`;

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verify(
  entries: ManifestEntry[],
  load: (path: string) => Promise<ArrayBuffer | null>,
  onEach?: (r: FileResult, i: number) => void,
): Promise<FileResult[]> {
  const out: FileResult[] = [];
  for (const [i, e] of entries.entries()) {
    let r: FileResult;
    try {
      const buf = await load(e.path);
      r = !buf ? { path: e.path, ok: false, status: 'missing' } : (await sha256Hex(buf)) === e.sha256 ? { path: e.path, ok: true, status: 'match' } : { path: e.path, ok: false, status: 'mismatch' };
    } catch { r = { path: e.path, ok: false, status: 'missing' }; }
    out.push(r);
    onEach?.(r, i);
  }
  return out;
}

/** Fetch a served file, bypassing the HTTP cache. */
export const fetchServed = async (path: string) => {
  const r = await fetch(`${import.meta.env.BASE_URL}${path}`, { cache: 'no-store' });
  return r.ok ? r.arrayBuffer() : null;
};
