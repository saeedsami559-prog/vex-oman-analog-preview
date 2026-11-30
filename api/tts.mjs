// VEX's voice: text to speech with Google Gemini (the same GEMINI_API_KEY as the assistant), in the voice of a
// cheerful child of about 12 with correct Arabic or English. GET /api/tts?lang=ar&text=... returns audio/wav.
// Each sentence is cached at the edge for a week, so the same line is spoken without a new request. The model
// is TTS_MODEL if set, otherwise the first text-to-speech model the key can use. Vercel Function.

import { rateLimit } from './_lib/vex.mjs';

const hits = new Map();
let cachedModel = null;
const VOICE = process.env.TTS_VOICE || 'Leda'; // a youthful prebuilt voice
const STYLE = {
  ar: 'Read the following Arabic text aloud in the voice of a cheerful, friendly 12-year-old child. Use clear, correct Modern Standard Arabic pronunciation, natural pace, a little excited. Say only the text:',
  en: 'Read the following text aloud in the voice of a cheerful, friendly 12-year-old child. Clear, correct English pronunciation, natural pace, a little excited. Say only the text:',
};

const fail = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function pickModel(key) {
  if (process.env.TTS_MODEL) return process.env.TTS_MODEL;
  if (cachedModel) return cachedModel;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const j = await r.json();
  const tts = (j.models ?? []).filter((m) => /tts/i.test(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent'));
  const best = tts.find((m) => /flash/i.test(m.name)) ?? tts[0];
  cachedModel = best ? best.name.replace(/^models\//, '') : null;
  return cachedModel;
}

/** 16-bit mono PCM to a WAV file. */
function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export async function GET(request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'off');
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (!rateLimit(hits, ip, Date.now(), { limit: 30, windowMs: 60_000 }).ok) return fail(429, 'rate_limited');
  const q = new URL(request.url).searchParams;
  const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
  const text = (q.get('text') || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!text) return fail(400, 'missing');
  try {
    const model = await pickModel(key);
    if (!model) return fail(503, 'no_tts_model');
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(25000),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${STYLE[lang]}\n${text}` }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } } },
      }),
    });
    if (r.status === 429) return fail(429, 'busy');
    if (!r.ok) return fail(502, `tts_${r.status}`);
    const j = await r.json();
    const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part) return fail(502, 'no_audio');
    const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType || '')?.[1]) || 24000;
    const body = wav(Buffer.from(part.inlineData.data, 'base64'), rate);
    return new Response(body, { status: 200, headers: { 'content-type': 'audio/wav', 'cache-control': 'public, max-age=86400, s-maxage=604800, immutable', 'x-tts-model': model, 'x-tts-voice': VOICE } });
  } catch {
    return fail(502, 'network');
  }
}
