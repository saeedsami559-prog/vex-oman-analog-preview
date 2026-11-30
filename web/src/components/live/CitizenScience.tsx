import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { isoDay, LAYERS, tileOf } from '../../lib/nasaGibs';
import { emitVex } from '../../lib/vexBus';

/**
 * Be a citizen scientist, in the spirit of NASA's GLOBE Observer: photograph the sky or the ground where you are,
 * and set it beside what NASA's MODIS saw over the same spot today. Observations stay on this device; the
 * official GLOBE Observer app sends them to NASA. Tested by hand (camera, location).
 */
interface Obs { id: string; kind: string; lat: number; lon: number; at: string; img: string; note: string }
const KEY = 'vex-observations';
const KINDS = ['clouds', 'land', 'water', 'dust'] as const;
const load = (): Obs[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const save = (v: Obs[]) => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 12))); return true; } catch { return false; } };

/** Shrink the photo to a 480 px JPEG so a dozen fit in the browser's storage. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 480 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

const modisAt = (lat: number, lon: number, day: string) => {
  const z = 7, l = LAYERS.today, t = tileOf(lat, lon, z);
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l.id}/default/${day}/${l.tms}/${z}/${t.y}/${t.x}.jpg`;
};

export default function CitizenScience() {
  const { t, num } = useI18n();
  const [list, setList] = useState<Obs[]>(load);
  const [kind, setKind] = useState<(typeof KINDS)[number]>('clouds');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!save(list)) setMsg(t('obs.full')); }, [list, t]);

  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    const pos = await new Promise<GeolocationPosition | null>((res) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 10000 }) : res(null));
    try {
      const img = await shrink(file);
      const o: Obs = { id: String(Date.now()), kind, lat: pos?.coords.latitude ?? NaN, lon: pos?.coords.longitude ?? NaN, at: new Date().toISOString(), img, note: note.trim().slice(0, 140) };
      setList((l) => [o, ...l].slice(0, 12));
      setNote('');
      emitVex({ type: 'mood', mood: 'excited', sparkle: true });
      emitVex({ type: 'say', text: t(pos ? 'obs.vexSaved' : 'obs.vexNoGeo') });
    } catch { setMsg(t('obs.bad')); }
    setBusy(false);
  };
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(list.map(({ img, ...rest }) => ({ ...rest, has_photo: !!img })), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'vex-observations.json'; a.click();
  };

  return (
    <section className="panel live-globe" data-vex="globe">
      <h2>🔭 {t('obs.title')}</h2>
      <p className="small">{t('obs.lead')}</p>
      <div className="obs-form">
        <div className="seg mini-seg" role="group" aria-label={t('obs.kind')}>
          {KINDS.map((k) => <button key={k} type="button" className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{t(`obs.k_${k}`)}</button>)}
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder={t('obs.note')} aria-label={t('obs.note')} dir="auto" />
        <label className={`btn primary ${busy ? 'disabled' : ''}`}>
          📷 {busy ? t('common.loading') : t('obs.take')}
          <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {msg && <p className="small warn-text">{msg}</p>}
      {list.length > 0 && (
        <ul className="obs-list">
          {list.map((o) => {
            const day = o.at.slice(0, 10) <= isoDay(1) ? o.at.slice(0, 10) : isoDay(1);
            return (
              <li key={o.id}>
                <figure><img src={o.img} alt={t(`obs.k_${o.kind}`)} /><figcaption>{t('obs.yours')}</figcaption></figure>
                {Number.isFinite(o.lat) ? <figure><img src={modisAt(o.lat, o.lon, day)} alt={t('obs.modisAlt')} loading="lazy" /><figcaption>{t('obs.modis', { day })}</figcaption></figure> : <p className="small muted">{t('obs.noGeo')}</p>}
                <div className="obs-meta small">
                  <b>{t(`obs.k_${o.kind}`)}</b> · {o.at.slice(0, 16).replace('T', ' ')} UTC
                  {Number.isFinite(o.lat) && <span dir="ltr"> · {num(o.lat, 3)}, {num(o.lon, 3)}</span>}
                  {o.note && <p>{o.note}</p>}
                  <button type="button" className="btn tiny ghost" onClick={() => setList((l) => l.filter((x) => x.id !== o.id))}>{t('obs.delete')}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="land-actions">
        <a className="btn ghost" href="https://observer.globe.gov/" target="_blank" rel="noreferrer">🌐 {t('obs.globe')}</a>
        {list.length > 0 && <button type="button" className="btn ghost" onClick={exportJson}>⬇ {t('obs.export')}</button>}
      </div>
      <p className="small muted">{t('obs.privacy')}</p>
    </section>
  );
}
