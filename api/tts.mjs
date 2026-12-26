// VEX's voice: text to speech with Google Gemini (the same GEMINI_API_KEY as the assistant), in the voice of a
// cheerful child of about 12 with correct Arabic or English. GET /api/tts?lang=ar&text=... returns audio/wav.
// Each sentence is cached at the edge for a week, so the same line is spoken without a new request. The model
// is TTS_MODEL if set, otherwise the first text-to-speech model the key can use. Vercel Function.

import { rateLimit } from './_lib/vex.mjs';
import { cleanTail, youngerVoice } from './_lib/audio.mjs';

const hits = new Map();
let cachedModels = null;
const resting = new Map(); // model -> time its free quota was found used up (skip it for a while)
const VOICE = process.env.TTS_VOICE || 'Leda'; // a youthful prebuilt voice
const STYLE = {
  ar: 'Read the following Arabic text aloud as a cheerful, curious 11-year-old child: a young, light, high voice, smiling and playful, never like an adult. Clear, correct Modern Standard Arabic pronunciation with full vowels, smooth and natural pace. Say only the text:',
  en: 'Read the following text aloud as a cheerful, curious 11-year-old child: a young, light, high voice, smiling and playful, never like an adult. Clear, correct English pronunciation, smooth and natural pace. Say only the text:',
};

const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/** Every text-to-speech model the key can use, flash first: each has its own free quota, so they take turns. */
async function ttsModels(key) {
  if (process.env.TTS_MODEL) return [process.env.TTS_MODEL];
  if (cachedModels) return cachedModels;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return [];
  const j = await r.json();
  const names = (j.models ?? []).filter((m) => /tts/i.test(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  // the 2.5 models first (they speak in the child style the team chose), flash before pro
  const rank = (m) => (/2\.5/.test(m) ? 0 : 2) + (/pro/i.test(m) ? 1 : 0);
  cachedModels = names.sort((a, b) => rank(a) - rank(b));
  return cachedModels;
}

/** The longest a take of `text` should last: speech runs at roughly 10-15 characters a second, with room to spare. */
export const maxSeconds = (text) => 2.5 + text.length / 6;

/** RIFF INFO text field: id, NUL-terminated text padded to an even length. */
function infoField(id, text) {
  const t = Buffer.from(text + '\0', 'latin1');
  const body = t.length % 2 ? Buffer.concat([t, Buffer.alloc(1)]) : t;
  const h = Buffer.alloc(8); h.write(id, 0); h.writeUInt32LE(t.length, 4);
  return Buffer.concat([h, body]);
}

// Space Apps rule: AI-generated audio is acknowledged in descriptive text and in metadata
export const AI_AUDIO_NOTE = 'AI-generated speech (Google Gemini text-to-speech) for VEX, Team VEX, NASA Space Apps 2026';

/** 16-bit mono PCM to a WAV file, with a LIST/INFO chunk marking it as AI-generated. */
export function wav(pcm, rate) {
  const fields = Buffer.concat([infoField('ICMT', AI_AUDIO_NOTE), infoField('ISFT', 'Google Gemini text-to-speech')]);
  const list = Buffer.alloc(12); list.write('LIST', 0); list.writeUInt32LE(4 + fields.length, 4); list.write('INFO', 8);
  const info = Buffer.concat([list, fields]);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + info.length + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  const d = Buffer.alloc(8); d.write('data', 0); d.writeUInt32LE(pcm.length, 4);
  return Buffer.concat([h.subarray(0, 36), info, d, pcm]);
}

export async function GET(request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'off');
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (!rateLimit(hits, ip, Date.now(), { limit: 30, windowMs: 60_000 }).ok) return fail(429, 'rate_limited');
  const q = new URL(request.url).searchParams;
  if (q.get('list') === '1') return new Response(JSON.stringify({ models: await ttsModels(key).catch(() => []), voice: VOICE }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
  const text = (q.get('text') || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!text) return fail(400, 'missing');
  try {
    const all = await ttsModels(key);
    // diagnostics: ?model= picks one model, ?style=prefix|system|none how the child style is given
    const want = q.get('model');
    const models = want ? all.filter((m) => m === want) : all;
    const styleMode = (m) => q.get('style') || (/2\.5/.test(m) ? 'prefix' : 'none');
    if (!models.length) return fail(503, 'no_tts_model');
    let busy = false;
    for (const model of models) {
      const rest = resting.get(model);
      if (rest && Date.now() - rest < 10 * 60_000) { busy = true; continue; }
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(25000),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          // the style note is followed only by the 2.5 models; newer ones read it aloud, so they get the text alone
          // the style note: in the prompt for the 2.5 models; as a system instruction for newer ones (which read a
          // prompt note aloud); a take that still says more than the text is rejected below
          contents: [{ parts: [{ text: styleMode(model) === 'prefix' ? `${STYLE[lang]}\n${text}` : text }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } } },
        }),
      });
      if (r.status === 429) { resting.set(model, Date.now()); busy = true; continue; } // this model's quota is used up: try the next
      if (!r.ok) continue;
      const j = await r.json();
      const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!part) continue;
      const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType || '')?.[1]) || 24000;
      const pcm = Buffer.from(part.inlineData.data, 'base64');
      // a take far longer than the text needs means the model said more than the text (e.g. read an instruction): skip it
      if (pcm.length / 2 / rate > maxSeconds(text)) continue;
      // cut the burst of noise some takes end with, and fade out the last 25 ms (no click at the end)
      const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)));
      // the 2.5 models already speak as a child (style note); the newer ones speak as an adult, so their voice is
      // made younger: pitch and formants up about 30 %, the pace kept
      const young = styleMode(model) === 'prefix' ? samples : youngerVoice(samples, rate, Number(process.env.TTS_YOUNGER) || 1.3);
      const clean = cleanTail(young, rate);
      const body = wav(Buffer.from(clean.buffer, clean.byteOffset, clean.byteLength), rate);
      return new Response(body, { status: 200, headers: { 'x-tts-style': styleMode(model), 'content-type': 'audio/wav', 'cache-control': 'public, max-age=86400, s-maxage=604800, immutable', 'x-tts-model': model, 'x-tts-voice': VOICE, 'x-ai-generated': 'Google Gemini text-to-speech' } });
    }
    return fail(busy ? 429 : 502, busy ? 'busy' : 'no_audio');
  } catch {
    return fail(502, 'network');
  }
}
