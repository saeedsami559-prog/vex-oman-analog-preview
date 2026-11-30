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
    const r = await fetch(`/api/tts?lang=${lang === 'ar' ? 'ar' : 'en'}&text=${encodeURIComponent(text)}`, { signal: AbortSignal.timeout(20000) });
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
  u.rate = lang === 'ar' ? 0.95 : 1.02;
  u.pitch = 1.6; // a child's voice
  return new Promise((resolve) => {
    const done = () => { window.clearTimeout(cap); resolve(); };
    const cap = window.setTimeout(done, 4000 + clean.length * 120); // never wait for ever on a stuck engine
    u.onend = done;
    u.onerror = done;
    synth.speak(u);
  });
}

/**
 * Short pieces speak sooner: generation time grows with length, so a line is split at sentence ends (and at
 * commas when a sentence is long), every piece is requested at once, and the first can play while the rest are
 * still being made. Tested in voice.test.ts.
 */
export function splitSpeech(text: string, max = 90): string[] {
  const sentences = text.match(/[^.!?؟…\n]+[.!?؟…]*\s*/g)?.map((x) => x.trim()).filter(Boolean) ?? [text];
  const out: string[] = [];
  for (const s0 of sentences) {
    if (s0.length <= max) { out.push(s0); continue; }
    let cur = '';
    for (const part of s0.split(/(?<=[,،؛;:])\s+/)) {
      if (cur && (cur + ' ' + part).length > max) { out.push(cur); cur = part; } else cur = cur ? `${cur} ${part}` : part;
    }
    if (cur) out.push(cur);
  }
  // join very short pieces to the next one, so the voice does not sound choppy
  const merged: string[] = [];
  for (const x of out) {
    const last = merged[merged.length - 1];
    if (last && last.length < 18 && (last + ' ' + x).length <= max) merged[merged.length - 1] = `${last} ${x}`; else merged.push(x);
  }
  return merged;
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
    endNow = () => resolve(true);
    a.onended = () => resolve(true);
    a.onerror = () => resolve(false);
    a.play().catch(() => resolve(false));
  });
}

/**
 * Speak `text`; resolves when the voice has finished. `onStart` fires when the sound begins, so the words can
 * appear with the voice. Gemini's natural voice when it is available (a ready-made clip, or pieces fetched in
 * parallel), else the browser's voice. If the natural voice is not ready within a few seconds, the browser's
 * voice speaks instead, so VEX never stays silent for long.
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
    const first = await Promise.race([clips[0], new Promise<null>((r) => window.setTimeout(() => r(null), 6000))]);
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
      // a piece failed half way: say the rest with the browser's voice
    }
  }
  if (my !== ticket) return;
  start();
  await browserSpeak(clean, lang);
}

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
