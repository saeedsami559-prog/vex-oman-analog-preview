import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { useDataset } from '../lib/data';
import { compass16, findPasses, loadIssTle, passTrack, type Pass } from '../lib/iss';
import { downloadIcs, icsFile } from '../lib/ics';
import { cameraName, EONET_URL, eventIcon, loadMars, nearEvents, type MarsImage, type NearEvent } from '../lib/nasaLive';
import { emitVex, useVexPage } from '../lib/vexBus';
import CitizenScience from '../components/live/CitizenScience';

const PLACES: { id: string; lat: number; lon: number; en: string; ar: string }[] = [
  { id: 'muscat', lat: 23.588, lon: 58.383, en: 'Muscat', ar: 'مسقط' },
  { id: 'musannah', lat: 23.75, lon: 57.63, en: 'Al Musannah (UTAS)', ar: 'المصنعة (الجامعة)' },
  { id: 'sohar', lat: 24.35, lon: 56.73, en: 'Sohar', ar: 'صحار' },
  { id: 'nizwa', lat: 22.93, lon: 57.53, en: 'Nizwa', ar: 'نزوى' },
  { id: 'sur', lat: 22.57, lon: 59.53, en: 'Sur', ar: 'صور' },
  { id: 'duqm', lat: 19.66, lon: 57.7, en: 'Duqm', ar: 'الدقم' },
  { id: 'salalah', lat: 17.02, lon: 54.09, en: 'Salalah', ar: 'صلالة' },
];

/** The pass's path on a sky dome: north up, horizon at the edge, the zenith in the middle. */
function SkyDome({ track, label }: { track: { az: number; el: number }[]; label: string }) {
  const R = 80, C = 90;
  const xy = (az: number, el: number) => { const r = ((90 - el) / 90) * R, a = (az * Math.PI) / 180; return [C + r * Math.sin(a), C - r * Math.cos(a)]; };
  const d = track.map((p, i) => { const [x, y] = xy(p.az, p.el); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }).join(' ');
  const end = track.length ? xy(track[track.length - 1].az, track[track.length - 1].el) : null;
  return (
    <svg className="sky-dome" viewBox="0 0 180 180" role="img" aria-label={label}>
      <circle cx={C} cy={C} r={R} fill="#071226" stroke="var(--border)" />
      <circle cx={C} cy={C} r={R * (2 / 3)} fill="none" stroke="rgba(255,255,255,0.12)" strokeDasharray="2 3" />
      <circle cx={C} cy={C} r={R / 3} fill="none" stroke="rgba(255,255,255,0.12)" strokeDasharray="2 3" />
      {[['N', 0], ['E', 90], ['S', 180], ['W', 270]].map(([l, a]) => { const [x, y] = xy(a as number, -9); return <text key={l as string} x={x} y={y + 4} textAnchor="middle" fontSize="11" fill="#9fb3c8">{l}</text>; })}
      <path d={d} fill="none" stroke="#ffd166" strokeWidth="3" strokeLinecap="round" />
      {end && <circle cx={end[0]} cy={end[1]} r="4" fill="#ffd166" />}
    </svg>
  );
}

