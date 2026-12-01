import { describe, expect, it } from 'vitest';
import { allowedShort, cleanRequest, parseReply, questionLang, rateLimit } from '../../../api/_lib/vex.mjs';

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
    expect(parseReply({ answer: 'Hi', mood: 'happy', point_to: 'map' }, ['map'])).toEqual({ answer: 'Hi', mood: 'happy', point_to: 'map', actions: [] });
    expect(parseReply({ answer: 'Hi', mood: 'angry', point_to: 'evil' }, ['map'])).toEqual({ answer: 'Hi', mood: 'unsure', point_to: null, actions: [] });
    expect(parseReply('Sure! {"answer":"Yes","mood":"worried"}', [])).toEqual({ answer: 'Yes', mood: 'worried', point_to: null, actions: [] });
    expect(parseReply('no json here')).toBeNull();
    // actions: only known types and values; coordinates are never taken from the AI
    expect(parseReply({ answer: 'OK', mood: 'happy', actions: [{ type: 'scout', place: 'Nizwa', lens: 'hazard', lat: 1 }, { type: 'drone', do: 'selfdestruct' }, { type: 'open', page: 'trust' }, { type: 'run', page: 'x' }] })!.actions)
      .toEqual([{ type: 'scout', place: 'Nizwa', lens: 'hazard' }, { type: 'open', page: 'trust' }]);
    expect(parseReply({ answer: '  ', mood: 'happy' })).toBeNull();
  });
});

describe('cleanRequest', () => {
  it('answers in the language of the question', () => {
    expect(questionLang('هل الأرض آمنة؟', 'en')).toBe('ar');
    expect(questionLang('Is it safe?', 'ar')).toBe('en');
    expect(questionLang('23.4, 57.4 ?', 'ar')).toBe('ar');
  });
  it('caps length and cleans history', () => {
    expect(cleanRequest({ question: '' })).toEqual({ error: 'missing' });
    expect(cleanRequest({ question: 'x'.repeat(501) })).toEqual({ error: 'too_long' });
    const r = cleanRequest({ question: 'مرحبا', lang: 'en', targets: ['map', 'BAD ID', 'score'], history: [{ role: 'assistant', text: 'a' }, { role: 'user', text: 'q' }, { role: 'assistant', text: 'a2' }, { role: 'user', text: 'q2' }] });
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

import { geminiBody, geminiText, providerConfig } from '../../../api/_lib/vex.mjs';

describe('AI provider', () => {
  it('prefers free Gemini when its key is set, like the Smart Plant Pot', () => {
    expect(providerConfig({ GEMINI_API_KEY: 'g' })).toEqual({ provider: 'gemini', key: 'g', model: 'gemini-3.5-flash-lite' });
    expect(providerConfig({ ANTHROPIC_API_KEY: 'a' })).toEqual({ provider: 'claude', key: 'a', model: 'claude-haiku-5-5' });
    expect(providerConfig({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a', AI_PROVIDER: 'claude' }).provider).toBe('claude');
    expect(providerConfig({ AI_PROVIDER: 'claude' }).provider).toBe('off');
    expect(providerConfig({}).provider).toBe('off');
    expect(providerConfig({ GEMINI_API_KEY: 'g', AI_MODEL: 'gemini-x' }).model).toBe('gemini-x');
  });
  it('asks Gemini for the same JSON reply and reads it', () => {
    const b = geminiBody('Rules. Reply by calling the tool "reply" exactly once:\n- answer', [{ role: 'user', content: 'q1' }, { role: 'assistant', content: 'a1' }, { role: 'user', content: 'q2' }]);
    expect(b.contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(b.system_instruction.parts[0].text).toContain('Reply with JSON only');
    expect(b.generationConfig.responseMimeType).toBe('application/json');
    const reply = { candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: '{"answer":"Hi","mood":"happy"}' }] } }] };
    expect(parseReply(geminiText(reply), [])).toEqual({ answer: 'Hi', mood: 'happy', point_to: null, actions: [] });
    expect(geminiText({ candidates: [] })).toBe('');
  });
});
