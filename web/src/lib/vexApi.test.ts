import { describe, expect, it } from 'vitest';
import { allowedShort, cleanRequest, parseReply, rateLimit } from '../../../api/_lib/vex.mjs';

describe('rateLimit', () => {
  it('allows 10 a minute per IP, then blocks until the window moves', () => {
    const hits = new Map<string, number[]>();
    for (let i = 0; i < 10; i++) expect(rateLimit(hits, 'a', 1000 + i).ok).toBe(true);
    const r = rateLimit(hits, 'a', 1011);
    expect(r.ok).toBe(false);
    expect(r.retryAfter).toBe(60);
    expect(rateLimit(hits, 'b', 1011).ok).toBe(true);
    expect(rateLimit(hits, 'a', 61_001).ok).toBe(true);
  });
});

describe('parseReply', () => {
  it('validates mood and point_to', () => {
    expect(parseReply({ answer: 'Hi', mood: 'happy', point_to: 'map' }, ['map'])).toEqual({ answer: 'Hi', mood: 'happy', point_to: 'map' });
    expect(parseReply({ answer: 'Hi', mood: 'angry', point_to: 'evil' }, ['map'])).toEqual({ answer: 'Hi', mood: 'unsure', point_to: null });
    expect(parseReply('Sure! {"answer":"Yes","mood":"worried"}', [])).toEqual({ answer: 'Yes', mood: 'worried', point_to: null });
    expect(parseReply('no json here')).toBeNull();
    expect(parseReply({ answer: '  ', mood: 'happy' })).toBeNull();
  });
});

describe('cleanRequest', () => {
  it('caps length and cleans history', () => {
    expect(cleanRequest({ question: '' })).toEqual({ error: 'missing' });
    expect(cleanRequest({ question: 'x'.repeat(501) })).toEqual({ error: 'too_long' });
    const r = cleanRequest({ question: 'Hi', lang: 'ar', targets: ['map', 'BAD ID', 'score'], history: [{ role: 'assistant', text: 'a' }, { role: 'user', text: 'q' }, { role: 'assistant', text: 'a2' }, { role: 'user', text: 'q2' }] });
    if ('question' in r) {
      expect(r.lang).toBe('ar');
      expect(r.targets).toEqual(['map', 'score']);
      expect(r.history.map((h) => h.role)).toEqual(['user', 'assistant']);
    } else throw new Error('expected a request');
  });
  it('only follows Google short links', () => {
    expect(allowedShort('https://maps.app.goo.gl/abc')).toBe(true);
    expect(allowedShort('http://maps.app.goo.gl/abc')).toBe(false);
    expect(allowedShort('https://evil.example/abc')).toBe(false);
  });
});
