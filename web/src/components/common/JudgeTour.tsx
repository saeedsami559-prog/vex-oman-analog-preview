import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { nextStep, setTourStep, targetsFor, TOUR, tourShare, tourStep } from '../../lib/judgeTour';
import { emitVex } from '../../lib/vexBus';
import { hush, preloadVoice, setVoice, speak, upto, voiceOn } from '../../lib/voice';

/**
 * The judges' tour, built like the ones in our Mansoorah and Smart Plant Pot projects:
 * - a bar at the top: the stop's title, n/N, progress, back, pause, next, voice, full screen and close;
 * - a green frame that glides to the part of the page each line is about (the rest of the page dims a little);
 * - VEX's speech bubble beside the frame: "…" while the voice gets ready, then the words follow the voice as it
 *   plays (every line is pre-recorded in public/voice, so the voice and the words always go together);
 * - between pages, a short card names the next stop while the frame and bubble fade out, then they come back
 *   where the next part is.
 * Keys: → / PageDown next, ← / PageUp back, Space pause, F full screen, Escape stop.
 */
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const visible = (n: Element) => n.getClientRects().length > 0;
const CARD_MS = 1500;
const BAR_SPACE = 120; // keep framed parts below the bar

/** The first visible part for the line, waiting a little for the page to draw it; the fallbacks join after ~0.6 s. */
async function findTarget(sels: string[], alive: () => boolean): Promise<Element | null> {
  const best = sels.slice(0, -1);
  for (let i = 0; i < 24 && alive(); i++) {
    for (const s of i >= 4 ? sels : best) {
      const el = [...document.querySelectorAll(s)].find(visible);
      if (el) return el;
    }
    await wait(150);
  }
  return null;
}

