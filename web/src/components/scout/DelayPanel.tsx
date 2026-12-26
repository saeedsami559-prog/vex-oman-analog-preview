import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../../i18n';
import { COMPRESSIONS, CommandLink, oneWayDelayS, splitDuration, type Cmd, type LinkBody } from '../../lib/commsDelay';
import type { DroneHandle } from './DroneView';

const CMDS: Cmd[] = ['takeOff', 'alt60', 'alt120', 'photo', 'returnHome', 'land'];

/** Mission-control delay: send commands from "Earth" and wait for the light-time delay (lib/commsDelay.ts). Off by default. */
export default function DelayPanel({ drone }: { drone: RefObject<DroneHandle> }) {
  const { t, num } = useI18n();
  const [mode, setMode] = useState<'off' | LinkBody>('off');
  const [comp, setComp] = useState(60);
  const [, force] = useState(0);
  const [dropped, setDropped] = useState(0);
  const exec = (c: Cmd) => {
    const d = drone.current;
    if (!d) return;
    if (c === 'takeOff') d.takeOff(); else if (c === 'land') { d.setAuto(false); d.land(); } else if (c === 'returnHome') d.returnHome();
    else if (c === 'photo') d.photo(); else if (c === 'alt60') d.setAltitude(60); else if (c === 'alt120') d.setAltitude(120);
  };
  const execRef = useRef(exec);
  execRef.current = exec;
  const delayS = useMemo(() => (mode === 'off' ? 0 : oneWayDelayS(mode, new Date())), [mode]);
  const link = useMemo(() => new CommandLink((c) => execRef.current(c), delayS, 1), [delayS]);
  const compression = mode === 'moon' ? 1 : comp;
  link.compression = compression;

  useEffect(() => {
    if (mode === 'off') return;
    const id = window.setInterval(() => { link.tick(Date.now()); force((x) => x + 1); }, 200);
    return () => window.clearInterval(id);
  }, [mode, link]);

  const switchTo = (m: 'off' | LinkBody) => {
    const n = link.cancelAll();
    setDropped(n);
    setMode(m);
  };
  const dur = (s: number) => { const d = splitDuration(s); return d.min ? t('md.minSec', { m: num(d.min), s: num(d.sec) }) : t('md.sec', { s: num(d.sec, 1) }); };
  const now = Date.now();

  return (
    <div className="md-panel" data-vex="delay">
      <div className="md-head">
        <strong>📡 {t('md.title')}</strong>
        <div className="seg mini-seg" role="group" aria-label={t('md.title')}>
          {(['off', 'mars', 'moon'] as const).map((m) => (
            <button key={m} type="button" className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => switchTo(m)}>{t(`md.m_${m}`)}</button>
          ))}
        </div>
      </div>
      {mode === 'off' && <p className="small muted">{dropped ? t('md.dropped', { n: num(dropped) }) : t('md.offNote')}</p>}
      {mode !== 'off' && (
        <>
          <p className="small">
            {t('md.real', { body: t(`md.m_${mode}`), d: dur(delayS) })}
            {mode === 'mars' && (
              <label className="md-comp"> {t('md.comp')}{' '}
                <select value={comp} onChange={(e) => setComp(Number(e.target.value))}>
                  {COMPRESSIONS.mars.map((c) => <option key={c} value={c}>×{num(c)}</option>)}
                </select>
              </label>
            )}
          </p>
          <p className="small"><b>{t('md.wait', { d: dur(link.delayMs / 1000) })}</b>{compression > 1 && <span className="muted"> · {t('md.realBeside', { d: dur(delayS), c: num(compression) })}</span>}</p>
          <div className="action-row">
            {CMDS.map((c) => <button key={c} type="button" className="btn small" onClick={() => { link.send(c, Date.now()); force((x) => x + 1); }}>{t(`md.c_${c}`)}</button>)}
          </div>
          {link.pending.length > 0 && (
            <ul className="md-queue small" aria-live="polite">
              {link.pending.map((p) => <li key={p.id}>📤 {t(`md.c_${p.cmd}`)} — {t('md.arrives', { d: dur(Math.max(0, (p.arriveAt - now) / 1000)) })}</li>)}
            </ul>
          )}
          {link.done.length > 0 && (
            <ul className="md-queue small muted">
              {link.done.slice(0, 3).map((d) => <li key={d.id}>✅ {t(`md.c_${d.cmd}`)} — {d.confirmAt > now ? t('md.confirmIn', { d: dur((d.confirmAt - now) / 1000) }) : t('md.confirmed')}</li>)}
            </ul>
          )}
          <p className="small muted">{t('md.honest')}</p>
        </>
      )}
    </div>
  );
}
