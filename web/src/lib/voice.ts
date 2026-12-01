/**
 * VEX's voice, with the browser's own speech engines (Web Speech API): no service, no key, nothing recorded by
 * the site. Speaking works in every modern browser; listening where the browser offers speech recognition
 * (Chrome, Edge, Safari). When the assistant is on, the voice is Gemini's text to speech (a cheerful child of about
 * 12, correct Arabic and English) through /api/tts. Off by default; the choice is kept in this browser.
 * cleanForSpeech is tested.
 */
const KEY = 'vex-voice';

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };
const RecCtor = (): (new () => Rec) | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const canListen = () => !!RecCtor();

export function voiceOn(): boolean {
  try { return localStorage.getItem(KEY) === 'on'; } catch { return false; }
}
export function setVoice(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  if (!on) hush();
  window.dispatchEvent(new Event('vex-voice'));
}

/** What to read aloud: no emoji, no links, no symbols a voice would spell out. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
    .replace(/[*_#`|<>]/g, ' ')
    .replace(/km²/g, 'km2')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- the natural voice: Gemini text to speech through /api/tts (a child of about 12), cached per sentence ----
let serverOk: boolean | null = null; // null = not tried yet; false = off, busy or failing: use the browser's voice
let audio: HTMLAudioElement | null = null;
const clips = new Map<string, string>();
let ticket = 0;
let endNow: (() => void) | null = null; // ends the sentence being played when VEX is hushed

async function serverClip(text: string, lang: string): Promise<string | null> {
  const k = `${lang}|${text}`;
  const hit = clips.get(k);
  if (hit) return hit;
  if (serverOk === false) return null;
  try {
    // v=2: takes made before the end-of-take cleaning are not reused from any cache
    const r = await fetch(`/api/tts?v=3&lang=${lang === 'ar' ? 'ar' : 'en'}&text=${encodeURIComponent(text)}`, { signal: AbortSignal.timeout(30000) });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('audio')) {
      // quota or a hiccup: try again in a few minutes; "off" (no key) stops for this visit
      serverOk = false;
      if (r.status !== 503) window.setTimeout(() => { serverOk = null; }, 180_000);
      return null;
    }
    serverOk = true;
    const url = URL.createObjectURL(await r.blob());
    clips.set(k, url);
    return url;
  } catch { serverOk = false; window.setTimeout(() => { serverOk = null; }, 180_000); return null; }
}

/** The browser's own voice, tuned younger: the best voice for the language, a higher pitch. */
function browserSpeak(clean: string, lang: string): Promise<void> {
  if (!canSpeak()) return Promise.resolve();
  const synth = window.speechSynthesis;
  const u = new SpeechSynthesisUtterance(clean);
  const want = lang === 'ar' ? 'ar' : 'en';
  u.lang = lang === 'ar' ? 'ar-SA' : 'en-US';
  const voices = synth.getVoices().filter((x) => x.lang.toLowerCase().startsWith(want));
  // prefer the natural (neural) voices the device offers, female voices sound closer to a child once pitched up
  const score = (v: SpeechSynthesisVoice) => (/natural|neural|premium|enhanced|google/i.test(v.name) ? 4 : 0) + (/female|zira|aria|jenny|samantha|zeina|hoda|salma|laila|mariam/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  const v = voices.sort((a, b) => score(b) - score(a))[0];
  if (v) u.voice = v;
  u.pitch = 1.7; // a child's voice
  u.rate = lang === 'ar' ? 1.0 : 1.08;
  return new Promise((resolve) => {
    const done = () => { window.clearTimeout(cap); resolve(); };
    const cap = window.setTimeout(done, 4000 + clean.length * 120); // never wait for ever on a stuck engine
    u.onend = done;
    u.onerror = done;
    synth.speak(u);
  });
}

/**
 * One natural take per line sounds smooth, so a line is spoken whole. Only long answers are cut, and only at the
 * end of a sentence, into a few large pieces (never at commas): each piece is a full sentence or more, so the
 * voice keeps its flow. Tested in voice.test.ts.
 */
export function splitSpeech(text: string, max = 300): string[] {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^.!?؟…\n]+[.!?؟…]*\s*/g)?.map((x) => x.trim()).filter(Boolean) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s0 of sentences) {
    if (cur && (cur + ' ' + s0).length > max) { out.push(cur); cur = s0; } else cur = cur ? `${cur} ${s0}` : s0;
  }
  if (cur) out.push(cur);
  return out;
}

/** Ready-made clips (public/voice, made with the same voice) for lines that never change, such as the judges' tour. */
let ready: Record<string, string> | null = null;
const readyLoad = typeof window !== 'undefined'
  ? fetch(`${import.meta.env.BASE_URL}voice/index.json`).then((r) => (r.ok ? r.json() : {})).then((j) => { ready = j; }).catch(() => { ready = {}; })
  : Promise.resolve();
async function readyClip(clean: string, lang: string): Promise<string | null> {
  await readyLoad;
  const f = ready?.[`${lang}|${clean}`];
  return f ? `${import.meta.env.BASE_URL}voice/${f}` : null;
}

