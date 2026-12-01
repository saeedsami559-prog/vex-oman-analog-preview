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
    const r = await fetch(`/api/tts?v=2&lang=${lang === 'ar' ? 'ar' : 'en'}&text=${encodeURIComponent(text)}`, { signal: AbortSignal.timeout(30000) });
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

function play(url: string, my: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (my !== ticket) { resolve(false); return; }
    audio = new Audio(url);
    const a = audio;
    // a touch younger: play the natural voice slightly faster with the pitch following (about one semitone up)
    (a as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = false;
    (a as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
    a.playbackRate = 1.07;
    endNow = () => resolve(true);
    a.onended = () => resolve(true);
    a.onerror = () => resolve(false);
    a.play().catch(() => resolve(false));
  });
}

/**
 * Speak `text`; resolves when the voice has finished. `onStart` fires when the sound begins, so the words can
 * appear with the voice. Gemini's natural voice (a ready-made clip, or the line generated whole); when it is not
 * available the words appear without a voice.
 */
export async function speak(text: string, lang: string, onStart?: () => void): Promise<void> {
  hush();
  const clean = cleanForSpeech(text);
  if (!clean) { onStart?.(); return; }
  const my = ++ticket;
  let started = false;
  const start = () => { if (!started) { started = true; onStart?.(); } };
  const whole = await readyClip(clean, lang);
  if (whole) { start(); const ok = await play(whole, my); if (ok || my !== ticket) return; }
  if (serverOk !== false && !whole) {
    const pieces = splitSpeech(clean);
    const clips = pieces.map((p) => serverClip(p, lang)); // all requested at once
    const first = await Promise.race([clips[0], new Promise<null>((r) => window.setTimeout(() => r(null), 15000))]);
    if (my !== ticket) return;
    if (first) {
      start();
      let ok = await play(first, my);
      for (let i = 1; ok && i < clips.length && my === ticket; i++) {
        const u = await clips[i];
        if (!u || my !== ticket) { ok = false; break; }
        ok = await play(u, my);
      }
      if (ok || my !== ticket) return;
    }
  }
  // the natural voice is not available (no key, the free quota is used up, or no network): the browser's own
  // best voice speaks instead, tuned to sound young, so VEX is never silent
  if (my !== ticket) return;
  start();
  if (FALLBACK_TO_BROWSER) await browserSpeak(clean, lang);
}
/** When the natural voice is not available (its free quota used up), the browser's best voice speaks, pitched young. */
const FALLBACK_TO_BROWSER = true;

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
