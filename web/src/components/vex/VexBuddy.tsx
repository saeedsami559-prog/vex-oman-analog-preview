import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useDataset } from '../../lib/data';
import { asMood, emitVex, onVex, projectKnowledge, vexPage, type Mood } from '../../lib/vexBus';
import { applyEvent, doneCount, loadMissions, MISSIONS, saveMissions, type MissionState, type ProgressEvent } from '../../lib/missions';
import { buildNotices } from '../../lib/notices';
import { useEnvironment } from '../../lib/environment';
import { loadLog } from '../../lib/missionLog';
import { Link } from 'react-router-dom';

/**
 * VEX, the drone guide: a small SVG drone with a screen face that lives in a corner of every page.
 * Idle it hovers, blinks and follows the pointer; tapped, it jumps and opens "Ask VEX". While you type it
 * tilts its head; while the AI thinks its rotors speed up and dots run on its screen; then it acts out the
 * answer's mood and can fly to the element it talks about. prefers-reduced-motion keeps it still.
 */

type Ui = 'open' | 'min' | 'hidden';
type Face = Mood | 'idle' | 'listening';
interface Msg { role: 'user' | 'assistant'; text: string; err?: boolean; cached?: boolean }

const UI_KEY = 'vex-ui';
const CACHE_KEY = 'vex-answers';
const GENERAL_CHIPS = ['vex.chips.mars', 'vex.chips.land', 'vex.chips.data'];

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
    face === 'happy' || face === 'excited' ? (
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
    face === 'thinking' ? (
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

function DroneSvg({ face, blink, eye }: { face: Face; blink: boolean; eye: [number, number] }) {
  return (
    <svg className="vex-svg" viewBox="0 0 72 72" aria-hidden="true">
      {/* arms and rotors */}
      <g className="vex-arms" stroke="var(--vex-body-2)" strokeWidth="3" strokeLinecap="round">
        <path d="M14 22 L22 26 M58 22 L50 26" />
      </g>
      <g className="vex-rotor l"><ellipse cx="12" cy="18" rx="10" ry="2.4" /></g>
      <g className="vex-rotor r"><ellipse cx="60" cy="18" rx="10" ry="2.4" /></g>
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
    </svg>
  );
}

export default function VexBuddy() {
  const { t, lang, dir } = useI18n();
  const data = useDataset();
  const [ui, setUi] = useState<Ui>(readUi);
  const [chat, setChat] = useState(false);
  const [face, setFace] = useState<Face>('idle');
  const [act, setAct] = useState<string>(''); // one-shot animation class: jump, spin, shake, loop
  const [sparkle, setSparkle] = useState(0);
  const [blink, setBlink] = useState(false);
  const [eye, setEye] = useState<[number, number]>([0, 0]);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [fly, setFly] = useState<{ x: number; y: number } | null>(null);
  const [, setPageTick] = useState(0);
  const [tab, setTab] = useState<'ask' | 'missions' | 'news'>('ask');
  const [missions, setMissions] = useState<MissionState>(loadMissions);
  const [toast, setToast] = useState<string | null>(null);
  const [seenNews, setSeenNews] = useState<string>(() => { try { return localStorage.getItem('vex-news-seen') ?? ''; } catch { return ''; } });
  const [notifyOk, setNotifyOk] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const env = useEnvironment();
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
  const pointAt = useCallback((target: string) => {
    const el = document.querySelector<HTMLElement>(`[data-vex="${target}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 80, Math.max(8, dir === 'rtl' ? r.left + 8 : r.right - 80));
      const y = Math.min(window.innerHeight - 90, Math.max(70, r.top - 20));
      setFly({ x, y });
      el.classList.add('vex-highlight');
      window.setTimeout(() => { setFly(null); el.classList.remove('vex-highlight'); }, 4200);
    }, reduced ? 0 : 450);
  }, [dir, reduced]);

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
    const cached = readCache()[cacheKey];
    const demo = (() => { try { return new URLSearchParams(location.hash.split('?')[1] ?? '').get('demo') === '1' || sessionStorage.getItem('vex-demo') === '1'; } catch { return false; } })();
    try {
      if (demo && cached) throw Object.assign(new Error('demo'), { useCache: true });
      const r = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          question: text, lang, page: page?.page ?? 'site', targets: page?.targets ?? [], history,
          context: { project: projectKnowledge(data, lang), page: page?.data ?? null },
        }),
      });
      const out = (await r.json().catch(() => ({}))) as { answer?: string; mood?: string; point_to?: string | null; error?: string };
      if (r.ok && out.answer) {
        const mood = asMood(out.mood) ?? 'thinking';
        setMsgs((m) => [...m, { role: 'assistant', text: out.answer! }]);
        writeCache(cacheKey, { answer: out.answer, mood });
        setEnabled(true);
        actOut(mood, mood === 'happy');
        if (out.point_to) pointAt(out.point_to);
        emitVex({ type: 'progress', ev: { type: 'answer' } });
      } else {
        if (out.error === 'not_configured') setEnabled(false);
        if (cached) throw Object.assign(new Error('fallback'), { useCache: true });
        const key = out.error === 'not_configured' ? 'vex.off' : out.error === 'rate_limited' ? 'vex.slow' : out.error === 'too_long' ? 'vex.tooLong' : 'vex.failed';
        setMsgs((m) => [...m, { role: 'assistant', text: t(key), err: true }]);
        actOut('unsure');
      }
    } catch {
      if (cached) {
        setMsgs((m) => [...m, { role: 'assistant', text: cached.answer, cached: true }]);
        actOut(cached.mood);
      } else {
        setMsgs((m) => [...m, { role: 'assistant', text: t('vex.failed'), err: true }]);
        actOut('unsure');
      }
    } finally {
      setBusy(false);
    }
  }, [busy, lang, msgs, data, t, actOut, pointAt]);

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
    actOut('excited', true);
    setToast(t('missions.done', { name }));
    window.setTimeout(() => setToast(null), 6000);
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

  const notices = useMemo(() => {
    const climate = (env?.sites ?? []).filter((x) => x.scored && data.earth_sites.some((e) => e.id === x.id)).map((x) => {
      const site = data.earth_sites.find((e) => e.id === x.id)!;
      return { id: x.id, name: lang === 'ar' ? site.name.ar : site.name.en, t2m: x.monthly.T2M };
    });
    let flights = 0;
    try { flights = loadLog().length; } catch { /* ignore */ }
    return buildNotices(new Date(), { climate, flights, missionsDone: doneCount(missions), missionsTotal: MISSIONS.length });
  }, [env, data, lang, missions]);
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

  if (ui === 'hidden') return null;
  const page = vexPage();
  const chips = [...(page?.chips ?? []), ...GENERAL_CHIPS].filter((k, i, a) => a.indexOf(k) === i).slice(0, 4);
  const shownFace: Face = busy ? 'thinking' : face !== 'idle' ? face : q && chat ? 'listening' : 'idle';

  if (ui === 'min') {
    return (
      <button type="button" className="vex-min no-print" onClick={() => saveUi('open')} aria-label={t('vex.show')}>
        <DroneSvg face="idle" blink={blink} eye={[0, 0]} />
      </button>
    );
  }

  return (
    <div ref={root} className={`vex-root no-print ${chat ? 'chatting' : ''}`} dir={dir}>
      {chat && (
        <section className="vex-chat" role="dialog" aria-modal="false" aria-labelledby="vex-title">
          <header>
            <h2 id="vex-title">{t('vex.title')}</h2>
            <button type="button" className="vex-x" onClick={() => setChat(false)} aria-label={t('vex.close')}>×</button>
          </header>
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
          {enabled === false && <p className="vex-off" role="status">{t('vex.off')}</p>}
          <div className="vex-log" ref={log} aria-live="polite">
            {!msgs.length && <p className="vex-hello">{t('vex.hello')}</p>}
            {msgs.map((m, i) => (
              <div key={i} className={`vex-msg ${m.role}${m.err ? ' err' : ''}`} dir="auto">
                <p>{m.text}</p>
                {m.role === 'assistant' && !m.err && <span className="vex-ai-tag">{m.cached ? t('vex.aiCached') : t('vex.aiTag')}</span>}
              </div>
            ))}
            {busy && <div className="vex-msg assistant thinking"><span className="vex-typing"><i /><i /><i /></span></div>}
          </div>
          <div className="vex-chips">
            {chips.map((k) => <button key={k} type="button" className="chip" disabled={busy} onClick={() => void ask(t(k))}>{t(k)}</button>)}
          </div>
          <form className="vex-form" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} dir="auto" placeholder={t('vex.placeholder')} aria-label={t('vex.placeholder')} />
            <button type="submit" className="btn small primary" disabled={busy || !q.trim()}>{t('vex.send')}</button>
          </form>
          <p className="vex-note">{t('vex.note')}</p>
          </>}
        </section>
      )}
      <div className="vex-dock">
        <button
          type="button"
          className={`vex-bot face-${shownFace} ${act} ${busy ? 'busy' : ''} ${fly ? 'flying' : ''}`}
          style={fly ? { position: 'fixed', left: fly.x, top: fly.y } : undefined}
          onClick={() => { play('jump', 700); setChat((c) => !c); }}
          aria-expanded={chat}
          aria-label={chat ? t('vex.close') : t('vex.open')}
        >
          <DroneSvg face={shownFace} blink={blink} eye={eye} />
          {sparkle > 0 && !reduced && (
            <span className="vex-sparkles" key={sparkle} aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ ['--i' as string]: i }} />)}
            </span>
          )}
          {fly && <span className="vex-pointer" aria-hidden="true" />}
        </button>
        {!chat && unread > 0 && <span className="vex-badge" aria-hidden="true">{unread}</span>}
        {!chat && <span className={`vex-bubble ${toast ? 'show' : ''}`} aria-hidden={!toast} role={toast ? 'status' : undefined}>{toast ?? t('vex.bubble')}</span>}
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
