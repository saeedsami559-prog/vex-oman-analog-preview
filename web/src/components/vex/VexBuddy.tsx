import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useDataset } from '../../lib/data';
import { tourRunning } from '../../lib/judgeTour';
import { asMood, emitVex, onVex, projectKnowledge, sendCommands, vexPage, type Mood } from '../../lib/vexBus';
import { actionRoute, asksWhatDone, cleanActions, gazetteer, parseCommand, resolveActions, type GazPlace, type VexAction } from '../../lib/vexActions';
import { loadPlaces } from '../../lib/places';
import { applyEvent, doneCount, loadMissions, MISSIONS, saveMissions, type MissionState, type ProgressEvent } from '../../lib/missions';
import { buildNotices, type Notice } from '../../lib/notices';
import { useEnvironment } from '../../lib/environment';
import { loadLog } from '../../lib/missionLog';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { initPet, petDrop, petGoTo, petHome, petPickUp, petPoke, petStep, type PetMode, type PetState } from '../../lib/vexPet';
import { nextChatter, pageKeyOf, pickLine } from '../../lib/vexTalk';
import { lineMs } from '../../lib/narrate';
import { offlineAnswer } from '../../lib/vexOffline';
import { loadCrew, rankOf, type Accessory, type Crew } from '../../lib/crew';
import { canListen, canSpeak, hush, listen, preloadVoice, setVoice, speak, upto, voiceOn } from '../../lib/voice';
import { loadFeedback, rate, saveFeedback, type Reason, type Vote } from '../../lib/feedback';

/**
 * VEX, the drone guide: a small SVG drone with a screen face that lives in a corner of every page.
 * Idle it hovers, blinks and follows the pointer; tapped, it jumps and opens "Ask VEX". While you type it
 * tilts its head; while the AI thinks its rotors speed up and dots run on its screen; then it acts out the
 * answer's mood and can fly to the element it talks about. prefers-reduced-motion keeps it still.
 */

type Ui = 'open' | 'min' | 'hidden';
type Face = Mood | 'idle' | 'listening' | 'sleep' | 'dizzy';
interface Msg { role: 'user' | 'assistant'; text: string; did?: boolean; err?: boolean; cached?: boolean; provider?: string; builtin?: boolean; vote?: Vote; askWhy?: boolean }

const UI_KEY = 'vex-ui';
const CACHE_KEY = 'vex-answers';
const GENERAL_CHIPS = ['vex.chips.mars', 'vex.chips.land', 'vex.chips.data'];
/** Answers of the live assistant to common questions, reviewed and kept for when the AI is busy (public/data). */
let savedAnswers: Record<string, { answer: string; mood: string }> = {};
if (typeof window !== 'undefined') {
  void fetch(`${import.meta.env.BASE_URL}data/vex-saved-answers.json`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.answers) savedAnswers = j.answers; }).catch(() => undefined);
}

const readUi = (): Ui => {
  try {
    const v = localStorage.getItem(UI_KEY);
    return v === 'min' || v === 'hidden' ? v : 'open';
  } catch {
    return 'open';
  }
};
const readCache = (): Record<string, { answer: string; mood: Mood }> => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
};
const writeCache = (k: string, v: { answer: string; mood: Mood }) => {
  try {
    const c = readCache();
    c[k] = v;
    const keys = Object.keys(c);
    if (keys.length > 60) delete c[keys[0]];
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* storage unavailable: no offline answers */
  }
};

