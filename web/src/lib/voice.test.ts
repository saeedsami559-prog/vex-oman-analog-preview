import { describe, expect, it } from 'vitest';
import { cleanForSpeech, splitSpeech } from './voice';

describe("VEX's voice", () => {
  it('reads text without emoji, links or markup', () => {
    expect(cleanForSpeech('🌊 Careful! See https://example.com **now** 📡')).toBe('Careful! See now');
    expect(cleanForSpeech('يرى البرج 104.5 كم²، 🚫 مخفية')).toBe('يرى البرج 104.5 كم²، مخفية');
    expect(cleanForSpeech('Area 233.5 km²')).toBe('Area 233.5 km2');
  });
  it('speaks a line whole, and cuts only long answers at sentence ends', () => {
    const line = 'مرحباً، أنا VEX! في ثلاث دقائق سأريك كيف تجعل بيانات ناسا المفتوحة عُمانَ ميدان تدريب للمريخ والقمر، وتساعد الناس هنا على الأرض.';
    expect(splitSpeech(line)).toEqual([line]);
    const long = Array.from({ length: 8 }, (_, i) => `This is sentence number ${i + 1}, which has a comma inside it.`).join(' ');
    const parts = splitSpeech(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((x) => x.endsWith('.'))).toBe(true);
    expect(parts.join(' ')).toBe(long);
  });
});
