import { describe, expect, it } from 'vitest';
import { initPet, petDrop, petGoTo, petPickUp, petPoke, petStep, SLEEP_AFTER, type PetInput, type PetState } from './vexPet';

const base: PetInput = { dt: 1 / 30, w: 1200, h: 800, size: 64, pointer: null, pointerIdle: 5, home: { x: 1120, y: 720 }, coarse: false };
const run = (s: PetState, input: Partial<PetInput>, seconds: number) => {
  let x = s;
  for (let k = 0; k < seconds * 30; k++) x = petStep(x, { ...base, ...input });
  return x;
};

describe('VEX pet (calm)', () => {
  it('stays where it is: no chasing the pointer, no wandering', () => {
    const s0 = initPet(base.home);
    const s = run(s0, { pointer: { x: 300, y: 400 }, pointerIdle: 0.2 }, 30);
    expect(Math.round(s.x)).toBe(Math.round(s0.x));
    expect(Math.round(s.y)).toBe(Math.round(s0.y));
    expect(s.mode).not.toBe('chase');
  });
  it('flies to the spot you double-click, then hovers there', () => {
    let s = petGoTo(initPet(base.home), 400, 300, base);
    s = run(s, { pointerIdle: 0.5 }, 6);
    expect(Math.hypot(s.x - 400, s.y - 300)).toBeLessThan(8);
    expect(s.mode).toBe('hover');
    // and stays put afterwards
    const later = run(s, { pointerIdle: 2 }, 20);
    expect(Math.hypot(later.x - s.x, later.y - s.y)).toBeLessThan(2);
  });
  it('keeps a chosen spot on screen', () => {
    const s = run(petGoTo(initPet(base.home), 5000, -100, base), {}, 8);
    expect(s.x).toBeLessThanOrEqual(1200 - 64 - 8);
    expect(s.y).toBeGreaterThanOrEqual(64);
  });
  it('naps where it is and wakes up on input', () => {
    const s0 = initPet(base.home);
    let s = run(s0, { pointerIdle: SLEEP_AFTER + 1 }, 2);
    expect(s.mode).toBe('sleep');
    expect(Math.round(s.x)).toBe(Math.round(s0.x));
    s = run(s, { pointerIdle: 0.1 }, 0.3);
    expect(s.mode).not.toBe('sleep');
  });
  it('gets dizzy after a shake, and can be carried', () => {
    let s = initPet(base.home);
    let dizzy = false;
    for (let k = 0; k < 5; k++) { const r = petPoke(s); s = r.state; dizzy = r.dizzy; s = petStep(s, base); }
    expect(dizzy).toBe(true);
    s = petPickUp(s);
    s = petDrop(s, 100, 200);
    expect([s.x, s.y, s.mode]).toEqual([100, 200, 'hover']);
  });
});
