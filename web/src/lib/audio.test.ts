import { describe, expect, it } from 'vitest';
import { cleanTail } from '../../../api/_lib/audio.mjs';

const R = 24000;
const tone = (sec: number, amp = 8000) => Array.from({ length: Math.round(R * sec) }, (_, i) => Math.round(amp * Math.sin((2 * Math.PI * 180 * i) / R)));
const silence = (sec: number) => Array.from({ length: Math.round(R * sec) }, () => 0);
let seed = 7;
const noise = (sec: number) => Array.from({ length: Math.round(R * sec) }, () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.max(-32768, Math.min(32767, Math.round(((seed / 2 ** 31) * 2 - 1) * 40000))); });

describe('cleaning the end of a voice take', () => {
  it('cuts the burst of noise some takes end with', () => {
    const s = Int16Array.from([...tone(1.5), ...silence(0.2), ...noise(0.2)]);
    const out = cleanTail(s, R);
    expect(out.length).toBeLessThan(R * 1.5 + R * 0.2);
    let peak = 0;
    for (let i = Math.round(R * 1.5); i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    expect(peak).toBeLessThan(1000); // only the faded end of the tone and silence remain
  });
  it('keeps a clean take whole, shortens long trailing silence and fades the last samples', () => {
    const s = Int16Array.from([...tone(1.5), ...silence(1.0)]);
    const out = cleanTail(s, R);
    expect(out.length).toBeGreaterThanOrEqual(R * 1.5);
    expect(out.length).toBeLessThanOrEqual(R * 1.5 + R * 0.3);
    expect(out[out.length - 1]).toBe(0);
  });
  it('never cuts speech that goes on to the end', () => {
    const s = Int16Array.from(tone(2));
    expect(cleanTail(s, R).length).toBe(s.length);
  });
});

import { youngerVoice } from '../../../api/_lib/audio.mjs';
/** Dominant period by autocorrelation, as a frequency. */
const pitch = (s: Int16Array, from: number) => {
  const ac: number[] = [];
  for (let lag = 0; lag < Math.round(R / 80); lag++) { let v = 0; for (let i = from; i < from + 2400; i++) v += s[i] * s[i + lag]; ac.push(v); }
  const top = Math.max(...ac.slice(Math.round(R / 500)));
  // the first lag that reaches 90 % of the best one: the period itself, not a multiple of it
  for (let lag = Math.round(R / 500); lag < ac.length - 1; lag++) if (ac[lag] >= 0.9 * top && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) return R / lag;
  return 0;
};
describe('a younger voice', () => {
  it('raises the pitch by the factor and keeps the length', () => {
    const s = Int16Array.from(Array.from({ length: R * 2 }, (_, i) => Math.round(9000 * Math.sin((2 * Math.PI * 200 * i) / R))));
    const y = youngerVoice(s, R, 1.25);
    expect(y.length).toBe(s.length);
    expect(pitch(y, R / 2)).toBeGreaterThan(235);
    expect(pitch(y, R / 2)).toBeLessThan(265);
  });
  it('leaves a take alone at factor 1', () => {
    const s = Int16Array.from(tone(1));
    expect(youngerVoice(s, R, 1)).toBe(s);
  });
});

describe('VEX voice WAV metadata (Space Apps: AI-generated audio is acknowledged)', () => {
  it('carries a LIST/INFO note saying the speech is AI-generated, and stays a valid WAV', async () => {
    const { wav } = await import('../../../api/tts.mjs');
    const b: Buffer = wav(Buffer.alloc(480), 24000);
    expect(b.toString('latin1', 0, 4)).toBe('RIFF');
    expect(b.readUInt32LE(4) + 8).toBe(b.length);
    const s = b.toString('latin1');
    expect(s).toContain('LIST');
    expect(s).toContain('AI-generated speech (Google Gemini text-to-speech)');
    const d = s.indexOf('data');
    expect(b.readUInt32LE(d + 4)).toBe(480);
    expect(b.length - (d + 8)).toBe(480);
  });
});
