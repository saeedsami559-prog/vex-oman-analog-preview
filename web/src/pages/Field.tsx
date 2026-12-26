import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n';
import { useCellLayers, useScoutGrid, type ScoutCell } from '../lib/scout';
import {
  blankRecord, canSave, cellAt, compare, demoRecord, OPTIONS, parseImport, realRecords, toCsv, toJson, type ExportOptions, type FieldRecord,
} from '../lib/field';
import { fieldOfflineReady, loadDraft, openFieldDb, resizePhoto, saveDraft, saveRecord, type FieldBackend } from '../lib/fieldStore';

const MAX_PHOTOS = 6;
type Opt = keyof typeof OPTIONS;

/** Field check mode (#/field): record on the ground, save on this device, then compare with the satellite screening. */
export default function Field() {
  const { t, num, lang } = useI18n();
  const { grid } = useScoutGrid();
  const layers = useCellLayers();
  const [params] = useSearchParams();
  const [db, setDb] = useState<FieldBackend | null | undefined>(undefined);
  const [records, setRecords] = useState<FieldRecord[]>([]);
  const [r, setR] = useState<FieldRecord>(() => loadDraft() ?? blankRecord());
  const [restored] = useState(() => loadDraft() != null);
  const [justSaved, setJustSaved] = useState<FieldRecord | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [gps, setGps] = useState<'idle' | 'busy' | 'denied' | 'none'>('idle');
  const [offline, setOffline] = useState<boolean | null>(null);
  const [exp, setExp] = useState<ExportOptions>({ exactLocation: false, photos: false });
  const [printing, setPrinting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { void openFieldDb().then(async (b) => { setDb(b); if (b) setRecords(await b.all()); }); }, []);
  useEffect(() => { void fieldOfflineReady().then(setOffline); }, []);
  // a reload mid-form keeps what was typed
  useEffect(() => { if (!justSaved) saveDraft(canSave(r) || r.notes || r.cellId ? r : null); }, [r, justSaved]);
  // ?cell=... from Scout, the mission page or the flight log
  useEffect(() => {
    const id = params.get('cell');
    if (id && grid && !r.cellId && grid.cells.some((c) => c.id === id)) setR((x) => ({ ...x, cellId: id, position: x.position === 'gps' ? 'gps' : 'cell' }));
  }, [params, grid, r.cellId]);

  const cells = useMemo(() => [...(grid?.cells ?? [])].sort((a, b) => (a.place?.town_en ?? a.id).localeCompare(b.place?.town_en ?? b.id)), [grid]);
  const cellOf = (id: string | null) => (id ? grid?.cells.find((c) => c.id === id) ?? null : null);
  const town = (c: ScoutCell) => (lang === 'ar' ? c.place?.town_ar : c.place?.town_en) ?? c.id;
  const cellKm = grid ? Math.round(grid.method.cell_deg * 111) : 28;
  const set = <K extends keyof FieldRecord>(k: K, v: FieldRecord[K]) => setR((x) => ({ ...x, [k]: v }));

  const useGps = () => {
    if (!('geolocation' in navigator)) { setGps('none'); return; }
    setGps('busy');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const { latitude: lat, longitude: lon, accuracy } = p.coords;
        const c = grid ? cellAt(grid.cells, lat, lon, grid.method.cell_deg) : null;
        setR((x) => ({ ...x, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, accuracy_m: Math.round(accuracy), position: 'gps', cellId: c?.id ?? x.cellId }));
        setGps('idle');
        if (!c) setMsg(t('fd.outside'));
      },
      () => setGps('denied'),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX_PHOTOS - r.photos.length;
    const out = [...r.photos];
    for (const f of Array.from(files).slice(0, room)) {
      try { out.push({ id: `p-${Date.now().toString(36)}-${out.length}`, ...(await resizePhoto(f)) }); } catch { setMsg(t('fd.photoFail')); }
    }
    set('photos', out);
    if (fileRef.current) fileRef.current.value = '';
  };

  const save = async () => {
    if (!canSave(r)) return;
    const rec = { ...r, saved: new Date().toISOString() };
    const res = await saveRecord(db ?? null, rec);
    if (!res.ok) { setMsg(t(`fd.err_${res.reason}`)); return; }
    setRecords(await db!.all());
    setJustSaved(rec);
    saveDraft(null);
    setMsg(null);
  };
  const next = () => { setJustSaved(null); setR({ ...blankRecord(), cellId: r.cellId, position: r.cellId ? 'cell' : 'none', observer: r.observer }); };
  const remove = async (id: string) => {
    if (!db || !window.confirm(t('fd.confirmDelete'))) return;
    await db.remove(id);
    setRecords(await db.all());
  };
  const addDemo = async () => {
    const c = cellOf(r.cellId) ?? grid?.cells.find((x) => x.id === 'cn2312_05738') ?? grid?.cells[0];
    if (!c || !db) return;
    const res = await saveRecord(db, demoRecord(c));
    if (res.ok) setRecords(await db.all()); else setMsg(t(`fd.err_${res.reason}`));
  };

  const download = (name: string, text: string, type: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const stamp = new Date().toISOString().slice(0, 10);
  const doExport = (kind: 'json' | 'csv') => {
    if (!records.length) return;
    if (!window.confirm(t('fd.exportWarn', { loc: t(exp.exactLocation ? 'fd.exExact' : 'fd.exRounded'), ph: t(exp.photos ? 'fd.exPhotos' : 'fd.exNoPhotos') }))) return;
    if (kind === 'json') download(`field-checks-${stamp}.json`, toJson(records, exp), 'application/json');
    else download(`field-checks-${stamp}.csv`, toCsv(records, exp), 'text/csv;charset=utf-8');
  };
  const doImport = async (f: File | undefined) => {
    if (!f || !db) return;
    try {
      const { records: rs, skipped } = parseImport(await f.text());
      let saved = 0;
      for (const x of rs) { const res = await saveRecord(db, x); if (res.ok) saved++; else { setMsg(t(`fd.err_${res.reason}`)); break; } }
      setRecords(await db.all());
      setMsg(t('fd.imported', { n: num(saved), s: num(skipped) }));
    } catch (e) { setMsg(t(`fd.imp_${(e as Error).message === 'not_json' ? 'not_json' : 'no_records'}`)); }
  };
  const print = () => { setPrinting(true); setTimeout(() => { window.print(); setPrinting(false); }, 50); };

  const waterOf = (id: string | null) => (id ? layers?.cells[id]?.water_seasonal_pct ?? null : null);
  const real = realRecords(records);
  const sel = cellOf(r.cellId);
  const fmtTime = (iso: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

  const Chips = ({ k }: { k: Opt }) => (
    <fieldset className="fd-chips">
      <legend>{t(`fd.q_${k}`)}</legend>
      {OPTIONS[k].map((v) => (
        <label key={v} className={r[k] === v ? 'on' : ''}>
          <input type="radio" name={k} value={v} checked={r[k] === v} onChange={() => set(k, v as never)} />
          {t(`fd.${k}_${v}`)}
        </label>
      ))}
      {r[k] != null && <button type="button" className="btn small ghost" onClick={() => set(k, null as never)}>{t('fd.clear')}</button>}
    </fieldset>
  );

  const Compare = ({ rec }: { rec: FieldRecord }) => {
    const checks = compare(rec, cellOf(rec.cellId), waterOf(rec.cellId));
    return (
      <div className="fd-compare">
        <ul>
          {checks.map((c) => (
            <li key={c.key} className={c.match}>
              <b>{t(`fd.c_${c.key}`)}:</b> {t(`fd.m_${c.match}`)}
              {c.match !== 'cannot' && <span className="muted"> — {t('fd.pred')} {t(`fd.v_${c.key}_${c.predicted}`)}; {t('fd.seen')} {t(`fd.v_${c.key}_${c.observed}`)}</span>}
            </li>
          ))}
        </ul>
        <p className="small muted">{t('fd.onePoint', { km: num(cellKm) })}</p>
      </div>
    );
  };

  return (
    <div className={`page field-page ${printing ? 'printing' : ''}`}>
      <header className="lc-head">
        <p className="kicker">{t('fd.kicker')}</p>
        <h1>{t('fd.title')}</h1>
        <p className="lead">{t('fd.lead')}</p>
        <p className={`small fd-offline ${offline ? 'ok' : ''}`} role="status">{offline == null ? '…' : offline ? t('fd.offlineReady') : t('fd.offlineNot')}</p>
        <p className="small muted">{t('fd.private')} <Link to="/privacy">{t('fd.privacyLink')}</Link></p>
      </header>

      {db === null && <p className="notice warn">{t('fd.err_unavailable')}</p>}
      {msg && <p className="notice" role="alert">{msg}</p>}
      {restored && !justSaved && <p className="small muted">{t('fd.restored')}</p>}

      {!justSaved ? (
        <section className="panel fd-form" aria-labelledby="fd-form-h">
          <h2 id="fd-form-h">{t('fd.step1')}</h2>
          <div className="fd-row">
            <button type="button" className="btn primary" onClick={useGps} disabled={gps === 'busy'}>{gps === 'busy' ? t('fd.gpsBusy') : t('fd.gps')}</button>
            <label className="fd-field">
              {t('fd.orCell')}
              <select value={r.cellId ?? ''} onChange={(e) => setR((x) => ({ ...x, cellId: e.target.value || null, position: x.position === 'gps' ? 'gps' : e.target.value ? 'cell' : 'none' }))}>
                <option value="">{grid ? t('fd.pickCell') : t('fd.loading')}</option>
                {cells.map((c) => <option key={c.id} value={c.id}>{town(c)} · {c.id}</option>)}
              </select>
            </label>
          </div>
          {gps === 'denied' && <p className="small warn-text">{t('fd.gpsDenied')}</p>}
          {gps === 'none' && <p className="small warn-text">{t('fd.gpsNone')}</p>}
          {r.lat != null && <p className="small" dir="ltr">{num(r.lat, 5)}, {num(r.lon ?? 0, 5)} {r.accuracy_m != null && `± ${num(r.accuracy_m)} m`}</p>}
          {sel && <p className="small">{t('fd.inCell', { town: town(sel), id: sel.id, km: num(cellKm) })}</p>}

          <h2>{t('fd.step2')}</h2>
          <label className="fd-field">{t('fd.time')}<input type="datetime-local" value={toLocal(r.time)} onChange={(e) => e.target.value && set('time', new Date(e.target.value).toISOString())} /></label>
          <Chips k="slope" />
          <label className="fd-field">{t('fd.slopeDeg')}<input type="number" inputMode="decimal" min={0} max={90} step={0.5} value={r.slope_deg ?? ''} onChange={(e) => set('slope_deg', e.target.value === '' ? null : Math.max(0, Math.min(90, Number(e.target.value))))} /></label>
          <Chips k="ground" />
          <Chips k="roughness" />
          <Chips k="cover" />
          <Chips k="water" />
          <Chips k="access" />
          <label className="fd-field">{t('fd.photos', { n: num(MAX_PHOTOS) })}
            <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple disabled={r.photos.length >= MAX_PHOTOS} onChange={(e) => void addPhotos(e.target.files)} />
          </label>
          {r.photos.length > 0 && (
            <div className="fd-photos">
              {r.photos.map((p) => (
                <figure key={p.id}><img src={p.data} alt={t('fd.photoAlt')} width={96} height={Math.round((96 * p.h) / p.w)} />
                  <button type="button" className="btn small ghost" onClick={() => set('photos', r.photos.filter((x) => x.id !== p.id))}>{t('fd.remove')}</button></figure>
              ))}
            </div>
          )}
          <p className="small muted">{t('fd.photoNote')}</p>
          <label className="fd-field">{t('fd.notes')}<textarea rows={3} maxLength={4000} value={r.notes} onChange={(e) => set('notes', e.target.value)} /></label>
          <label className="fd-field">{t('fd.observer')}<input type="text" maxLength={120} value={r.observer} onChange={(e) => set('observer', e.target.value)} autoComplete="off" /></label>

          <p className="small muted">{t('fd.hidden')}</p>
          <button type="button" className="btn primary" disabled={!canSave(r) || !db} onClick={() => void save()}>{t('fd.save')}</button>
          {!canSave(r) && <p className="small muted">{t('fd.needs')}</p>}
        </section>
      ) : (
        <section className="panel fd-result" aria-live="polite">
          <h2>{t('fd.step3')}</h2>
          <p>{t('fd.savedOk')}</p>
          <Compare rec={justSaved} />
          <button type="button" className="btn primary" onClick={next}>{t('fd.next')}</button>
        </section>
      )}

      <section className="panel fd-list" aria-labelledby="fd-list-h">
        <h2 id="fd-list-h">{t('fd.listTitle', { n: num(real.length) })}</h2>
        {records.length === 0 && <p className="small muted">{t('fd.none')}</p>}
        <ul className="fd-records">
          {records.map((x) => {
            const c = cellOf(x.cellId);
            return (
              <li key={x.id} className={x.demo ? 'demo' : ''}>
                <p>{x.demo && <span className="demo-tag">{t('fd.demoTag')}</span>} <b>{fmtTime(x.time)}</b> · {c ? town(c) : x.lat != null ? `${num(x.lat, 3)}, ${num(x.lon ?? 0, 3)}` : '–'}
                  {x.photos.length > 0 && ` · ${t('fd.nPhotos', { n: num(x.photos.length) })}`}</p>
                <details open={printing || undefined}><summary>{t('fd.compareShow')}</summary><Compare rec={x} />
                  {x.notes && <p className="small">{x.notes}</p>}
                </details>
                <button type="button" className="btn small ghost no-print" onClick={() => void remove(x.id)}>{t('fd.delete')}</button>
              </li>
            );
          })}
        </ul>

        <div className="fd-export no-print">
          <h3>{t('fd.exportTitle')}</h3>
          <label><input type="checkbox" checked={exp.exactLocation} onChange={(e) => setExp({ ...exp, exactLocation: e.target.checked })} /> {t('fd.exExactLabel')}</label>
          <label><input type="checkbox" checked={exp.photos} onChange={(e) => setExp({ ...exp, photos: e.target.checked })} /> {t('fd.exPhotosLabel')}</label>
          <p className="small muted">{t('fd.exportNote')}</p>
          <div className="fd-row">
            <button type="button" className="btn small" disabled={!records.length} onClick={() => doExport('json')}>JSON</button>
            <button type="button" className="btn small" disabled={!records.length} onClick={() => doExport('csv')}>CSV</button>
            <button type="button" className="btn small" disabled={!records.length} onClick={print}>{t('fd.print')}</button>
            <label className="btn small">{t('fd.import')}<input type="file" accept="application/json,.json" hidden onChange={(e) => void doImport(e.target.files?.[0])} /></label>
            <button type="button" className="btn small ghost" disabled={!db || !grid} onClick={() => void addDemo()}>{t('fd.addDemo')}</button>
          </div>
        </div>
      </section>

      <section className="panel fd-protocol no-print">
        <h2>{t('fd.protoTitle')}</h2>
        <ol className="small">{[1, 2, 3, 4, 5, 6].map((i) => <li key={i}>{t(`fd.proto${i}`)}</li>)}</ol>
        <p className="small muted">{t('fd.protoDoc')}</p>
      </section>
    </div>
  );
}

/** ISO time -> the value a datetime-local input wants, in local time. */
function toLocal(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
