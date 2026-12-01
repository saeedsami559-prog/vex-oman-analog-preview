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
