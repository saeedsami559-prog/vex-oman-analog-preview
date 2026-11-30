import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { nextStep, setTourStep, TOUR, tourStep } from '../../lib/judgeTour';
import { emitVex } from '../../lib/vexBus';
import { canSpeak, setVoice } from '../../lib/voice';

const LEAD_MS = 2600; // let the page and its data appear before VEX speaks
const MAX_STEP_MS = 70_000; // a stop never holds the tour longer than this

/** The judges' tour bar: progress, back, pause, next and stop. Mounted once in the layout. */
export default function JudgeTour() {
  const { t } = useI18n();
  const nav = useNavigate();
  const [step, setStep] = useState<number | null>(tourStep);
  const [paused, setPaused] = useState(false);
  const timers = useRef<number[]>([]);
  const clear = () => { timers.current.forEach((x) => window.clearTimeout(x)); timers.current = []; };

  useEffect(() => {
    const h = () => setStep(tourStep());
    window.addEventListener('vex-tour', h);
    return () => window.removeEventListener('vex-tour', h);
  }, []);

  const go = useCallback((i: number | null) => {
    clear();
    emitVex({ type: 'stopPresent' });
    setTourStep(i);
    if (i == null) { emitVex({ type: 'say', text: t('jt.bye') }); return; }
    nav(TOUR[i].route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [nav, t]);

  // at each stop: wait for the page, then VEX presents it
  useEffect(() => {
    if (step == null || paused) return;
    clear();
    const s = TOUR[step];
    timers.current.push(window.setTimeout(() => {
      const lines = Array.from({ length: s.lines }, (_, k) => ({ text: t(`jt.${s.id}.l${k + 1}`), target: s.target?.[k] }));
      emitVex({ type: 'present', lines });
    }, LEAD_MS));
    timers.current.push(window.setTimeout(() => go(nextStep(step)), MAX_STEP_MS));
    return clear;
  }, [step, paused, t, go]);

  // when VEX has finished this stop, move on
  useEffect(() => {
    if (step == null || paused) return;
    const done = () => { timers.current.push(window.setTimeout(() => go(nextStep(step)), 1500)); };
    window.addEventListener('vex-present-done', done);
    return () => window.removeEventListener('vex-present-done', done);
  }, [step, paused, go]);

  if (step == null) return null;
  return (
    <div className="judge-tour no-print" role="region" aria-label={t('jt.label')}>
      <b>🎬 {t(`jt.${TOUR[step].id}.title`)}</b>
      <span className="jt-n">{step + 1}/{TOUR.length}</span>
      <span className="jt-bar" aria-hidden="true"><i style={{ width: `${((step + 1) / TOUR.length) * 100}%` }} /></span>
      <button type="button" className="btn tiny ghost" disabled={step === 0} onClick={() => go(step - 1)} aria-label={t('jt.back')}>◀</button>
      <button type="button" className="btn tiny ghost" onClick={() => { setPaused((p) => !p); emitVex({ type: 'stopPresent' }); }} aria-label={paused ? t('jt.play') : t('jt.pause')}>{paused ? '▶' : '⏸'}</button>
      <button type="button" className="btn tiny ghost" onClick={() => go(nextStep(step))} aria-label={t('jt.next')}>⏭</button>
      <button type="button" className="btn tiny ghost" onClick={() => go(null)} aria-label={t('jt.stop')}>✕</button>
    </div>
  );
}

/** The button that starts the tour. */
export function JudgeTourButton({ className = 'btn primary' }: { className?: string }) {
  const { t } = useI18n();
  const nav = useNavigate();
  return (
    <button type="button" className={className} onClick={() => { if (canSpeak()) setVoice(true); setTourStep(0); nav(TOUR[0].route); }}>🎬 {t('jt.start')}</button>
  );
}
