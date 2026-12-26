import type { FieldRecord } from './field';

/**
 * Field records live only on this device: IndexedDB (database "vex-field", store "records"). A form in
 * progress is kept in localStorage ("vex-field-draft") so a reload does not lose it. Nothing is sent anywhere.
 * The backend is swappable so the save / full-disk paths are tested without a browser (fieldStore.test.ts).
 */
export interface FieldBackend {
  all(): Promise<FieldRecord[]>;
  put(r: FieldRecord): Promise<void>;
  remove(id: string): Promise<void>;
}
export type SaveResult = { ok: true } | { ok: false; reason: 'full' | 'unavailable' | 'error' };

export const isQuota = (e: unknown) => {
  const n = (e as { name?: string })?.name ?? '';
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(String((e as Error)?.message ?? ''));
};

export async function saveRecord(b: FieldBackend | null, r: FieldRecord): Promise<SaveResult> {
  if (!b) return { ok: false, reason: 'unavailable' };
  try { await b.put(r); return { ok: true }; } catch (e) { return { ok: false, reason: isQuota(e) ? 'full' : 'error' }; }
}

export function memoryBackend(limit = Infinity): FieldBackend {
  const m = new Map<string, FieldRecord>();
  return {
    all: async () => [...m.values()].sort((a, b) => b.time.localeCompare(a.time)),
    put: async (r) => {
      if (!m.has(r.id) && m.size >= limit) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      m.set(r.id, structuredClone(r));
    },
    remove: async (id) => { m.delete(id); },
  };
}

const DB = 'vex-field', STORE = 'records';
function req<T>(r: IDBRequest<T>): Promise<T> { return new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }); }

/** The IndexedDB backend, or null where IndexedDB is missing or blocked (private mode in some browsers). */
export async function openFieldDb(): Promise<FieldBackend | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: 'id' }); };
    const db = await req(open);
    const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
    const done = (t: IDBTransaction) => new Promise<void>((ok, bad) => { t.oncomplete = () => ok(); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error); });
    return {
      all: async () => ((await req(tx('readonly').getAll())) as FieldRecord[]).sort((a, b) => b.time.localeCompare(a.time)),
      put: async (r) => { const s = tx('readwrite'); s.put(r); await done(s.transaction); },
      remove: async (id) => { const s = tx('readwrite'); s.delete(id); await done(s.transaction); },
    };
  } catch { return null; }
}

// ---------------------------------------------------------------- draft (reload mid-form)
const DRAFT = 'vex-field-draft';
export function saveDraft(r: FieldRecord | null, ls: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.localStorage): boolean {
  try {
    if (!ls) return false;
    if (!r) { ls.removeItem(DRAFT); return true; }
    // photos stay out of the draft: localStorage is small; they are kept once the record is saved
    ls.setItem(DRAFT, JSON.stringify({ ...r, photos: [] }));
    return true;
  } catch { return false; }
}
export function loadDraft(ls: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): FieldRecord | null {
  try {
    const s = ls?.getItem(DRAFT);
    if (!s) return null;
    const r = JSON.parse(s) as FieldRecord;
    return r && typeof r.id === 'string' && typeof r.time === 'string' ? { ...r, photos: [] } : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- photos (browser only)
/** Resizes a photo to at most `max` px on its long side, JPEG ~0.7, so many fit on the device. */
export async function resizePhoto(file: File, max = 1280): Promise<{ w: number; h: number; type: string; data: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return { w, h, type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.7) };
  } finally { URL.revokeObjectURL(url); }
}

// ---------------------------------------------------------------- offline readiness
/**
 * True only when every file the Field page needs is in the cache (the list is written at build time,
 * field-precache.json). Never claims "ready offline" from a guess.
 */
export async function fieldOfflineReady(base = import.meta.env.BASE_URL): Promise<boolean> {
  if (typeof caches === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const list = (await (await caches.match(`${base}field-precache.json`) ?? await fetch(`${base}field-precache.json`)).json()) as { files: string[] };
    if (!list.files?.length) return false;
    for (const f of list.files) if (!(await caches.match(new URL(f, location.href).href))) return false;
    return true;
  } catch { return false; }
}
