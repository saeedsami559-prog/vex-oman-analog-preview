import { describe, expect, it } from 'vitest';
import { skyAt, sunAt, SKY_KEYS } from './skyHour';

describe('skyAt', () => {
  it('hits the keyframes and blends between them', () => {
    expect(skyAt(12).light).toEqual([255, 255, 255]);
    expect(skyAt(0).night).toBe(1);
    expect(skyAt(12).night).toBe(0);
    const k6 = SKY_KEYS.find((k) => k.h === 6)!, k8 = SKY_KEYS.find((k) => k.h === 8)!;
    expect(skyAt(7).hz).toEqual(k6.hz.map((v, i) => Math.round((v + k8.hz[i]) / 2)));
  });
  it('wraps around midnight', () => {
    expect(skyAt(24)).toEqual(skyAt(0));
    expect(skyAt(-1)).toEqual(skyAt(23));
  });
  it('puts the sun high at noon and below the horizon at night', () => {
    expect(sunAt(12).el).toBeCloseTo(72);
    expect(sunAt(12).az).toBe(180);
    expect(sunAt(21).el).toBeLessThan(0);
  });
});
