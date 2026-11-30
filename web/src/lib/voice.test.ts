import { describe, expect, it } from 'vitest';
import { cleanForSpeech, splitSpeech } from './voice';

describe("VEX's voice", () => {
  it('reads text without emoji, links or markup', () => {
    expect(cleanForSpeech('🌊 Careful! See https://example.com **now** 📡')).toBe('Careful! See now');
    expect(cleanForSpeech('يرى البرج 104.5 كم²، 🚫 مخفية')).toBe('يرى البرج 104.5 كم²، مخفية');
    expect(cleanForSpeech('Area 233.5 km²')).toBe('Area 233.5 km2');
  });
  it('splits long lines into short pieces at sentence ends and commas', () => {
    expect(splitSpeech('Hi! I am VEX, your drone guide. Let us look for Mars in Oman today.')).toEqual(['Hi! I am VEX, your drone guide.', 'Let us look for Mars in Oman today.']);
    expect(splitSpeech('Hi! Ready?')).toEqual(['Hi! Ready?']); // short pieces stay together
    const ar = splitSpeech('مرحباً، أنا VEX! في ثلاث دقائق سأريك كيف تجعل بيانات ناسا المفتوحة عُمانَ ميدان تدريب للمريخ والقمر، وتساعد الناس هنا على الأرض.');
    expect(ar.length).toBeGreaterThan(1);
    expect(ar.every((x) => x.length <= 90)).toBe(true);
    expect(ar.join(' ').replace(/\s+/g, ' ')).toContain('ميدان تدريب للمريخ');
  });
});
