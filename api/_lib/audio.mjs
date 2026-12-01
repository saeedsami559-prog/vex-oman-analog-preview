// Clean the end of a text-to-speech take. Some takes of the newer Gemini TTS model end with a short burst of loud
// noise after the last word (it clips at full scale and crosses zero far more often than speech). The take is cut
// at the silence before such a burst, trailing silence is kept short, and the last 25 ms fade out so the sound
// never ends on a click. Pure; tested in web/src/lib/audio.test.ts.

/** Root mean square of a slice of 16-bit samples. */
const rms = (s, a, b) => { let t = 0; for (let i = a; i < b; i++) t += s[i] * s[i]; return Math.sqrt(t / Math.max(1, b - a)); };
/** Share of neighbouring samples that change sign: about 0.2 for speech, over 0.28 for this noise. */
const zcr = (s, a, b) => { let z = 0; for (let i = a + 1; i < b; i++) if ((s[i] >= 0) !== (s[i - 1] >= 0)) z++; return z / Math.max(1, b - a); };

/**
 * @param {Int16Array} s 16-bit mono samples
 * @param {number} rate sample rate
 * @returns {Int16Array} the cleaned take (a copy when changed)
 */
export function cleanTail(s, rate) {
  const w = Math.round(rate * 0.02); // 20 ms windows
  const n = Math.floor(s.length / w);
  if (n < 10) return s;
  const level = Array.from({ length: n }, (_, k) => rms(s, k * w, (k + 1) * w));
  const QUIET = 200, GAP = Math.round(0.1 / 0.02); // a gap is 100 ms under the quiet level
  let end = s.length;
  // look for a quiet gap in the last second followed by a short loud, noisy burst
  for (let k = n - 1; k >= Math.max(0, n - 50); k--) {
    let quiet = 0;
    while (k - quiet >= 0 && level[k - quiet] < QUIET) quiet++;
    if (quiet >= GAP) {
      const after = (k + 1) * w; // first sample after the gap
      const tail = s.length - after;
      if (tail > 0 && tail <= rate * 0.6) {
        let peak = 0;
        for (let i = after; i < s.length; i++) peak = Math.max(peak, Math.abs(s[i]));
        if (peak >= 28000 || (zcr(s, after, s.length) >= 0.28 && rms(s, after, s.length) > 1000)) end = (k - quiet + 1) * w + Math.round(rate * 0.08);
      }
      break;
    }
  }
  // keep at most 250 ms of silence after the last sound
  let last = Math.floor(Math.min(end, s.length) / w) - 1;
  while (last > 0 && level[last] < QUIET) last--;
  end = Math.min(end, (last + 1) * w + Math.round(rate * 0.25), s.length);
  const out = s.slice(0, end);
  const fade = Math.min(out.length, Math.round(rate * 0.025));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] = Math.round(out[out.length - 1 - i] * (i / fade));
  return out;
}

/**
 * Make a take sound like a younger speaker: pitch and formants up by `factor` (a smaller voice), duration kept.
 * Resample (pitch, formants and speed all up), then stretch the time back with WSOLA (overlap-add of windowed
 * frames, each placed where it best matches the previous one), so the speech keeps its pace. Pure.
 * @param {Int16Array} s 16-bit mono samples
 * @param {number} rate sample rate
 * @param {number} factor 1.25 = about 4 semitones up
 * @returns {Int16Array}
 */
export function youngerVoice(s, rate, factor = 1.25) {
  if (factor <= 1.001 || s.length < rate * 0.2) return s;
  // 1. resample: read the input `factor` times faster (linear interpolation)
  const m = Math.floor((s.length - 1) / factor);
  const x = new Float32Array(m);
  for (let i = 0; i < m; i++) { const p = i * factor, k = Math.floor(p), f = p - k; x[i] = s[k] * (1 - f) + s[k + 1] * f; }
  // 2. WSOLA: stretch x back to the original length
  const N = Math.round(rate * 0.03), Hs = N >> 1, Ha = Hs / factor, tol = Math.round(rate * 0.008);
  const out = new Float32Array(s.length + N), norm = new Float32Array(s.length + N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  let prev = 0; // input position of the last frame placed
  for (let o = 0, j = 0; o + N < out.length; o += Hs, j++) {
    const nominal = Math.round(j * Ha);
    let best = nominal;
    if (j > 0) {
      // natural continuation of the previous frame, matched within ±tol around the nominal position
      const want = prev + Hs;
      let bv = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const c0 = nominal + d;
        if (c0 < 0 || c0 + N >= m || want + N >= m) continue;
        let v = 0;
        for (let t = 0; t < N; t += 4) v += x[c0 + t] * x[want + t];
        if (v > bv) { bv = v; best = c0; }
      }
    }
    if (best + N >= m) break;
    for (let t = 0; t < N; t++) { out[o + t] += x[best + t] * win[t]; norm[o + t] += win[t]; }
    prev = best;
  }
  const res = new Int16Array(s.length);
  for (let i = 0; i < res.length; i++) res[i] = Math.max(-32768, Math.min(32767, Math.round(norm[i] > 1e-3 ? out[i] / norm[i] : 0)));
  return res;
}