/** Scroll the part into view below the bar and give the scroll time to settle. */
async function bringIntoView(el: Element) {
  const r = el.getBoundingClientRect();
  const bottom = window.innerHeight - (window.innerWidth < 640 ? 190 : 60);
  if (r.top >= BAR_SPACE && r.bottom <= bottom) return;
  el.scrollIntoView({ block: r.height > window.innerHeight * 0.55 ? 'start' : 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  await wait(reducedMotion() ? 0 : 560);
}

type Box = { l: number; t: number; w: number; h: number };

const I = {
  prev: <path d="M15 6l-6 6 6 6" />,
  next: <path d="M9 6l6 6-6 6" />,
  pause: <><rect x="7" y="5" width="3.5" height="14" rx="1" /><rect x="13.5" y="5" width="3.5" height="14" rx="1" /></>,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  on: <><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" /><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" /></>,
  off: <><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>,
  full: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  small: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};
const Icon = ({ d, flip }: { d: keyof typeof I; flip?: boolean }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className={flip ? 'flip-rtl' : undefined}
    fill={d === 'pause' || d === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{I[d]}</svg>
);

export default function JudgeTour() {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  const [step, setStep] = useState<number | null>(tourStep);
  const [line, setLine] = useState(0);
  const [paused, setPaused] = useState(false);
  const [voice, setVoiceState] = useState(voiceOn);
  const [card, setCard] = useState(false);
  const [target, setTarget] = useState<Element | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const [full, setFull] = useState(false);
  const timer = useRef(0);
  const bubble = useRef<HTMLDivElement>(null);
  const [bpos, setBpos] = useState<{ l: number; t: number; below: boolean } | null>(null);

  // another part of the site starts or stops the tour
  useEffect(() => {
    const h = () => { setStep(tourStep()); setLine(0); setPaused(false); };
    const v = () => setVoiceState(voiceOn());
    window.addEventListener('vex-tour', h);
    window.addEventListener('vex-voice', v);
    return () => { window.removeEventListener('vex-tour', h); window.removeEventListener('vex-voice', v); };
  }, []);

  const go = useCallback((i: number | null) => {
    window.clearTimeout(timer.current);
    hush();
    emitVex({ type: 'stopPresent' });
    setTourStep(i);
    if (i == null) { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); return; }
    nav(TOUR[i].route);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [nav]);

  const cur = step == null ? null : TOUR[step];
  useEffect(() => {
    document.body.classList.toggle('touring', cur != null);
    if (!cur) { setTarget(null); setText(null); }
  }, [cur]);

  // the card between stops (not before the first one): the frame and bubble fade out meanwhile
  useEffect(() => {
    if (step == null) return;
    setText(null);
    setTarget(null);
    if (step === 0) { setCard(false); return; }
    setCard(true);
    const id = window.setTimeout(() => setCard(false), CARD_MS);
    return () => window.clearTimeout(id);
  }, [step]);

  // fetch the voice of every line in the background as soon as the tour starts (they are pre-recorded files)
  useEffect(() => {
    if (step !== 0 || !voice) return;
    void preloadVoice(TOUR.flatMap((s) => Array.from({ length: s.lines }, (_, k) => t(`jt.${s.id}.l${k + 1}`))), lang);
  }, [step, voice, lang, t]);

  const advance = useCallback(() => {
    if (step == null) return;
    if (line + 1 < TOUR[step].lines) setLine(line + 1);
    else if (nextStep(step) != null) go(nextStep(step));
    else {
      // the goodbye, then the tour closes
      setLine(TOUR[step].lines); // a line index past the end means "bye"
    }
  }, [step, line, go]);

  // each line: find the part, bring it into view, frame it, then speak; move on when the line has been said
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (!cur || card) return;
    const bye = line >= cur.lines;
    const say = bye ? t('jt.bye') : t(`jt.${cur.id}.l${line + 1}`);
    let gone = false;
    const alive = () => !gone;
    void (async () => {
      if (voice) void preloadVoice([say], lang);
      setText('…');
      setShown(1);
      await wait(line === 0 ? 450 : 150);
      if (!bye) {
        const el = await findTarget(targetsFor(cur, line), alive);
        if (gone) return;
        if (el) await bringIntoView(el);
        if (gone) return;
        setTarget(el);
        await wait(reducedMotion() ? 0 : 420); // the frame glides there first
        if (gone) return;
      } else setTarget(null);
      if (paused) { setText(say); setShown(say.length); return; }
      let ok = false;
      if (voice) {
        ok = await speak(say, lang, () => { if (alive()) { setText(say); setShown(0); } }, (share) => { if (alive()) setShown(upto(say, share).length); });
        if (gone) return;
      }
      setText(say);
      if (!ok) {
        // no voice (turned off or not available): the words are typed a few at a time, then stay a moment to be read
        const words = say.split(' ');
        for (let k = 1; k <= words.length && !gone; k += 2) { setShown(words.slice(0, k).join(' ').length); await wait(70); }
        if (gone) return;
        setShown(say.length);
        await wait(Math.max(2200, say.length * 45));
      } else setShown(say.length);
      if (gone) return;
      timer.current = window.setTimeout(() => (bye ? go(null) : advance()), bye ? 2200 : 700);
    })();
    return () => { gone = true; window.clearTimeout(timer.current); hush(); };
  }, [cur, line, card, paused, voice, lang, t, advance, go]);

  // the frame follows its part when the page scrolls, resizes, or the part grows (maps and charts load late)
  useEffect(() => {
    if (!target || card) { setBox(null); return; }
    let raf = 0;
    const place = () => {
      if (!target.isConnected) { setBox(null); return; }
      const r = target.getBoundingClientRect();
      const pad = window.innerWidth < 640 ? 6 : 10;
      const l = Math.max(4, r.left - pad), tp = Math.max(60, r.top - pad); // never under the bar
      const w = Math.min(window.innerWidth - 4, r.right + pad) - l, h = Math.min(window.innerHeight - 4, r.bottom + pad) - tp;
      setBox((b) => (b && Math.abs(b.l - l) < 0.5 && Math.abs(b.t - tp) < 0.5 && Math.abs(b.w - w) < 0.5 && Math.abs(b.h - h) < 0.5 ? b : { l, t: tp, w: Math.max(0, w), h: Math.max(0, h) }));
    };
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    place();
    const id = window.setInterval(place, 400);
    window.addEventListener('scroll', on, { passive: true, capture: true });
    window.addEventListener('resize', on);
    return () => { cancelAnimationFrame(raf); window.clearInterval(id); window.removeEventListener('scroll', on, { capture: true }); window.removeEventListener('resize', on); };
  }, [target, card]);

  // the bubble sits beside the frame: below it when there is room, else above; on a phone, at the bottom
  useLayoutEffect(() => {
    const b = bubble.current;
    if (!b || !text) { setBpos(null); return; }
    const vw = window.innerWidth, vh = window.innerHeight, bw = b.offsetWidth, bh = b.offsetHeight;
    if (vw < 640 || !box) { setBpos(null); return; }
    const below = box.t + box.h + 14 + bh < vh - 12;
    const above = box.t - 14 - bh >= BAR_SPACE - 50;
    if (!below && !above) { setBpos(null); return; } // a tall part: the bubble waits at the bottom of the screen
    const top = below ? box.t + box.h + 14 : box.t - 14 - bh;
    const rtl = document.documentElement.dir === 'rtl';
    const anchor = rtl ? box.l + box.w - bw : box.l;
    setBpos({ l: Math.max(12, Math.min(vw - bw - 12, anchor)), t: Math.min(vh - bh - 12, top), below });
  }, [box, text, shown]);

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const toggleVoice = () => { const v = !voice; setVoice(v); setVoiceState(v); };
  const back = () => { if (step == null) return; if (line > 0 && line < TOUR[step].lines) setLine(line - 1); else if (step > 0) go(step - 1); };

  // presenter keys
  useEffect(() => {
    if (step == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) { go(null); return; }
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'PageDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) { e.preventDefault(); advance(); }
      else if (e.key === 'PageUp' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) { e.preventDefault(); back(); }
      else if (e.key === ' ') { e.preventDefault(); setPaused((p) => !p); }
      else if (e.key === 'f' || e.key === 'F') toggleFull();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (step == null || !cur) return null;
  const bye = line >= cur.lines;
  const pct = Math.round(tourShare(step, Math.min(line, cur.lines - 1)) * 100);
  const canFull = typeof document !== 'undefined' && document.fullscreenEnabled;
  const words = text && text !== '…' ? text.slice(0, shown) : null;

  return (
    <div className="jt no-print">
      {box && <div className="jt-spot" style={{ left: box.l, top: box.t, width: box.w, height: box.h }} aria-hidden="true" />}
      {!box && !card && <div className="jt-dim" aria-hidden="true" />}
      {card && (
        <div className="jt-card" role="status">
          <small>{t('jt.upNext')} · {step + 1}/{TOUR.length}</small>
          <b>{t(`jt.${cur.id}.title`)}</b>
        </div>
      )}
      {text && !card && (
        <div ref={bubble} className={`jt-say ${bpos ? (bpos.below ? 'below' : 'above') : 'dock'}`} style={bpos ? { left: bpos.l, top: bpos.t } : undefined} key={`${step}-${line}`}>
          <span className="jt-face" aria-hidden="true"><i /><i /></span>
          <p aria-live="polite">
            {words ?? <span className="jt-dots" aria-label={t('jt.wait')}><i /><i /><i /></span>}
            {words != null && shown < (text?.length ?? 0) && <i className="jt-caret" aria-hidden="true" />}
          </p>
        </div>
      )}
      <section className="jt-bar" role="region" aria-label={t('jt.label')}>
        <span className="jt-title"><span aria-hidden="true">🎬</span> {bye ? t('jt.label') : t(`jt.${cur.id}.title`)}</span>
        <span className="jt-n">{step + 1}/{TOUR.length}</span>
        {voice && <span className="jt-ai" title={t('jt.voiceOff')}>{t('jt.aiVoice')}</span>}
        <span className="jt-prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></span>
        <span className="jt-btns">
          <button type="button" onClick={back} disabled={step === 0 && line === 0} aria-label={t('jt.back')} title={t('jt.back')}><Icon d="prev" flip /></button>
          <button type="button" className="jt-main" onClick={() => setPaused((p) => !p)} aria-label={paused ? t('jt.play') : t('jt.pause')} title={paused ? t('jt.play') : t('jt.pause')}><Icon d={paused ? 'play' : 'pause'} /></button>
          <button type="button" onClick={advance} aria-label={t('jt.next')} title={t('jt.next')}><Icon d="next" flip /></button>
          <span className="jt-sep" aria-hidden="true" />
          <button type="button" onClick={toggleVoice} aria-pressed={voice} aria-label={voice ? t('jt.voiceOff') : t('jt.voiceOn')} title={voice ? t('jt.voiceOff') : t('jt.voiceOn')}><Icon d={voice ? 'on' : 'off'} /></button>
          {canFull && <button type="button" className="jt-wide" onClick={toggleFull} aria-pressed={full} aria-label={t('jt.full')} title={t('jt.full')}><Icon d={full ? 'small' : 'full'} /></button>}
          <button type="button" className="jt-x" onClick={() => go(null)} aria-label={t('jt.stop')} title={t('jt.stop')}><Icon d="close" /></button>
        </span>
      </section>
    </div>
  );
}

/** The button that starts the tour. */
export function JudgeTourButton({ className = 'btn primary' }: { className?: string }) {
  const { t } = useI18n();
  const nav = useNavigate();
  return (
    <button type="button" className={className} onClick={() => { setVoice(true); setTourStep(0); nav(TOUR[0].route); }}>🎬 {t('jt.start')}</button>
  );
}
