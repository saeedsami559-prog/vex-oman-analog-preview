import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { ACCESSORIES, fromCode, loadCrew, makeCrew, rankOf, RANKS, ROLES, saveCrew, toCode, unlocked, type Crew, type Destination, type Role } from '../../lib/crew';
import { doneCount, loadMissions, MISSIONS, saveMissions, type MissionState } from '../../lib/missions';
import { emitVex } from '../../lib/vexBus';
import { DroneSvg } from '../vex/VexBuddy';

/** Open the crew card from anywhere (the header button, VEX, a mission). */
export const openCrew = () => window.dispatchEvent(new Event('vex-crew-open'));

const ROLE_ICON: Record<Role, string> = { explorer: '🧭', engineer: '🛠️', scientist: '🔬', landowner: '🏡' };

/**
 * Join the crew: the site's sign-in, modelled on the Smart Plant Pot's sign-in card (logo, title, a
 * "new / returning" switch, one short form), but for a space app with no server: the card stays on this
 * device, a crew code carries it to another one, and nothing is sent anywhere.
 */
export default function CrewModal() {
  const { t, num } = useI18n();
  const [open, setOpen] = useState(false);
  const [crew, setCrew] = useState<Crew | null>(loadCrew);
  const [mode, setMode] = useState<'new' | 'code'>('new');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('explorer');
  const [dest, setDest] = useState<Destination>('mars');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [missions, setMissions] = useState<MissionState>(loadMissions);
  const box = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const o = () => { setCrew(loadCrew()); setMissions(loadMissions()); setErr(null); setOpen(true); };
    const c = () => setCrew(loadCrew());
    window.addEventListener('vex-crew-open', o);
    window.addEventListener('vex-crew', c);
    return () => { window.removeEventListener('vex-crew-open', o); window.removeEventListener('vex-crew', c); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    window.setTimeout(() => (first.current ?? box.current?.querySelector<HTMLElement>('button'))?.focus(), 30);
    return () => window.removeEventListener('keydown', esc);
  }, [open, crew]);

  if (!open) return null;
  const done = doneCount(missions);
  const rank = rankOf(done);
  const nextRank = RANKS.find((r) => r.need > done);

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'code') {
      const d = fromCode(code);
      if (!d) { setErr(t('crew.badCode')); return; }
      saveCrew(d.crew);
      if (d.missions && typeof d.missions === 'object') { saveMissions(d.missions as MissionState); setMissions(d.missions as MissionState); }
      setCrew(d.crew);
      emitVex({ type: 'say', text: t('crew.welcomeBack', { name: d.crew.callSign }) });
      return;
    }
    const c = makeCrew(name, role, dest);
    if (!c) { setErr(t('crew.badName')); return; }
    saveCrew(c);
    setCrew(c);
    emitVex({ type: 'mood', mood: 'excited', sparkle: true });
    emitVex({ type: 'say', text: t('crew.welcome', { name: c.callSign, dest: t(`crew.dest.${c.dest}`) }) });
  };
  const wear = (a: Crew['accessory']) => {
    if (!crew || !unlocked(a, done)) return;
    const c = { ...crew, accessory: a };
    saveCrew(c);
    setCrew(c);
    emitVex({ type: 'mood', mood: 'happy', sparkle: true });
  };
  const copyCode = async () => {
    if (!crew) return;
    try { await navigator.clipboard.writeText(toCode(crew, missions)); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };
  const leave = () => {
    if (!window.confirm(t('crew.leaveConfirm'))) return;
    saveCrew(null);
    setCrew(null);
  };

  return (
    <div className="crew-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="crew-card panel" role="dialog" aria-modal="true" aria-labelledby="crew-title" ref={box}>
        <button type="button" className="vex-x crew-x" onClick={() => setOpen(false)} aria-label={t('vex.close')}>×</button>
        <div className="crew-logo" aria-hidden="true"><DroneSvg face={crew ? 'happy' : 'idle'} blink={false} eye={[0, 0]} acc={crew?.accessory ?? 'none'} /></div>

        {!crew ? (
          <>
            <h2 id="crew-title">{t('crew.joinTitle')}</h2>
            <p className="muted small">{t('crew.joinLead')}</p>
            <div className="seg crew-seg" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'active' : ''} onClick={() => { setMode('new'); setErr(null); }}>{t('crew.new')}</button>
              <button type="button" role="tab" aria-selected={mode === 'code'} className={mode === 'code' ? 'active' : ''} onClick={() => { setMode('code'); setErr(null); }}>{t('crew.haveCode')}</button>
            </div>
            <form onSubmit={join} className="crew-form" noValidate>
              {mode === 'new' ? (
                <>
                  <label>{t('crew.callSign')}
                    <input ref={first} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoComplete="nickname" dir="auto" placeholder={t('crew.callSignHint')} aria-describedby="crew-name-help" />
                  </label>
                  <small id="crew-name-help" className="muted">{t('crew.callSignHelp')}</small>
                  <fieldset>
                    <legend>{t('crew.role')}</legend>
                    <div className="crew-chips">
                      {ROLES.map((r) => <button key={r} type="button" className={`chip ${role === r ? 'on' : ''}`} aria-pressed={role === r} onClick={() => setRole(r)}>{ROLE_ICON[r]} {t(`crew.roles.${r}`)}</button>)}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend>{t('crew.destTitle')}</legend>
                    <div className="crew-chips">
                      {(['moon', 'mars'] as Destination[]).map((d) => <button key={d} type="button" className={`chip ${dest === d ? 'on' : ''}`} aria-pressed={dest === d} onClick={() => setDest(d)}>{d === 'moon' ? '🌕' : '🔴'} {t(`crew.dest.${d}`)}</button>)}
                    </div>
                  </fieldset>
                </>
              ) : (
                <label>{t('crew.code')}
                  <textarea ref={first as unknown as React.RefObject<HTMLTextAreaElement>} value={code} onChange={(e) => setCode(e.target.value)} rows={3} dir="ltr" placeholder="VEX1-…" />
                </label>
              )}
              {err && <p className="warn-text small" role="alert">{err}</p>}
              <button type="submit" className="btn primary crew-submit">{mode === 'new' ? t('crew.start') : t('crew.restore')}</button>
              <p className="muted small">{t('crew.privacy')}</p>
            </form>
          </>
        ) : (
          <>
            <h2 id="crew-title">{t('crew.cardTitle')}</h2>
            <div className="crew-id">
              <p className="crew-rank">{t(`crew.rank.${rank}`)}</p>
              <p className="crew-name" dir="auto">{crew.callSign}</p>
              <p className="small">{ROLE_ICON[crew.role]} {t(`crew.roles.${crew.role}`)} · {crew.dest === 'moon' ? '🌕' : '🔴'} {t(`crew.dest.${crew.dest}`)}</p>
              <p className="small muted">{t('crew.progress', { done: num(done), total: num(MISSIONS.length) })}{nextRank ? ` · ${t('crew.nextRank', { rank: t(`crew.rank.${nextRank.id}`), n: num(nextRank.need - done) })}` : ''}</p>
              <div className="crew-bar" aria-hidden="true"><i style={{ width: `${(done / MISSIONS.length) * 100}%` }} /></div>
            </div>
            <h3 className="small">{t('crew.accTitle')}</h3>
            <div className="crew-acc">
              {ACCESSORIES.map((a) => {
                const ok = unlocked(a.id, done);
                return (
                  <button key={a.id} type="button" className={`crew-acc-item ${crew.accessory === a.id ? 'on' : ''}`} disabled={!ok} aria-pressed={crew.accessory === a.id} onClick={() => wear(a.id)} title={ok ? t(`crew.acc.${a.id}`) : t('crew.locked', { n: num(a.need) })}>
                    <DroneSvg face="idle" blink={false} eye={[0, 0]} acc={a.id} />
                    <small>{ok ? t(`crew.acc.${a.id}`) : `🔒 ${t('crew.locked', { n: num(a.need) })}`}</small>
                  </button>
                );
              })}
            </div>
            <div className="crew-actions">
              <button type="button" className="btn small" onClick={() => { setOpen(false); emitVex({ type: 'open' }); }}>{t('crew.missions')}</button>
              <button type="button" className="btn ghost small" onClick={() => void copyCode()}>{copied ? t('lc.copied') : t('crew.copyCode')}</button>
              <button type="button" className="btn ghost small" onClick={leave}>{t('crew.leave')}</button>
            </div>
            <p className="muted small">{t('crew.privacy')}</p>
          </>
        )}
      </div>
    </div>
  );
}
