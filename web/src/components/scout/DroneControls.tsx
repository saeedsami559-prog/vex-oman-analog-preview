import { useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../../i18n';
import type { DroneHandle, Telemetry } from './DroneView';
import Icon from './Icon';

const compass = (h: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(h / 45) % 8];

/** A small HUD drawn over a drone view: phase, height above ground, speed and heading. */
export function DroneHud({ tel }: { tel: Telemetry | null }) {
  const { t, num } = useI18n();
  if (!tel) return null;
  return (
    <div className="hud hud-top mini-hud" dir="ltr" aria-live="off">
      <span className={`hud-phase ${tel.phase}`}>{t(`scout.ph_${tel.phase}`)}{tel.auto ? ` · ${t('dc.auto')}` : ''}</span>
      <span><b>H</b> {num(Math.round(tel.agl))} m</span>
      <span><b>H.S</b> {num(tel.speed / 10, 1)} m/s</span>
      <span>{Math.round(tel.heading).toString().padStart(3, '0')}° {compass(tel.heading)}</span>
    </div>
  );
}

/**
 * Fly it yourself: the controls of VEX Scout's drone for the land and tower views. Take off or land, hold a
 * height, switch the camera, start or stop the guided tour, and fly back to the start. Keys and touch sticks
 * work as in VEX Scout once the view has focus.
 */
export default function DroneControls({
  drone, tel, onTour, touring, extra,
}: { drone: RefObject<DroneHandle>; tel: Telemetry | null; onTour: () => void; touring: boolean; extra?: React.ReactNode }) {
  const { t, num } = useI18n();
  const landed = !tel || tel.phase === 'landed';
  // touch sticks: on by themselves on phones and tablets, and a button turns them on anywhere (a touch laptop, a demo screen)
  const box = useRef<HTMLDivElement>(null);
  const [joys, setJoys] = useState(() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } });
  useEffect(() => { box.current?.closest('.land-drone')?.classList.toggle('joys-on', joys); }, [joys]);
  const focus = () => (document.activeElement as HTMLElement | null)?.closest('.land-drone')?.querySelector<HTMLElement>('.drone-view')?.focus();
  const act = (f: () => void) => () => { f(); window.setTimeout(focus, 0); };
  return (
    <div className="drone-controls no-print" ref={box}>
      <div className="action-row">
        {landed ? (
          <button type="button" className="btn primary" onClick={act(() => drone.current?.takeOff())}><Icon name="takeoff" />{t('scout.takeOff')}</button>
        ) : (
          <button type="button" className="btn ghost" onClick={act(() => { drone.current?.setAuto(false); drone.current?.land(); })}><Icon name="land" />{t('scout.land')}</button>
        )}
        <button type="button" className={`btn ${touring ? 'primary' : 'ghost'}`} onClick={act(() => (touring ? drone.current?.setAuto(false) : onTour()))}>
          <Icon name="route" />{touring ? t('dc.stopTour') : t('dc.tour')}
        </button>
        <button type="button" className="btn ghost" onClick={act(() => drone.current?.returnHome())} disabled={landed}><Icon name="home" />{t('dc.back')}</button>
        <button type="button" className="btn ghost" onClick={act(() => drone.current?.photo())}><Icon name="camera" />{t('scout.photo')}</button>
        {extra}
      </div>
      <div className="action-row fly-tools">
        <div className="seg mini-seg" role="group" aria-label={t('scout.altLabel')}>
          {[30, 60, 120, 300].map((m) => (
            <button key={m} type="button" className={tel?.holdAgl === m ? 'active' : ''} onClick={act(() => drone.current?.setAltitude(m))}>{num(m)} m</button>
          ))}
        </div>
        <div className="seg mini-seg" role="group" aria-label={t('scout.camLabel')}>
          <button type="button" className={tel?.cam !== 'chase' ? 'active' : ''} onClick={act(() => drone.current?.setCam('fpv'))}><Icon name="camera" size={15} />{t('scout.camFpv')}</button>
          <button type="button" className={tel?.cam === 'chase' ? 'active' : ''} onClick={act(() => drone.current?.setCam('chase'))}><Icon name="takeoff" size={15} />{t('scout.camChase')}</button>
        </div>
        <button type="button" className={`btn small ${joys ? 'primary' : 'ghost'}`} aria-pressed={joys} onClick={() => setJoys((j) => !j)}>🎮 {t('dc.sticks')}</button>
        {tel?.pad && <span className="pad-state on">🎮 {t('scout.padOn')}</span>}
      </div>
      <details className="controls-help">
        <summary>{t('scout.howTo')}</summary>
        <p className="small">{t('scout.keys')}</p>
        <p className="small">{t('scout.touch')}</p>
        <p className="small">{t('dc.mapHelp')}</p>
      </details>
    </div>
  );
}