/** The face on VEX's screen for each mood. */
function FaceSvg({ face, blink, eye }: { face: Face; blink: boolean; eye: [number, number] }) {
  const [ex, ey] = eye;
  const eyeH = blink ? 1.2 : face === 'happy' || face === 'excited' ? 0 : 7;
  const eyes =
    face === 'sleep' ? (
      <g className="vex-eyes" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M22 35 q4 3 8 0" /><path d="M42 35 q4 3 8 0" />
      </g>
    ) : face === 'dizzy' ? (
      <g className="vex-eyes vex-swirl" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M26 34 m-4 0 a4 4 0 1 0 8 0 a3 3 0 1 0 -6 0 a1.5 1.5 0 1 0 3 0" />
        <path d="M46 34 m-4 0 a4 4 0 1 0 8 0 a3 3 0 1 0 -6 0 a1.5 1.5 0 1 0 3 0" />
      </g>
    ) : face === 'happy' || face === 'excited' ? (
      <g className="vex-eyes" transform={`translate(${ex} ${ey})`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        <path d="M22 37 q5 -7 10 0" />
        <path d="M40 37 q5 -7 10 0" />
      </g>
    ) : face === 'unsure' ? (
      <g className="vex-eyes" transform={`translate(${ex} ${ey})`} fill="currentColor">
        <rect x="23" y="31" width="7" height={eyeH} rx="3" />
        <text x="44" y="40" fontSize="13" fontWeight="700" textAnchor="middle" fill="currentColor">?</text>
      </g>
    ) : (
      <g className="vex-eyes" transform={`translate(${ex} ${ey})`} fill="currentColor">
        <rect x="23" y={34 - eyeH / 2} width="7" height={Math.max(1.2, eyeH)} rx="3" />
        <rect x="42" y={34 - eyeH / 2} width="7" height={Math.max(1.2, eyeH)} rx="3" />
        {face === 'worried' && <path d="M21 27 l9 3 M51 27 l-9 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
      </g>
    );
  const mouth =
    face === 'sleep' ? (
      <ellipse cx="36" cy="46" rx="2.4" ry="1.6" fill="currentColor" />
    ) : face === 'dizzy' ? (
      <path d="M28 46 q4 -3 8 0 q4 3 8 0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    ) : face === 'thinking' ? (
      <g className="vex-dots" fill="currentColor"><circle cx="29" cy="46" r="2" /><circle cx="36" cy="46" r="2" /><circle cx="43" cy="46" r="2" /></g>
    ) : face === 'worried' ? (
      <path d="M29 48 q7 -5 14 0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    ) : face === 'excited' ? (
      <path d="M28 43 q8 9 16 0 z" fill="currentColor" />
    ) : face === 'unsure' ? (
      <path d="M30 47 h12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    ) : face === 'listening' ? (
      <circle cx="36" cy="46" r="2.6" fill="currentColor" />
    ) : (
      <path d="M29 44 q7 6 14 0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    );
  return <g className="vex-face">{eyes}{mouth}</g>;
}

/** Accessories VEX wears once the visitor's crew has finished enough missions (lib/crew.ts). */
function AccessorySvg({ acc }: { acc: Accessory }) {
  if (acc === 'helmet') return <path d="M11 44 a25 25 0 0 1 50 0" fill="rgba(180,220,255,0.16)" stroke="rgba(210,235,255,0.8)" strokeWidth="1.4" />;
  if (acc === 'flag') {
    // Oman's flag on the antenna: red band at the hoist, white, red and green stripes
    return (
      <g>
        <path d="M36 15 V3" stroke="var(--vex-body-2)" strokeWidth="1.2" />
        <rect x="36" y="3" width="3" height="8" fill="#db161b" />
        <rect x="39" y="3" width="9" height="2.7" fill="#ffffff" />
        <rect x="39" y="5.7" width="9" height="2.6" fill="#db161b" />
        <rect x="39" y="8.3" width="9" height="2.7" fill="#008000" />
      </g>
    );
  }
  if (acc === 'star') return <path d="M36 8 l2 4.2 4.6 .6 -3.4 3.2 .9 4.6 -4.1 -2.3 -4.1 2.3 .9 -4.6 -3.4 -3.2 4.6 -.6z" fill="#fde047" stroke="#ca8a04" strokeWidth=".6" />;
  return null;
}

export function DroneSvg({ face, blink, eye, acc = 'none' }: { face: Face; blink: boolean; eye: [number, number]; acc?: Accessory }) {
  return (
    <svg className="vex-svg" viewBox="0 0 72 72" aria-hidden="true">
      {/* arms and rotors */}
      <g className="vex-arms" stroke="var(--vex-body-2)" strokeWidth="3" strokeLinecap="round">
        <path d="M14 22 L22 26 M58 22 L50 26" />
      </g>
      <g className={`vex-rotor l ${acc === 'gold' ? 'gold' : ''}`}><ellipse cx="12" cy="18" rx="10" ry="2.4" /></g>
      <g className={`vex-rotor r ${acc === 'gold' ? 'gold' : ''}`}><ellipse cx="60" cy="18" rx="10" ry="2.4" /></g>
      <circle cx="12" cy="19.5" r="2" fill="var(--vex-body-2)" />
      <circle cx="60" cy="19.5" r="2" fill="var(--vex-body-2)" />
      {/* body and screen */}
      <rect x="14" y="22" width="44" height="36" rx="13" fill="var(--vex-body)" stroke="var(--vex-body-2)" strokeWidth="1.5" />
      <rect className="vex-screen" x="19" y="26" width="34" height="27" rx="8" />
      <g className="vex-face-wrap"><FaceSvg face={face} blink={blink} eye={eye} /></g>
      {/* antenna light and legs */}
      <path d="M36 22 v-5" stroke="var(--vex-body-2)" strokeWidth="2" />
      <circle className="vex-led" cx="36" cy="15" r="2.6" />
      <path d="M24 58 l-3 6 M48 58 l3 6" stroke="var(--vex-body-2)" strokeWidth="2.4" strokeLinecap="round" />
      <AccessorySvg acc={acc} />
    </svg>
  );
}

export default function VexBuddy() {
  const { t, tl, lang, dir } = useI18n();
  const data = useDataset();
  const [ui, setUi] = useState<Ui>(readUi);
  const [chat, setChat] = useState(false);
  const [face, setFace] = useState<Face>('idle');
  const [act, setAct] = useState<string>(''); // one-shot animation class: jump, spin, shake, loop
  const [sparkle, setSparkle] = useState(0);
  const [blink, setBlink] = useState(false);
  const [eye, setEye] = useState<[number, number]>([0, 0]);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  // VEX's voice: off by default, kept in this browser
  const [voice, setVoiceState] = useState(voiceOn);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const langRef = useRef(lang);
  langRef.current = lang;
  useEffect(() => { const h = () => setVoiceState(voiceOn()); window.addEventListener('vex-voice', h); return () => window.removeEventListener('vex-voice', h); }, []);
  const [hearing, setHearing] = useState(false);
  // the child voice's free daily quota can run out: say so once, instead of going silent without a word
  const [voiceRest, setVoiceRest] = useState(false);
  useEffect(() => {
    const h = () => setVoiceRest(true);
    window.addEventListener('vex-voice-rest', h);
    return () => window.removeEventListener('vex-voice-rest', h);
  }, []);
  // 👍 / 👎 on an answer, kept in this browser for the team (About page)
  const vote = (i: number, v: Vote, reason?: Reason) => {
    const a = msgs[i], q = [...msgs.slice(0, i)].reverse().find((m) => m.role === 'user');
    if (!a || !q) return;
    saveFeedback(rate(loadFeedback(), { at: new Date().toISOString(), q: q.text.slice(0, 300), a: a.text.slice(0, 600), vote: v, reason, page: page?.page ?? 'site', source: a.builtin ? 'builtin' : a.provider ?? 'ai' }));
    setMsgs((l) => l.map((m, k) => (k === i ? { ...m, vote: v, askWhy: v === 'down' && !reason } : m)));
  };
  const stopHear = useRef<(() => void) | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [fly] = useState<{ x: number; y: number } | null>(null);
  const [, setPageTick] = useState(0);
  const [tab, setTab] = useState<'ask' | 'missions' | 'news'>('ask');
  const [missions, setMissions] = useState<MissionState>(loadMissions);
  const [toast, setToast] = useState<string | null>(null);
  const [seenNews, setSeenNews] = useState<string>(() => { try { return localStorage.getItem('vex-news-seen') ?? ''; } catch { return ''; } });
  const [notifyOk, setNotifyOk] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const env = useEnvironment();
  // ---- screen pet: VEX flies around the page (see lib/vexPet.ts)
  const [roam, setRoam] = useState<boolean>(() => { try { return localStorage.getItem('vex-roam') !== 'off'; } catch { return true; } });
  const [petMode, setPetMode] = useState<PetMode>('home');
  const [below, setBelow] = useState(false);
  const [leftSide, setLeftSide] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pet = useRef<PetState | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const lastInput = useRef(Date.now());
  const drag = useRef<{ id: number; sx: number; sy: number; moved: boolean; lastX: number; dir: number; flips: number; t0: number } | null>(null);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const sayTimer = useRef(0);
  const [crew, setCrew] = useState<Crew | null>(loadCrew);
  useEffect(() => {
    const h = () => setCrew(loadCrew());
    window.addEventListener('vex-crew', h);
    window.addEventListener('storage', h);
    return () => { window.removeEventListener('vex-crew', h); window.removeEventListener('storage', h); };
  }, []);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const reduced = useMemo(() => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }, []);

  const saveUi = (v: Ui) => {
    setUi(v);
    try {
      localStorage.setItem(UI_KEY, v);
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
  };

  const play = useCallback((a: string, ms = 900) => {
    if (reduced) return;
    setAct(a);
    window.setTimeout(() => setAct((x) => (x === a ? '' : x)), ms);
  }, [reduced]);

  const actOut = useCallback((m: Mood, withSparkle = false) => {
    setFace(m);
    if (m === 'excited') { play('spin', 1100); setSparkle((s) => s + 1); }
    else if (m === 'happy') { play('jump', 700); if (withSparkle) setSparkle((s) => s + 1); }
    else if (m === 'worried') play('shake', 900);
    window.setTimeout(() => setFace((f) => (f === m ? 'idle' : f)), 6000);
  }, [play]);

  // blink every few seconds
  useEffect(() => {
    let id = 0;
    const loop = () => {
      id = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 140);
        loop();
      }, 2600 + Math.random() * 2600);
    };
    loop();
    return () => window.clearTimeout(id);
  }, []);

  // eyes follow the mouse or finger; a small loop after a while without input
  useEffect(() => {
    if (ui === 'hidden') return;
    let raf = 0, last = Date.now();
    const move = (e: PointerEvent) => {
      last = Date.now();
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = root.current?.querySelector('.vex-svg')?.getBoundingClientRect();
        if (!r) return;
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 200);
        setEye([(dx / d) * 3 * k, (dy / d) * 2.4 * k]);
      });
    };
    const key = () => { last = Date.now(); };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('keydown', key);
    const idle = window.setInterval(() => { if (Date.now() - last > 30000) { last = Date.now(); play('loop', 1400); } }, 5000);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('keydown', key);
      window.clearInterval(idle);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ui, play]);

  // fly to an element on the page, point at it, come back
  // point at an element: VEX stays where it is; the element gets a glowing frame and is scrolled into view
  const pointAt = useCallback((target: string, ms = 4200) => {
    const el = document.querySelector<HTMLElement>(`[data-vex="${target}"]`);
    if (!el) return;
    const r0 = el.getBoundingClientRect();
    if (r0.bottom < 70 || r0.top > window.innerHeight - 40) el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    el.classList.add('vex-highlight');
    window.setTimeout(() => el.classList.remove('vex-highlight'), ms);
  }, [reduced]);

  // ---- VEX does what the visitor asks (lib/vexActions.ts): open pages, go to places, fly the drone
  const navigate = useNavigate();
  const [did, setDid] = useState<{ at: number; text: string }[]>([]);
  const gazRef = useRef<Promise<GazPlace[]> | null>(null);
  const getGaz = useCallback(() => {
    if (!gazRef.current) gazRef.current = loadPlaces().then((p) => gazetteer(data.earth_sites, p?.towns ?? []));
    return gazRef.current;
  }, [data]);
  const runActions = useCallback((acts: VexAction[]) => {
    let to: string | null = null;
    const onPage: VexAction[] = [];
    const where = (a: VexAction) => a.name ?? a.place ?? (a.lat != null ? `${a.lat.toFixed(3)}, ${a.lon!.toFixed(3)}` : '');
    for (const a of acts) {
      if (a.type === 'scout' || a.type === 'drone' || a.type === 'start') { onPage.push(a); continue; }
      to = actionRoute(a);
      const text = a.type === 'open' ? t('vxa.open', { page: a.page === 'tower' ? t('scout.tabs.tower') : t(`nav.${a.page}`) })
        : a.type === 'land' ? t('vxa.land', { place: where(a) }) + (a.flood ? t('vxa.flood') : '') + (a.nasa ? t('vxa.nasa') : '')
          : t('vxa.tower', { place: where(a) });
      emitVex({ type: 'did', text });
    }
    if (onPage.length) {
      sendCommands(onPage);
      if (location.pathname !== '/scout' || searchParams.get('tab')) to = '/scout';
      else to = null;
    }
    if (to) navigate(to);
    // on a phone the chat covers the map: make room so the visitor sees VEX at work
    if (window.innerWidth < 760) setChat(false);
  }, [t, navigate, location.pathname, searchParams]);

  const ask = useCallback(async (question: string) => {
    const text = question.trim().slice(0, 500);
    if (!text || busy) return;
    const page = vexPage();
    const cacheKey = `${lang}|${page?.page ?? 'site'}|${text}`;
    const history = msgs.filter((m) => !m.err).map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: 'user', text }]);
    setQ('');
    setBusy(true);
    setFace('thinking');
    // "what did you do?" and plain commands are answered here, at once, without the AI
    if (asksWhatDone(text)) {
      setMsgs((m) => [...m, { role: 'assistant', text: did.length ? `${t('vxa.recentIntro')}\n${did.slice(-6).map((d) => `• ${d.text}`).join('\n')}` : t('vxa.nothingYet'), builtin: true }]);
      setBusy(false);
      actOut('happy');
      return;
    }
    const local = parseCommand(text, await getGaz(), lang === 'ar');
    if (local) {
      setMsgs((m) => [...m, { role: 'assistant', text: t('vxa.onIt'), builtin: true }]);
      setBusy(false);
      actOut('excited');
      runActions(local);
      return;
    }
    const cached = readCache()[cacheKey] ?? (savedAnswers[`${lang}|*|${text}`] as { answer: string; mood: Mood } | undefined);
    const context = { project: projectKnowledge(data, lang), page: (page?.data ?? null) as Record<string, unknown> | null, recent_actions: did.slice(-6).map((d) => d.text) };
    /** Answer on our own (no AI) when we can; returns false if the question is beyond the built-in answers. */
    const builtIn = (why: 'off' | 'down') => {
      const a = offlineAnswer(text, /[\u0600-\u06FF]/.test(text) ? 'ar' : /[A-Za-z]{2,}/.test(text) ? 'en' : lang, page?.page ?? 'site', context);
      if (!a) {
        setMsgs((m) => [...m, { role: 'assistant', text: t(why === 'off' ? 'vex.offHelp' : 'vex.failedHelp'), err: true }]);
        actOut('unsure');
        return;
      }
      setMsgs((m) => [...m, { role: 'assistant', text: a.answer, builtin: true }]);
      actOut(a.mood, a.mood === 'happy');
      if (a.point_to) pointAt(a.point_to);
      emitVex({ type: 'progress', ev: { type: 'answer' } });
    };
    const demo = (() => { try { return new URLSearchParams(location.hash.split('?')[1] ?? '').get('demo') === '1' || sessionStorage.getItem('vex-demo') === '1'; } catch { return false; } })();
    try {
      if (demo && cached) throw Object.assign(new Error('demo'), { useCache: true });
      const r = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          question: text, lang, page: page?.page ?? 'site', targets: page?.targets ?? [], history,
          context,
        }),
      });
      const out = (await r.json().catch(() => ({}))) as { answer?: string; mood?: string; point_to?: string | null; error?: string; provider?: string; actions?: unknown };
      if (r.ok && out.answer) {
        const mood = asMood(out.mood) ?? 'thinking';
        setMsgs((m) => [...m, { role: 'assistant', text: out.answer!, provider: out.provider === 'gemini' ? 'Gemini' : out.provider === 'claude' ? 'Claude' : undefined }]);
        writeCache(cacheKey, { answer: out.answer, mood });
        setEnabled(true);
        actOut(mood, mood === 'happy');
        if (out.point_to) pointAt(out.point_to);
        emitVex({ type: 'progress', ev: { type: 'answer' } });
        const acts = resolveActions(cleanActions(out.actions), await getGaz(), lang === 'ar');
        if (acts.length) runActions(acts);
      } else {
        if (out.error === 'not_configured') setEnabled(false);
        if (cached) throw Object.assign(new Error('fallback'), { useCache: true });
        if (out.error === 'too_long') { setMsgs((m) => [...m, { role: 'assistant', text: t('vex.tooLong'), err: true }]); actOut('unsure'); }
        else builtIn(out.error === 'not_configured' ? 'off' : 'down'); // AI off, busy or failing: answer on our own
      }
    } catch {
      if (cached) {
        setMsgs((m) => [...m, { role: 'assistant', text: cached.answer, cached: true }]);
        actOut(cached.mood);
      } else builtIn('down'); // offline or unreachable: the built-in answers still work
    } finally {
      setBusy(false);
    }
  }, [busy, lang, msgs, data, t, actOut, pointAt, did, getGaz, runActions]);

  // missions: every page reports what the visitor did; VEX celebrates finished missions
  const mRef = useRef(missions);
  mRef.current = missions;
  const progress = useCallback((ev: ProgressEvent) => {
    const { state, completed } = applyEvent(mRef.current, ev);
    if (JSON.stringify(state) === JSON.stringify(mRef.current)) return;
    mRef.current = state;
    setMissions(state);
    saveMissions(state);
    if (!completed.length) return;
    const name = t(`missions.${completed[0]}.title`);
    // celebrate a moment later, so the mood of an answer (say, worried about a wadi) shows first
    window.setTimeout(() => {
      actOut('excited', true);
      if (!present.current) { setToast(t('missions.done', { name })); window.setTimeout(() => setToast(null), 6000); }
    }, 2600);
    // a local browser notification, only if the visitor allowed it and the tab is in the background
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
        new Notification(t('missions.notifyTitle'), { body: t('missions.done', { name }), icon: `${import.meta.env.BASE_URL}brand/vex-mark.png`, tag: `vex-${completed[0]}` });
      }
    } catch { /* notifications unavailable */ }
  }, [t, actOut]);

  // pages talk to VEX
  useEffect(() => onVex((e) => {
    if (e.type === 'progress') { progress(e.ev); return; }
    if (e.type === 'mood') actOut(e.mood, e.sparkle);
    else if (e.type === 'point') pointAt(e.target);
    else if (e.type === 'page') setPageTick((n) => n + 1);
    else if (e.type === 'hide') { setChat(false); saveUi('hidden'); }
    else if (e.type === 'open') {
      if (ui !== 'open') saveUi('open');
      setChat(true);
      if (e.question) void ask(e.question);
    }
  }), [actOut, pointAt, ask, ui, progress]);

  // is the assistant switched on? (GET is free: it only reads whether the key exists)
  useEffect(() => {
    if (!chat || enabled !== null) return;
    fetch('/api/ask').then((r) => (r.ok ? r.json() : null)).then((x) => setEnabled(x ? !!x.enabled : false)).catch(() => setEnabled(false));
  }, [chat, enabled]);

  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [msgs, busy]);
  useEffect(() => {
    if (!chat) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setChat(false); };
    window.addEventListener('keydown', esc);
    window.setTimeout(() => input.current?.focus(), 50);
    return () => window.removeEventListener('keydown', esc);
  }, [chat]);

  // live NASA news (the space station, natural events), loaded after the page so it never slows it down
  const [live, setLive] = useState<Notice[]>([]);
  useEffect(() => {
    let alive = true;
    const id = window.setTimeout(() => { void import('../../lib/liveNotices').then((m) => m.liveNotices(lang)).then((x) => { if (alive) setLive(x); }).catch(() => undefined); }, 4000);
    return () => { alive = false; window.clearTimeout(id); };
  }, [lang]);
  const notices = useMemo(() => {
    const climate = (env?.sites ?? []).filter((x) => x.scored && data.earth_sites.some((e) => e.id === x.id)).map((x) => {
      const site = data.earth_sites.find((e) => e.id === x.id)!;
      return { id: x.id, name: lang === 'ar' ? site.name.ar : site.name.en, t2m: x.monthly.T2M };
    });
    let flights = 0;
    try { flights = loadLog().length; } catch { /* ignore */ }
    return [...live, ...buildNotices(new Date(), { climate, flights, missionsDone: doneCount(missions), missionsTotal: MISSIONS.length })];
  }, [env, data, lang, missions, live]);
  const newsKey = notices.map((n) => `${n.id}:${n.key}`).join('|') + `|${new Date().toDateString()}`;
  const unread = seenNews === newsKey ? 0 : notices.length;
  const openNews = () => {
    setTab('news');
    setSeenNews(newsKey);
    try { localStorage.setItem('vex-news-seen', newsKey); } catch { /* ignore */ }
  };
  const askNotify = async () => {
    try { setNotifyOk((await Notification.requestPermission()) === 'granted'); } catch { setNotifyOk(false); }
  };

  // ================= screen pet =================
  const petOn = roam && !reduced && ui === 'open' && !chat && !fly;
  const pageKey = pageKeyOf(location.pathname, searchParams.get('tab'));
  const recent = useRef<string[]>([]);
  // while VEX speaks, the bubble's words follow the voice (see the typed effect below)
  const syncRef = useRef(false);
  const say = useCallback((text: string | null, ms = 5200, talk = true) => {
    if (!text || tourRunning()) return; // the judges' tour has its own bubble and voice
    const show = () => {
      syncRef.current = false;
      setToast(text);
      window.clearTimeout(sayTimer.current);
      sayTimer.current = window.setTimeout(() => setToast(null), ms);
    };
    if (talk && voiceRef.current) {
      // the words appear when the voice starts, not before: "…" while it gets ready
      syncRef.current = false;
      setToast('…');
      window.clearTimeout(sayTimer.current);
      void speak(text, langRef.current, () => { syncRef.current = true; setToast(text); }, (share) => setTyped(upto(text, share).length)).then((ok) => {
        if (!ok) { show(); return; } // no voice: typed out by the clock
        setTyped(text.length);
        window.clearTimeout(sayTimer.current);
        sayTimer.current = window.setTimeout(() => setToast(null), 1800);
      });
      return;
    }
    show();
  }, []);
  // what VEX did for the visitor: a line in the chat (or a bubble when the chat is closed), kept in a short list
  const chatRef = useRef(chat);
  chatRef.current = chat;
  useEffect(() => onVex((e) => {
    if (e.type !== 'did') return;
    setDid((l) => [...l, { at: Date.now(), text: e.text }].slice(-10));
    setMsgs((m) => [...m, { role: 'assistant', text: `✅ ${e.text}`, did: true, builtin: true }]);
    if (!chatRef.current) say(`✅ ${e.text}`, 4200, false);
  }), [say]);
  const line = useCallback((key: string) => {
    const l = pickLine(tl(key), recent.current, Math.random());
    if (l) recent.current = [...recent.current.slice(-6), l];
    return l;
  }, [tl]);
  const setRoaming = (on: boolean) => {
    setRoam(on);
    try { localStorage.setItem('vex-roam', on ? 'on' : 'off'); } catch { /* ignore */ }
  };

  // any input keeps VEX awake; the pointer is what it follows
  useEffect(() => {
    const touch = () => { lastInput.current = Date.now(); };
    const move = (e: PointerEvent) => { lastInput.current = Date.now(); if (e.pointerType === 'mouse' || e.pointerType === 'pen') pointer.current = { x: e.clientX, y: e.clientY }; };
    window.addEventListener('pointermove', move, { passive: true });
    for (const ev of ['keydown', 'scroll', 'pointerdown', 'wheel']) window.addEventListener(ev, touch, { passive: true });
    return () => {
      window.removeEventListener('pointermove', move);
      for (const ev of ['keydown', 'scroll', 'pointerdown', 'wheel']) window.removeEventListener(ev, touch);
    };
  }, []);

  // the flight loop: one requestAnimationFrame, the position written straight to the element (no re-render per frame)
  useEffect(() => {
    const el = bodyRef.current;
    if (!petOn || !el) { if (el) el.style.transform = ''; return; }
    const size = () => (window.innerWidth < 640 ? 56 : 74);
    const lift = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--vex-lift')) || 0;
    const home = () => ({ x: window.innerWidth - size() - 40, y: window.innerHeight - size() - 14 - lift() });
    // start where the visitor last put VEX (as a share of the screen), else in the corner
    const saved = (() => { try { const v = JSON.parse(localStorage.getItem('vex-spot') || 'null'); return v && Number.isFinite(v.fx) && Number.isFinite(v.fy) ? v : null; } catch { return null; } })();
    const start = saved ? { x: saved.fx * window.innerWidth, y: saved.fy * window.innerHeight } : home();
    if (!pet.current) pet.current = initPet(start, 1 + Math.floor(Math.random() * 1e6));
    pet.current = { ...petHome(pet.current, start), x: start.x, y: start.y, mode: 'hover', target: null };
    let coarse = false;
    try { coarse = window.matchMedia('(pointer: coarse)').matches; } catch { /* ignore */ }
    let raf = 0, last = performance.now(), mode = pet.current.mode, wasBelow = false, wasLeft = false;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden || !pet.current) return;
      const st = petStep(pet.current, { dt, w: window.innerWidth, h: window.innerHeight, size: size(), pointer: pointer.current, pointerIdle: (Date.now() - lastInput.current) / 1000, home: home(), coarse });
      pet.current = st;
      const tilt = st.mode === 'dizzy' ? Math.sin(now / 90) * 18 : Math.max(-16, Math.min(16, st.vx / 28));
      const bob = st.mode === 'sleep' || st.mode === 'drag' ? 0 : Math.sin(now / 420) * 4;
      el.style.transform = `translate3d(${st.x.toFixed(1)}px, ${(st.y + bob).toFixed(1)}px, 0) rotate(${tilt.toFixed(1)}deg)`;
      if (st.mode !== mode) { mode = st.mode; setPetMode(st.mode); }
      const b = st.y < 140;
      if (b !== wasBelow) { wasBelow = b; setBelow(b); }
      const l = st.x < 260;
      if (l !== wasLeft) { wasLeft = l; setLeftSide(l); }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [petOn]);

  // what VEX says when its mood changes
  const prevMode = useRef<PetMode>('home');
  useEffect(() => {
    const was = prevMode.current;
    prevMode.current = petMode;
    if (!petOn) return;
    if (petMode === 'sleep') say(line('talk.sleep'), 4000);
    else if (was === 'sleep') say(line('talk.wake'), 3500);

    else if (petMode === 'dizzy') say(line('talk.dizzy'), 3000);
    else if (was === 'travelIn' && petMode !== 'travelOut') say(line(`talk.pages.${pageKey}`), 7000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petMode]);

  // a new page: VEX flies out of the screen and back in, then says something about the page
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) { firstPage.current = false; return; }
    // VEX stays where it is on the new page and just says a word about it
    if (!chat && !present.current) say(line(`talk.pages.${pageKey}`), 6000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey]);

  // small talk now and then: a live notice, a mission hint or a bit of fun
  const noticesRef = useRef(notices);
  noticesRef.current = notices;
  const missionsNow = useRef(missions);
  missionsNow.current = missions;
  useEffect(() => {
    if (ui !== 'open' || chat) return;
    let id = 0;
    const tick = () => {
      id = window.setTimeout(() => {
        const busyNow = document.hidden || (pet.current && ['sleep', 'drag', 'travelOut', 'travelIn', 'dizzy'].includes(pet.current.mode));
        if (!busyNow) {
          const r = Math.random();
          const open = MISSIONS.find((m) => !missionsNow.current.done[m.id]);
          if (r < 0.4 && noticesRef.current.length) {
            const n = noticesRef.current[Math.floor(Math.random() * noticesRef.current.length)];
            say(`${n.icon} ${t(n.key, n.vars)}`, 8000);
          } else if (r < 0.7 && open) say(t('talk.missionHint', { name: t(`missions.${open.id}.title`), how: t(`missions.${open.id}.how`) }), 7000);
          else say(line('talk.fun'), 5000);
        }
        tick();
      }, nextChatter(Math.random()) * 1000);
    };
    tick();
    return () => window.clearTimeout(id);
  }, [ui, chat, say, line, t]);

  // speech is typed out letter by letter, like a little terminal on VEX's screen
  const [typed, setTyped] = useState(0);
  useEffect(() => {
    if (!toast) return;
    if (reduced) { setTyped(toast.length); return; }
    setTyped(0);
    if (syncRef.current) return; // the voice moves the words
    // by the clock, not by frames: about 45 characters a second even on a slow phone, and never longer than 2.5 s
    const t0 = performance.now(), rate = Math.max(45, toast.length / 2.5);
    const id = window.setInterval(() => {
      const n = Math.min(toast.length, Math.ceil(((performance.now() - t0) / 1000) * rate));
      setTyped(n);
      if (n >= toast.length) window.clearInterval(id);
    }, 30);
    return () => window.clearInterval(id);
  }, [toast, reduced]);

  // VEX presents a report: one line after another, flying to the part of the page each line is about
  const present = useRef<{ lines: { text: string; target?: string }[]; i: number; timer: number; still?: boolean } | null>(null);
  // if the visitor scrolls or touches the page during a presentation, VEX keeps talking but stops moving the page
  useEffect(() => {
    const mine = () => { if (present.current) present.current.still = true; };
    for (const ev of ['wheel', 'touchmove', 'keydown']) window.addEventListener(ev, mine, { passive: true });
    return () => { for (const ev of ['wheel', 'touchmove', 'keydown']) window.removeEventListener(ev, mine); };
  }, []);
  const [presenting, setPresenting] = useState(false);
  const stopPresent = useCallback(() => {
    if (present.current) window.clearTimeout(present.current.timer);
    if (present.current) hush();
    present.current = null;
    setPresenting(false);
  }, []);
  const nextLine = useCallback(() => {
    const p = present.current;
    if (!p) return;
    if (p.i >= p.lines.length) { stopPresent(); window.dispatchEvent(new Event('vex-present-done')); return; }
    const l = p.lines[p.i++];
    const ms = lineMs(l.text);
    if (l.target && !p.still) pointAt(l.target, ms - 300);
    if (voiceRef.current) {
      // with the voice on, the next line waits until VEX has finished saying this one
      say('…', 600_000, false);
      void speak(l.text, langRef.current, () => { syncRef.current = true; setToast(l.text); }, (share) => setTyped(upto(l.text, share).length)).then(() => {
        setTyped(l.text.length);
        window.clearTimeout(sayTimer.current);
        sayTimer.current = window.setTimeout(() => setToast(null), 2500);
        if (present.current === p) p.timer = window.setTimeout(nextLine, 450);
      });
      return;
    }
    say(l.text, ms);
    p.timer = window.setTimeout(nextLine, ms + 250);
  }, [say, pointAt, stopPresent]);
  useEffect(() => onVex((e) => {
    if (e.type === 'say') { if (!present.current) say(e.text, e.ms ?? lineMs(e.text)); }
    else if (e.type === 'stopPresent') stopPresent();
    else if (e.type === 'present') {
      stopPresent();
      if (tourRunning()) return; // the tour speaks for itself
      if (ui !== 'open') saveUi('open');
      setChat(false);
      present.current = { lines: e.lines, i: 0, timer: 0 };
      if (voiceRef.current) void preloadVoice(e.lines.slice(1).map((l) => l.text), langRef.current);
      setPresenting(true);
      nextLine();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [say, stopPresent, nextLine, ui]);
  useEffect(() => { if (chat) stopPresent(); }, [chat, stopPresent]);

  // A new answer appears with VEX's voice, as Minty does in the Smart Plant Pot: "…" while the voice gets ready,
  // then the words follow the sound as it plays (never ahead of it). With the voice off, or when it is not
  // available, the words are typed out quickly, a few at a time. Short "✅ done" lines appear at once.
  const spoken = useRef(0);
  const revealTok = useRef(0);
  const [reveal, setReveal] = useState<{ i: number; n: number } | null>(null);
  useEffect(() => {
    if (msgs.length <= spoken.current) { spoken.current = msgs.length; return; }
    const from = spoken.current;
    spoken.current = msgs.length;
    let i = -1;
    for (let k = msgs.length - 1; k >= from; k--) if (msgs[k].role === 'assistant' && !msgs[k].err && !msgs[k].did) { i = k; break; }
    if (i < 0 || reduced) return;
    const full = msgs[i].text;
    const tok = ++revealTok.current;
    const typeOut = (start: number) => {
      const words = full.split(/(\s+)/);
      let w = 0;
      while (w < words.length && words.slice(0, w).join('').length < start) w++;
      const step = () => {
        if (tok !== revealTok.current) return;
        w += 2;
        if (w >= words.length) { setReveal(null); return; }
        setReveal({ i, n: words.slice(0, w).join('').length });
        window.setTimeout(step, 45);
      };
      step();
    };
    if (!voiceRef.current) { setReveal({ i, n: 1 }); typeOut(0); return; }
    setReveal({ i, n: 0 });
    let shown = 0;
    void speak(full, langRef.current, undefined, (share) => {
      if (tok !== revealTok.current) return;
      shown = upto(full, share).length;
      setReveal({ i, n: Math.max(1, shown) });
    }).then((ok) => {
      if (tok !== revealTok.current) return;
      if (ok) setReveal(null);
      else typeOut(shown); // no voice: the rest is typed
    });
  }, [msgs, reduced]);
  const hear = () => {
    if (hearing) { stopHear.current?.(); return; }
    hush();
    const stop = listen(lang, (text) => { setQ(text); void ask(text); }, () => { setHearing(false); stopHear.current = null; });
    if (stop) { stopHear.current = stop; setHearing(true); }
  };

  // greet the crew member by call sign: once per visit, and when they join
  const greeted = useRef(false);
  useEffect(() => {
    if (!crew || ui !== 'open') return;
    let first = false;
    try { first = sessionStorage.getItem('vex-greeted') !== '1'; sessionStorage.setItem('vex-greeted', '1'); } catch { first = !greeted.current; }
    if (!first && greeted.current) return;
    greeted.current = true;
    if (!first) return;
    const id = window.setTimeout(() => {
      say(t('crew.hello', { rank: t(`crew.rank.${rankOf(doneCount(missionsNow.current))}`), name: crew.callSign }), 5000);
      actOut('happy', true);
    }, 1500);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew?.callSign]);

  // double-click (or double-tap) an empty spot: VEX flies there and stays. Text, buttons, maps and the drone are left alone.
  const saveSpot = (x: number, y: number) => {
    try { localStorage.setItem('vex-spot', JSON.stringify({ fx: x / window.innerWidth, fy: y / window.innerHeight })); } catch { /* ignore */ }
  };
  useEffect(() => {
    if (!petOn) return;
    const emptyAt = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y);
      if (!el || el.closest('a,button,input,textarea,select,label,summary,details,[role=button],[role=tab],[role=dialog],[contenteditable=true],.leaflet-container,canvas,.drone-view,.vex-root,.crew-backdrop,img,svg,video,table,.chip')) return false;
      // a double-click on text selects a word: that is not an empty spot
      const d = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
      const cr = d.caretRangeFromPoint?.(x, y);
      const node = cr ? cr.startContainer : d.caretPositionFromPoint?.(x, y)?.offsetNode;
      const off = cr ? cr.startOffset : d.caretPositionFromPoint?.(x, y)?.offset ?? 0;
      if (node && node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim()) {
        const rr = document.createRange();
        rr.setStart(node, Math.max(0, off - 1));
        rr.setEnd(node, Math.min((node.textContent ?? '').length, off + 1));
        for (const b of rr.getClientRects()) if (x >= b.left - 3 && x <= b.right + 3 && y >= b.top - 3 && y <= b.bottom + 3) return false;
      }
      return true;
    };
    const dbl = (e: MouseEvent) => {
      if (!pet.current || !emptyAt(e.clientX, e.clientY)) return;
      const size = window.innerWidth < 640 ? 56 : 74;
      const x = e.clientX - size / 2, y = e.clientY - size / 2;
      pet.current = petGoTo(pet.current, x, y, { w: window.innerWidth, h: window.innerHeight, size });
      saveSpot(Math.min(window.innerWidth - size - 8, Math.max(8, x)), Math.min(window.innerHeight - size - 8, Math.max(64, y)));
      window.getSelection()?.removeAllRanges();
      if (Math.random() < 0.35) say(line('talk.coming'), 1800);
    };
    window.addEventListener('dblclick', dbl);
    return () => window.removeEventListener('dblclick', dbl);
  }, [petOn, say, line]);
  // a one-time tip so visitors know the trick
  useEffect(() => {
    if (!petOn) return;
    let seen = false;
    try { seen = localStorage.getItem('vex-tip-dbl') === '1'; localStorage.setItem('vex-tip-dbl', '1'); } catch { /* ignore */ }
    if (seen) return;
    const id = window.setTimeout(() => say(t('talk.tipDbl'), 7000), 4000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petOn]);

  // carry VEX with the mouse or a finger; shake it and it gets dizzy
  const suppressClick = useRef(false);
  const onDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!petOn) return;
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, lastX: e.clientX, dir: 0, flips: 0, t0: Date.now() };
  };
  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !pet.current) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 8) {
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      pet.current = petPickUp(pet.current);
      setPetMode('drag');
      say(line('talk.pickup'), 2000);
    }
    if (!d.moved) return;
    const size = window.innerWidth < 640 ? 56 : 74;
    const dx = e.clientX - d.lastX;
    if (Math.abs(dx) > 10) {
      const dir = Math.sign(dx);
      if (d.dir && dir !== d.dir) d.flips++;
      d.dir = dir; d.lastX = e.clientX;
    }
    pet.current = { ...pet.current, x: e.clientX - size / 2, y: e.clientY - size / 2 };
    if (bodyRef.current) bodyRef.current.style.transform = `translate3d(${pet.current.x}px, ${pet.current.y}px, 0) rotate(${d.dir * 8}deg)`;
  };
  const onUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved || !pet.current) return;
    suppressClick.current = true;
    pet.current = petDrop(pet.current, pet.current.x, pet.current.y);
    saveSpot(pet.current.x, pet.current.y);
    if (d.flips >= 4) {
      let st = pet.current;
      for (let k = 0; k < 5; k++) st = petPoke(st).state;
      pet.current = st;
      setPetMode('dizzy');
    } else {
      setPetMode('hover');
      say(line('talk.drop'), 2600);
    }
    void e;
  };

  if (ui === 'hidden') return null;
  const page = vexPage();
  const chips = [...(page?.chips ?? []).slice(0, 2), 'vxa.chip', ...GENERAL_CHIPS].filter((k, i, a) => a.indexOf(k) === i).slice(0, 4);
  const shownFace: Face = busy ? 'thinking' : petOn && petMode === 'sleep' ? 'sleep' : petOn && petMode === 'dizzy' ? 'dizzy' : face !== 'idle' ? face : q && chat ? 'listening' : 'idle';

  if (ui === 'min') {
    return (
      <button type="button" className="vex-min no-print" onClick={() => saveUi('open')} aria-label={t('vex.show')}>
        <DroneSvg face="idle" blink={blink} eye={[0, 0]} acc={crew?.accessory ?? 'none'} />
      </button>
    );
  }

  return (
    <div ref={root} className={`vex-root no-print ${chat ? 'chatting' : ''}`} dir={dir}>
      {chat && (
        <section className="vex-chat" role="dialog" aria-modal="false" aria-labelledby="vex-title">
          <header>
            <h2 id="vex-title">{t('vex.title')}</h2>
            {!reduced && (
              <button type="button" className={`vex-roam ${roam ? 'on' : ''}`} onClick={() => setRoaming(!roam)} aria-pressed={roam} title={t(roam ? 'vex.roamOff' : 'vex.roamOn')}>
                {roam ? t('vex.roamIsOn') : t('vex.roamIsOff')}
              </button>
            )}
            {voice && voiceRest && <small className="vex-rest" title={t('vx.rest')}>😴</small>}
            {canSpeak() && <button type="button" className={`vex-voice ${voice ? 'on' : ''}`} onClick={() => setVoice(!voice)} aria-pressed={voice} title={t(voice ? 'vx.off' : 'vx.on')} aria-label={t(voice ? 'vx.off' : 'vx.on')}>{voice ? '🔊' : '🔇'}</button>}
            <button type="button" className="vex-x" onClick={() => setChat(false)} aria-label={t('vex.close')}>×</button>
          </header>
          {voice && canSpeak() && <p className="vex-ai-voice">{t('vx.aiVoice')}</p>}
          <div className="vex-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'ask'} className={tab === 'ask' ? 'active' : ''} onClick={() => setTab('ask')}>{t('vex.tabAsk')}</button>
            <button type="button" role="tab" aria-selected={tab === 'missions'} className={tab === 'missions' ? 'active' : ''} onClick={() => setTab('missions')}>{t('vex.tabMissions')} <small>{doneCount(missions)}/{MISSIONS.length}</small></button>
            <button type="button" role="tab" aria-selected={tab === 'news'} className={tab === 'news' ? 'active' : ''} onClick={openNews}>{t('vex.tabNews')}{unread > 0 && <i className="vex-dot-badge" aria-label={t('vex.unread', { n: unread })} />}</button>
          </div>
          {tab === 'missions' && (
            <div className="vex-panel">
              <p className="vex-sub">{t('missions.lead')}</p>
              <ul className="vex-missions">
                {MISSIONS.map((m) => {
                  const done = !!missions.done[m.id];
                  return (
                    <li key={m.id} className={done ? 'done' : ''}>
                      <span className="mi" aria-hidden="true">{done ? '✅' : m.icon}</span>
                      <span className="mt"><b>{t(`missions.${m.id}.title`)}</b><small>{t(`missions.${m.id}.how`)}</small></span>
                      {!done && m.goal > 1 && <small className="mp">{missions.progress[m.id] ?? 0}/{m.goal}</small>}
                      {!done && <Link className="btn tiny" to={m.to} onClick={() => setChat(false)}>{t('missions.go')}</Link>}
                    </li>
                  );
                })}
              </ul>
              <p className="vex-note">{t('missions.note')}</p>
            </div>
          )}
          {tab === 'news' && (
            <div className="vex-panel">
              <ul className="vex-news">
                {notices.map((n) => (
                  <li key={n.id}>
                    <span className="mi" aria-hidden="true">{n.icon}</span>
                    <span className="mt">{t(n.key, n.vars)}<small>{t('notice.source')}: {t(n.source)}</small></span>
                    {n.to && <Link className="btn tiny" to={n.to} onClick={() => setChat(false)}>{t('missions.go')}</Link>}
                  </li>
                ))}
              </ul>
              {typeof Notification !== 'undefined' && !notifyOk && <button type="button" className="btn ghost small" onClick={() => void askNotify()}>{t('notice.allow')}</button>}
              {notifyOk && <p className="vex-note">{t('notice.allowed')}</p>}
              <p className="vex-note">{t('notice.note')}</p>
            </div>
          )}
          {tab === 'ask' && <>
          <p className="vex-sub">{t('vex.lead')}</p>
          <p className="vex-note vex-hint">{t('vxa.hint')}</p>
          {enabled === false && <p className="vex-off" role="status">{t('vex.off')}</p>}
          {voice && voiceRest && <p className="vex-off" role="status">😴 {t('vx.rest')}</p>}
          <div className="vex-log" ref={log} aria-live="polite">
            {!msgs.length && <p className="vex-hello">{t('vex.hello')}</p>}
            {msgs.map((m, i) => (
              <div key={i} className={`vex-msg ${m.role}${m.err ? ' err' : ''}${m.did ? ' did' : ''}${reveal?.i === i ? ' talking' : ''}`} dir="auto">
                <p>{reveal?.i === i ? (reveal.n === 0 ? <span className="vex-typing" aria-label="…"><i /><i /><i /></span> : m.text.slice(0, reveal.n)) : m.text}</p>
                {m.role === 'assistant' && !m.err && !m.did && i > 0 && (
                  <span className="vex-rate">
                    <button type="button" className={m.vote === 'up' ? 'on' : ''} aria-pressed={m.vote === 'up'} onClick={() => vote(i, 'up')} aria-label={t('fb.up')} title={t('fb.up')}>👍</button>
                    <button type="button" className={m.vote === 'down' ? 'on' : ''} aria-pressed={m.vote === 'down'} onClick={() => vote(i, 'down')} aria-label={t('fb.down')} title={t('fb.down')}>👎</button>
                    {m.askWhy && (['wrong', 'unclear', 'offtopic', 'language'] as const).map((r) => <button key={r} type="button" className="chip" onClick={() => vote(i, 'down', r)}>{t(`fb.${r}`)}</button>)}
                    {m.vote && !m.askWhy && <small>{t('fb.thanks')}</small>}
                  </span>
                )}
                {m.role === 'assistant' && !m.err && !m.did && <span className="vex-ai-tag">{m.builtin ? t('vex.builtinTag') : m.cached ? t('vex.aiCached') : m.provider ? t('vex.aiTagP', { p: m.provider }) : t('vex.aiTagAny')}</span>}
              </div>
            ))}
            {busy && <div className="vex-msg assistant thinking"><span className="vex-typing"><i /><i /><i /></span></div>}
          </div>
          {did.length > 0 && (
            <details className="vex-did">
              <summary>📋 {t('vxa.recent', { n: did.length })}</summary>
              <ul>{did.slice().reverse().map((d) => <li key={d.at + d.text}>{d.text} <small>{new Date(d.at).toLocaleTimeString(lang === 'ar' ? 'ar-OM' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}</small></li>)}</ul>
            </details>
          )}
          <div className="vex-chips">
            {chips.map((k) => <button key={k} type="button" className="chip" disabled={busy} onClick={() => void ask(t(k))}>{t(k)}</button>)}
          </div>
          <form className="vex-form" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} dir="auto" placeholder={t('vex.placeholder')} aria-label={t('vex.placeholder')} />
            {canListen() && <button type="button" className={`btn small ${hearing ? 'primary vex-hearing' : 'ghost'}`} onClick={hear} disabled={busy} aria-pressed={hearing} aria-label={t(hearing ? 'vx.stopMic' : 'vx.mic')} title={t(hearing ? 'vx.stopMic' : 'vx.mic')}>🎤</button>}
            <button type="submit" className="btn small primary" disabled={busy || !q.trim()}>{t('vex.send')}</button>
          </form>
          <p className="vex-note">{t('vex.note')}</p>
          </>}
        </section>
      )}
      <div className={`vex-dock ${petOn ? 'roaming' : ''}`}>
        <div
          className={`vex-body pet-${petOn ? petMode : fly ? 'point' : 'dock'} ${(petOn && below) || (fly && fly.y < 140) ? 'below' : ''} ${(petOn && leftSide) || (fly && fly.x < 260) ? 'left' : ''} ${presenting ? 'presenting' : ''}`}
          ref={bodyRef}
          style={fly ? { position: 'fixed', left: fly.x, top: fly.y, zIndex: 1200, transition: reduced ? 'none' : 'left 0.6s ease, top 0.6s ease' } : undefined}
        >
        <button
          type="button"
          className={`vex-bot face-${shownFace} ${act} ${busy ? 'busy' : ''} ${fly ? 'flying' : ''}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => { drag.current = null; }}
          onClick={() => {
            if (suppressClick.current) { suppressClick.current = false; return; }
            play('jump', 700);
            setChat((c) => !c);
          }}
          aria-expanded={chat}
          aria-label={chat ? t('vex.close') : t('vex.open')}
        >
          <DroneSvg face={shownFace} blink={blink} eye={eye} acc={crew?.accessory ?? 'none'} />
          {sparkle > 0 && !reduced && (
            <span className="vex-sparkles" key={sparkle} aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ ['--i' as string]: i }} />)}
            </span>
          )}
          {fly && <span className="vex-pointer" aria-hidden="true" />}
          {petOn && petMode === 'sleep' && <span className="vex-zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span>}
        </button>
        {!chat && unread > 0 && <span className="vex-badge" aria-hidden="true">{unread}</span>}
        {!chat && <span className={`vex-bubble ${toast ? 'show' : ''}`} aria-hidden={!toast} role={toast ? 'status' : undefined}>{toast ? toast.slice(0, typed) : t('vex.bubble')}{toast && typed < toast.length && <i className="vex-caret" aria-hidden="true" />}{presenting && toast && <button type="button" className="vex-skip" onClick={(e) => { e.stopPropagation(); stopPresent(); setToast(null); }}>{t('vex.skip')}</button>}</span>}
        </div>
        <button type="button" className="vex-hide" onClick={() => { setChat(false); saveUi('min'); }} aria-label={t('vex.minimise')} title={t('vex.minimise')}>–</button>
      </div>
    </div>
  );
}

/** Footer link that brings VEX back after "hide". */
export function showVex() {
  try {
    localStorage.setItem(UI_KEY, 'open');
  } catch {
    /* ignore */
  }
  emitVex({ type: 'open' });
}