export default function Live() {
  const { t, lang, num } = useI18n();
  const data = useDataset();
  const [where, setWhere] = useState<{ lat: number; lon: number; name: string }>({ lat: PLACES[0].lat, lon: PLACES[0].lon, name: lang === 'ar' ? PLACES[0].ar : PLACES[0].en });
  const [tle, setTle] = useState<{ line1: string; line2: string; source: string } | null | 'err'>(null);
  const [sel, setSel] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [mars, setMars] = useState<MarsImage[] | null | 'err'>(null);
  const [events, setEvents] = useState<NearEvent[] | null | 'err'>(null);

  useEffect(() => { void loadIssTle().then((x) => setTle(x ?? 'err')); }, []);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(id); }, []);
  useEffect(() => {
    loadMars().then(setMars).catch(() => setMars('err'));
    fetch(EONET_URL).then((r) => r.json()).then((j) => setEvents(nearEvents(j.events ?? [], [where.lat, where.lon]))).catch(() => setEvents('err'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const passes = useMemo(() => (tle && tle !== 'err' ? findPasses(tle.line1, tle.line2, where.lat, where.lon, new Date(Math.floor(now / 600000) * 600000), 5 * 24) : null), [tle, where, now]);
  const upcoming = useMemo(() => (passes ? passes.filter((p) => p.end.getTime() > now) : null), [passes, now]);
  const nextVisible = upcoming?.find((p) => p.visible) ?? null;
  const shown = upcoming?.[sel] ?? nextVisible ?? upcoming?.[0] ?? null;
  const track = useMemo(() => (shown && tle && tle !== 'err' ? passTrack(tle.line1, tle.line2, where.lat, where.lon, shown) : []), [shown, tle, where]);

  // Jezero, Perseverance's crater: its closest Omani analog in our own scores
  const twin = useMemo(() => {
    const rows = data.scores.filter((x) => x.target === 'jezero_crater' && x.overall != null).sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0));
    const s = rows.length ? data.earth_sites.find((e) => e.id === rows[0].earth) : null;
    return s ? { id: s.id, name: lang === 'ar' ? s.name.ar : s.name.en, pct: Math.round((rows[0].overall ?? 0) * 100) } : null;
  }, [data, lang]);

  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { timeZone: 'Asia/Muscat', ...opts }).format(d);
  const when = (d: Date) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const dir = (az: number) => t(`live.dir.${compass16(az)}`);
  const inMin = (d: Date) => Math.max(0, Math.round((d.getTime() - now) / 60000));
  const calOne = (p: Pass) => ({
    uid: `iss-${p.start.getTime()}-${where.lat.toFixed(2)}`,
    title: t('live.calTitle', { place: where.name }),
    description: t('live.calDesc', { from: dir(p.startAz), to: dir(p.endAz), el: num(Math.round(p.maxEl)) }),
    location: where.name, start: p.start, end: p.end, alarmMin: 10,
  });

  useVexPage({
    page: 'live',
    data: {
      iss_next_visible_pass: nextVisible ? { place: where.name, start_local: when(nextVisible.start), max_elevation_deg: Math.round(nextVisible.maxEl), from: compass16(nextVisible.startAz), to: compass16(nextVisible.endAz) } : null,
      perseverance_latest: mars && mars !== 'err' && mars[0] ? { sol: mars[0].sol, camera: cameraName(mars[0].camera), utc: mars[0].date } : null,
      jezero_omani_twin: twin,
      natural_events_near: events && events !== 'err' ? events.slice(0, 4).map((e) => ({ title: e.title, date: e.date.slice(0, 10), km_from_place: Math.round(e.km) })) : null,
    },
    targets: ['iss', 'mars-today', 'events', 'globe'],
    chips: [],
  });

  const useMine = () => navigator.geolocation?.getCurrentPosition(
    (p) => { setWhere({ lat: p.coords.latitude, lon: p.coords.longitude, name: t('live.here') }); setSel(0); },
    () => emitVex({ type: 'say', text: t('live.noGeo') }),
    { enableHighAccuracy: false, timeout: 10000 },
  );

  return (
    <div className="page live-page">
      <header className="lc-head">
        <p className="kicker">{t('live.kicker')}</p>
        <h1>{t('live.title')}</h1>
        <p className="lead">{t('live.lead')}</p>
      </header>

      <section className="panel live-iss" data-vex="iss">
        <h2>🛰️ {t('live.issTitle')}</h2>
        <p className="small muted">{t('live.issLead')}</p>
        <div className="live-places" role="group" aria-label={t('live.where')}>
          {PLACES.map((p) => <button key={p.id} type="button" className={`btn tiny ${where.name === (lang === 'ar' ? p.ar : p.en) ? 'primary' : 'ghost'}`} onClick={() => { setWhere({ lat: p.lat, lon: p.lon, name: lang === 'ar' ? p.ar : p.en }); setSel(0); }}>{lang === 'ar' ? p.ar : p.en}</button>)}
          <button type="button" className="btn tiny ghost" onClick={useMine}>📍 {t('live.mine')}</button>
        </div>
        {tle === null && <p className="muted">{t('common.loading')}</p>}
        {tle === 'err' && <p className="warn-text">{t('live.issErr')}</p>}
        {upcoming && (
          <div className="iss-grid">
            <div className="iss-next">
              {nextVisible ? (
                <>
                  <p className="iss-big">{t('live.nextVisible')}<br /><b>{when(nextVisible.start)}</b></p>
                  <p>{t('live.howLook', { from: dir(nextVisible.startAz), to: dir(nextVisible.endAz), el: num(Math.round(nextVisible.maxEl)), min: num(Math.max(1, Math.round((nextVisible.end.getTime() - nextVisible.start.getTime()) / 60000))) })}</p>
                  <p className="small">{inMin(nextVisible.start) < 120 ? t('live.inMin', { n: num(inMin(nextVisible.start)) }) : t('live.inHours', { n: num(Math.round(inMin(nextVisible.start) / 60)) })}</p>
                  <div className="land-actions">
                    <button type="button" className="btn primary small" onClick={() => downloadIcs('iss-pass.ics', icsFile([calOne(nextVisible)]))}>📅 {t('live.addCal')}</button>
                    <button type="button" className="btn ghost small" onClick={() => downloadIcs('iss-visible-passes.ics', icsFile(upcoming.filter((p) => p.visible).map(calOne)))}>📅 {t('live.addAll')}</button>
                  </div>
                </>
              ) : <p>{t('live.noneVisible')}</p>}
            </div>
            {shown && <figure className="iss-dome"><SkyDome track={track} label={t('live.domeLabel')} /><figcaption className="small muted">{when(shown.start)} · {t('live.max')} {num(Math.round(shown.maxEl))}°</figcaption></figure>}
          </div>
        )}
        {upcoming && upcoming.length > 0 && (
          <ul className="iss-list">
            {upcoming.slice(0, 10).map((p, i) => (
              <li key={p.start.getTime()} className={`${p.visible ? 'vis' : ''} ${shown === p ? 'sel' : ''}`}>
                <button type="button" className="linkish" onClick={() => setSel(i)}>{when(p.start)}</button>
                <span>{dir(p.startAz)} → {dir(p.endAz)} · {num(Math.round(p.maxEl))}°</span>
                <span className="iss-tag">{p.visible ? `👀 ${t('live.visible')}` : t('live.notVisible')}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="small muted">{t('live.issNote')}{tle && tle !== 'err' ? ` ${t('live.tleFrom', { s: tle.source })}` : ''}</p>
      </section>

      <section className="panel live-mars" data-vex="mars-today">
        <h2>🔴 {t('live.marsTitle')}</h2>
        {mars === null && <p className="muted">{t('common.loading')}</p>}
        {mars === 'err' && <p className="warn-text">{t('live.marsErr')}</p>}
        {mars && mars !== 'err' && mars.length > 0 && (
          <>
            <p className="small">{t('live.marsLead', { sol: num(mars[0].sol), date: mars[0].date.slice(0, 10) })}</p>
            <div className="mars-strip">
              {mars.map((m) => (
                <a key={m.id} href={m.link} target="_blank" rel="noreferrer" className="mars-shot">
                  <img src={m.url} alt={t('live.marsAlt', { cam: cameraName(m.camera), sol: m.sol })} loading="lazy" />
                  <span>{cameraName(m.camera)} · Sol {m.sol}</span>
                </a>
              ))}
            </div>
            <p className="small muted">{t('live.marsCredit', { c: mars[0].credit })}</p>
          </>
        )}
        {twin && (
          <p className="note">{t('live.twin', { site: twin.name, pct: num(twin.pct) })} <Link to={`/site/${twin.id}`}>{t('live.openSite')}</Link></p>
        )}
      </section>

      <section className="panel live-events" data-vex="events">
        <h2>🌍 {t('live.evTitle')}</h2>
        <p className="small muted">{t('live.evLead', { place: where.name })}</p>
        {events === null && <p className="muted">{t('common.loading')}</p>}
        {events === 'err' && <p className="warn-text">{t('live.evErr')}</p>}
        {events && events !== 'err' && (events.length ? (
          <ul className="ev-list">
            {events.map((e) => (
              <li key={e.id}>
                <span className="ev-ic" aria-hidden="true">{eventIcon(e.cat)}</span>
                <span><a href={e.link} target="_blank" rel="noreferrer">{e.title}</a><small className="muted"> · {e.date.slice(0, 10)} · {t('live.kmAway', { km: num(Math.round(e.km)) })}</small></span>
              </li>
            ))}
          </ul>
        ) : <p>{t('live.evNone')}</p>)}
        <p className="small muted">{t('live.evNote')}</p>
      </section>

      <CitizenScience />
    </div>
  );
}
