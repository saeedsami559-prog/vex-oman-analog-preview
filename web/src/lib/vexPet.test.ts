import { describe, expect, it } from 'vitest';
import { besidePointer, initPet, petDrop, petPickUp, petPoke, petStep, petTravel, SLEEP_AFTER, type PetInput, type PetState } from './vexPet';

const base: PetInput = { dt: 1 / 30, w: 1200, h: 800, size: 64, pointer: null, pointerIdle: 5, home: { x: 1120, y: 720 }, coarse: false };
const run = (s: PetState, input: Partial<PetInput>, seconds: number) => {
  let x = s;
  for (let k = 0; k < seconds * 30; k++) x = petStep(x, { ...base, ...input });
  return x;
};

describe('VEX pet', () => {
  it('follows the pointer and stops beside it, not on it', () => {
    const p = { x: 300, y: 400 };
    const s = run(initPet(base.home), { pointer: p, pointerIdle: 0.2 }, 4);
    const spot = besidePointer(p, base);
    expect(Math.hypot(s.x - spot.x, s.y - spot.y)).toBeLessThan(10);
    // the cursor is outside the drone's box
    expect(p.x < s.x || p.x > s.x + 64 || p.y < s.y || p.y > s.y + 64).toBe(true);
  });
  it('falls asleep without input and wakes up when you move', () => {
    let s = run(initPet(base.home), { pointerIdle: SLEEP_AFTER + 1 }, 1);
    expect(s.mode).toBe('sleep');
    // it drifts to the nearest side edge to nap, out of the content's way
    const napped = run(s, { pointerIdle: SLEEP_AFTER + 30 }, 20);
    expect(napped.x === 8 || napped.x === 1200 - 64 - 8).toBe(true);
    s = run(s, { pointerIdle: 0.1, pointer: { x: 600, y: 400 } }, 0.2);
    expect(s.mode).not.toBe('sleep');
  });
  it('wanders on its own and stays on screen', () => {
    const s0 = initPet(base.home);
    const modes = new Set<string>();
    let s = s0;
    for (let k = 0; k < 30 * 60; k++) {
      s = petStep(s, base);
      modes.add(s.mode);
      expect(s.x).toBeGreaterThanOrEqual(8);
      expect(s.x).toBeLessThanOrEqual(1200 - 64 - 8);
      expect(s.y).toBeLessThanOrEqual(800 - 64 - 8);
    }
    expect(modes.has('wander')).toBe(true);
  });
  it('flies out on a page change and back in', () => {
    let s = petTravel(run(initPet(base.home), {}, 0.5), 1200);
    expect(s.mode).toBe('travelOut');
    const seen = new Set<string>();
    for (let k = 0; k < 30 * 4; k++) { s = petStep(s, base); seen.add(s.mode); }
    expect(seen.has('travelIn')).toBe(true);
    expect(s.x).toBeGreaterThan(0);
  });
  it('gets dizzy after five quick pokes, and can be carried', () => {
    let s = initPet(base.home);
    let dizzy = false;
    for (let k = 0; k < 5; k++) { const r = petPoke(s); s = r.state; dizzy = r.dizzy; s = petStep(s, base); }
    expect(dizzy).toBe(true);
    expect(s.mode).toBe('dizzy');
    s = petPickUp(s);
    expect(petStep(s, base)).toEqual({ ...s, t: s.t + base.dt, clock: s.clock + base.dt });
    s = petDrop(s, 100, 200);
    expect([s.x, s.y, s.mode]).toEqual([100, 200, 'hover']);
  });
  it('does not chase on touch screens', () => {
    const s = run(initPet(base.home), { coarse: true, pointer: { x: 100, y: 100 }, pointerIdle: 0.1 }, 2);
    expect(s.mode).not.toBe('chase');
  });
});
