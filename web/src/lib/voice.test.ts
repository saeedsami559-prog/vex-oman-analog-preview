import { describe, expect, it } from 'vitest';
import { cleanForSpeech } from './voice';

describe("VEX's voice", () => {
  it('reads text without emoji, links or markup', () => {
    expect(cleanForSpeech('🌊 Careful! See https://example.com **now** 📡')).toBe('Careful! See now');
    expect(cleanForSpeech('يرى البرج 104.5 كم²، 🚫 مخفية')).toBe('يرى البرج 104.5 كم²، مخفية');
    expect(cleanForSpeech('Area 233.5 km²')).toBe('Area 233.5 km2');
  });
});
