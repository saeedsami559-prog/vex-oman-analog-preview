/**
 * VEX's voice, with the browser's own speech engines (Web Speech API): no service, no key, nothing recorded by
 * the site. Speaking works in every modern browser; listening where the browser offers speech recognition
 * (Chrome, Edge, Safari). Off by default; the choice is kept in this browser. cleanForSpeech is tested.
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
  if (!on && canSpeak()) window.speechSynthesis.cancel();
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

/** Speak `text`; resolves when the voice has finished (or at once when speech is unavailable). */
export function speak(text: string, lang: string): Promise<void> {
  if (!canSpeak()) return Promise.resolve();
  const synth = window.speechSynthesis;
  synth.cancel();
  const clean = cleanForSpeech(text);
  if (!clean) return Promise.resolve();
  const u = new SpeechSynthesisUtterance(clean);
  const want = lang === 'ar' ? 'ar' : 'en';
  u.lang = lang === 'ar' ? 'ar-SA' : 'en-US';
  const v = synth.getVoices().find((x) => x.lang.toLowerCase().startsWith(want));
  if (v) u.voice = v;
  u.rate = lang === 'ar' ? 0.98 : 1.03;
  u.pitch = 1.15; // a small robot, a little higher than a grown-up
  return new Promise((resolve) => {
    const done = () => { window.clearTimeout(cap); resolve(); };
    const cap = window.setTimeout(done, 4000 + clean.length * 120); // never wait for ever on a stuck engine
    u.onend = done;
    u.onerror = done;
    synth.speak(u);
  });
}
export const hush = () => { if (canSpeak()) window.speechSynthesis.cancel(); };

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
