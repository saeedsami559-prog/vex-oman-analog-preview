import { describe, expect, it } from 'vitest';
import { cleanCallSign, fromCode, makeCrew, rankOf, toCode, unlocked } from './crew';

describe('crew card', () => {
  it('accepts nicknames in any script and rejects the rest', () => {
    expect(cleanCallSign('  Falcon   7 ')).toBe('Falcon 7');
    expect(cleanCallSign('صقر عُمان')).toBe('صقر عُمان');
    expect(cleanCallSign('x')).toBeNull();
    expect(cleanCallSign('<script>')).toBeNull();
    expect(cleanCallSign('a'.repeat(21))).toBeNull();
  });
  it('makes a card only with a valid role and destination', () => {
    expect(makeCrew('Falcon', 'engineer', 'mars', 5)).toEqual({ v: 1, callSign: 'Falcon', role: 'engineer', dest: 'mars', accessory: 'none', joined: 5 });
    expect(makeCrew('Falcon', 'pirate' as never, 'mars')).toBeNull();
  });
  it('ranks and unlocks with missions', () => {
    expect([0, 2, 4, 7, 8].map(rankOf)).toEqual(['cadet', 'pilot', 'commander', 'director', 'director']);
    expect(unlocked('helmet', 0)).toBe(false);
    expect(unlocked('helmet', 1)).toBe(true);
    expect(unlocked('gold', 7)).toBe(false);
  });
  it('moves between devices with a crew code, Arabic included', () => {
    const c = makeCrew('صقر', 'scientist', 'moon', 9)!;
    const back = fromCode(toCode(c, { done: { ask: 1 } }))!;
    expect(back.crew).toEqual(c);
    expect(back.missions).toEqual({ done: { ask: 1 } });
    expect(fromCode('VEX1-nonsense')).toBeNull();
  });
});