function play(url: string, my: number, onFrac?: (f: number) => void): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (my !== ticket) { resolve(false); return; }
    audio = new Audio(url);
    const a = audio;
    // the voice is made young on the server (style note or pitch and formants), so it plays as it is.
    // While it plays, how much has been said is reported, so the words can follow the voice (as Minty does).
    let raf = 0;
    const tick = () => { if (a.duration > 0 && Number.isFinite(a.duration)) onFrac?.(Math.min(1, a.currentTime / a.duration)); raf = requestAnimationFrame(tick); };
    const end = (ok: boolean) => { cancelAnimationFrame(raf); if (ok) onFrac?.(1); resolve(ok); };
    endNow = () => end(true);
    a.onplaying = () => { cancelAnimationFrame(raf); tick(); };
    a.onended = () => end(true);
    a.onerror = () => end(false);
    a.play().catch(() => end(false));
  });
}

/** How much of `text` to show when a share (0..1) of it has been said: whole words only. */
export function upto(text: string, share: number): string {
  if (share >= 1) return text;
  const n = Math.round(text.length * Math.max(0, share));
  const sp = text.indexOf(' ', n);
  return text.slice(0, sp < 0 ? text.length : sp);
}

/**
 * Speak `text`; resolves true when the child voice said it (or was hushed), false when no voice was available
 * (the caller then types the words out). `onStart` fires when the sound begins; `onShare` reports how much of
 * the text has been said (0..1), so the words appear with the voice, never ahead of it.
 */
export async function speak(text: string, lang: string, onStart?: () => void, onShare?: (share: number) => void): Promise<boolean> {
  hush();
  const clean = cleanForSpeech(text);
  if (!clean) { onStart?.(); return false; }
  const my = ++ticket;
  let started = false;
  const start = () => { if (!started) { started = true; onStart?.(); } };
  const report = (s: number) => { if (my === ticket) onShare?.(Math.min(1, s)); };
  const whole = await readyClip(clean, lang);
  if (whole) { start(); const ok = await play(whole, my, report); if (ok || my !== ticket) return true; }
  if (serverOk !== false && !whole) {
    const pieces = splitSpeech(clean);
    const total = pieces.reduce((n, p) => n + p.length, 0);
    const clips = pieces.map((p) => serverClip(p, lang)); // all requested at once
    // wait at most FIRST_WAIT for the voice: after that the words are typed out instead
    const first = await Promise.race([clips[0], new Promise<null>((r) => window.setTimeout(() => r(null), FIRST_WAIT))]);
    if (my !== ticket) return true;
    if (first) {
      start();
      let base = 0;
      let ok = await play(first, my, (f) => report((f * pieces[0].length) / total));
      if (ok) base += pieces[0].length;
      for (let i = 1; ok && i < clips.length && my === ticket; i++) {
        const u = await clips[i];
        if (!u || my !== ticket) { ok = false; break; }
        const b = base;
        ok = await play(u, my, (f) => report((b + f * pieces[i].length) / total));
        if (ok) base += pieces[i].length;
      }
      if (ok || my !== ticket) return true;
    }
  }
  // the natural voice is not available (no key, the free quota is used up, or no network)
  if (my !== ticket) return true;
  start();
  if (FALLBACK_TO_BROWSER) { await browserSpeak(clean, lang); return true; }
  window.dispatchEvent(new Event('vex-voice-rest')); // tell VEX to show why there is no sound
  return false;
}
/** The longest VEX waits for the voice of an answer before typing the words out without it (ms). */
const FIRST_WAIT = 9000;
/** The browser's own voice as a fallback: off. It sounds like an adult robot, and the team prefers the words with a
 * short note ("VEX's voice is resting") until the child voice is back. */
const FALLBACK_TO_BROWSER = false;

export const hush = () => {
  if (audio) { audio.pause(); audio = null; }
  endNow?.(); endNow = null;
  if (canSpeak()) window.speechSynthesis.cancel();
};
/** Fetch the voice of the next lines ahead of time (a presentation), one after another. */
export async function preloadVoice(texts: string[], lang: string) {
  for (const x of texts) {
    const c = cleanForSpeech(x);
    if (!c || serverOk === false || (await readyClip(c, lang))) continue;
    await Promise.all(splitSpeech(c).map((p) => serverClip(p, lang)));
  }
}

/** Listen once; calls onText with what was heard. Returns a stop function, or null when unsupported. */
export function listen(lang: string, onText: (t: string) => void, onEnd: () => void): (() => void) | null {
  const C = RecCtor();
  if (!C) return null;
  const r = new C();
  r.lang = lang === 'ar' ? 'ar-OM' : 'en-US';
  r.interimResults = false;
  r.maxAlternatives = 1;
  r.onresult = (e) => { const t = e.results[0]?.[0]?.transcript; if (t) onText(t); };
  r.onend = onEnd;
  r.onerror = onEnd;
  try { r.start(); } catch { onEnd(); return null; }
  return () => { try { r.stop(); } catch { /* ignore */ } };
}
