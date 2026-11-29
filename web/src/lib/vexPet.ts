/**
 * VEX as a little screen pet: a pure behaviour engine (tested in vexPet.test.ts), drawn by VexBuddy.
 *
 * The idea is the old desktop pet that chases your mouse, but VEX is a drone and has its own habits:
 *  - follows the pointer and hovers beside it (never on top of it), then gets bored and wanders;
 *  - wanders along the edges of the screen, looking around;
 *  - falls asleep (rotors slow, "Zzz") when nobody moves for a while, and wakes up when you do;
 *  - flies out of the screen when you change page and flies back in on the new page;
 *  - can be picked up and dropped; poked too often, it gets dizzy.
 * Positions are the drone's top-left corner in CSS pixels of the viewport.
 */
export type PetMode = 'hover' | 'wander' | 'chase' | 'sleep' | 'travelOut' | 'travelIn' | 'drag' | 'dizzy' | 'home';

export interface PetState {
  x: number; y: number; vx: number; vy: number;
  mode: PetMode;
  t: number; // seconds spent in this mode
  target: { x: number; y: number } | null;
  facing: 1 | -1;
  pokes: number[]; // times (s) of recent pokes
  clock: number; // seconds since start
  nextWander: number; // clock time of the next wander
  seed: number;
}

export interface PetInput {
  dt: number; // seconds since the last step
  w: number; h: number; // viewport size
  size: number; // drone size (px)
  pointer: { x: number; y: number } | null; // last pointer position (fine pointers only)
  pointerIdle: number; // seconds since the pointer or keyboard last moved
  home: { x: number; y: number }; // the dock corner
  coarse: boolean; // touch screen: no chasing, wander along the bottom only
}

export const SLEEP_AFTER = 25; // seconds without input
const CHASE_SPEED = 320, WANDER_SPEED = 120, TRAVEL_SPEED = 900;

export function initPet(home: { x: number; y: number }, seed = 7): PetState {
  return { x: home.x, y: home.y, vx: 0, vy: 0, mode: 'home', t: 0, target: null, facing: 1, pokes: [], clock: 0, nextWander: 8, seed };
}

/** Deterministic random 0..1 from the state's seed (so tests are repeatable). */
function rnd(s: PetState): number {
  s.seed = (s.seed * 16807) % 2147483647;
  return s.seed / 2147483647;
}

const clampX = (x: number, i: PetInput) => Math.min(i.w - i.size - 8, Math.max(8, x));
const clampY = (y: number, i: PetInput) => Math.min(i.h - i.size - 8, Math.max(64, y));

/** A spot beside the pointer, on the side away from the screen edge, so VEX never sits on the cursor. */
export function besidePointer(p: { x: number; y: number }, i: PetInput): { x: number; y: number } {
  const side = p.x > i.w - i.size * 2.5 ? -1 : 1;
  return { x: clampX(p.x + side * (i.size * 0.9) - (side < 0 ? i.size : 0), i), y: clampY(p.y - i.size * 0.9, i) };
}

/** A random spot near the edges (bottom band or the side bands), where content is thinnest. */
function wanderSpot(s: PetState, i: PetInput): { x: number; y: number } {
  if (i.coarse) return { x: clampX(rnd(s) * i.w, i), y: clampY(i.h - i.size - 12 - rnd(s) * 30, i) };
  const r = rnd(s);
  if (r < 0.5) return { x: clampX(rnd(s) * i.w, i), y: clampY(i.h - i.size - 14 - rnd(s) * 60, i) };
  const left = r < 0.75;
  return { x: clampX(left ? 10 + rnd(s) * 50 : i.w - i.size - 10 - rnd(s) * 50, i), y: clampY(i.h * (0.3 + rnd(s) * 0.6), i) };
}

/** Where to nap: the nearest side edge at the same height, out of the way of the content. */
export const napSpot = (s: PetState, i: PetInput) => ({ x: s.x + i.size / 2 < i.w / 2 ? 8 : i.w - i.size - 8, y: clampY(s.y, i) });

const go = (s: PetState, mode: PetMode, target: { x: number; y: number } | null = s.target): PetState => ({ ...s, mode, t: 0, target });

/** One step of behaviour and motion. */
export function petStep(prev: PetState, i: PetInput): PetState {
  let s: PetState = { ...prev, pokes: prev.pokes, t: prev.t + i.dt, clock: prev.clock + i.dt };
  const idle = i.pointerIdle;

  // ---- decide
  switch (s.mode) {
    case 'drag':
      return s; // the page moves it
    case 'dizzy':
      if (s.t > 2.6) s = go(s, 'hover', null);
      break;
    case 'travelOut':
      if (s.x > i.w + 10 || s.x < -i.size - 10) {
        s = { ...go(s, 'travelIn', wanderSpot(s, i)), x: -i.size - 4, y: clampY(i.h * 0.6, i) };
      }
      break;
    case 'travelIn':
    case 'home':
    case 'wander':
    case 'chase':
      if (s.target && Math.hypot(s.target.x - s.x, s.target.y - s.y) < 6) s = go(s, 'hover', null);
      break;
    case 'sleep':
      if (idle < 0.5) s = { ...go(s, 'hover', null), nextWander: s.clock + 3 };
      break;
    case 'hover':
      break;
  }
  if (s.mode !== 'sleep' && s.mode !== 'travelOut' && s.mode !== 'travelIn' && s.mode !== 'dizzy') {
    if (idle > SLEEP_AFTER) s = go(s, 'sleep', napSpot(s, i));
    else if (!i.coarse && i.pointer && idle < 1.2 && s.mode !== 'chase') {
      const spot = besidePointer(i.pointer, i);
      if (Math.hypot(spot.x - s.x, spot.y - s.y) > i.size * 2.2) s = go(s, 'chase', spot);
    } else if (s.mode === 'chase' && i.pointer && idle < 1.2) {
      s = { ...s, target: besidePointer(i.pointer, i) };
    } else if ((s.mode === 'hover' || s.mode === 'home') && s.clock > s.nextWander) {
      s = { ...go(s, 'wander', wanderSpot(s, i)), nextWander: s.clock + 7 + rnd(s) * 8 };
    }
  }

  // ---- move
  const speed = s.mode === 'chase' ? CHASE_SPEED : s.mode === 'travelOut' || s.mode === 'travelIn' ? TRAVEL_SPEED : s.mode === 'sleep' ? 70 : WANDER_SPEED;
  let { vx, vy } = s;
  if (s.mode === 'travelOut') {
    vx = TRAVEL_SPEED * s.facing; vy = -60;
  } else if (s.target && s.mode !== 'dizzy') {
    const dx = s.target.x - s.x, dy = s.target.y - s.y, d = Math.hypot(dx, dy) || 1;
    const want = Math.min(speed, d * 3); // ease in on arrival
    vx += ((dx / d) * want - vx) * Math.min(1, i.dt * 6);
    vy += ((dy / d) * want - vy) * Math.min(1, i.dt * 6);
  } else {
    vx *= Math.max(0, 1 - i.dt * 5); vy *= Math.max(0, 1 - i.dt * 5);
  }
  const x = s.x + vx * i.dt, y = s.y + vy * i.dt;
  const facing: 1 | -1 = Math.abs(vx) > 20 ? (vx > 0 ? 1 : -1) : s.facing;
  const inside = s.mode === 'travelOut' || s.mode === 'travelIn';
  return { ...s, vx, vy, x: inside ? x : clampX(x, i), y: inside ? y : clampY(y, i), facing };
}

/** The page changed: fly out of the screen (on the side VEX is facing), to come back on the new page. */
export const petTravel = (s: PetState, w: number): PetState => ({ ...go(s, 'travelOut', null), facing: s.x > w / 2 ? 1 : -1 });

/** A poke (a click that is not a drag). Five within three seconds make VEX dizzy. */
export function petPoke(s: PetState): { state: PetState; dizzy: boolean } {
  const pokes = [...s.pokes.filter((t) => s.clock - t < 3), s.clock];
  if (pokes.length >= 5) return { state: { ...go(s, 'dizzy', null), pokes: [] }, dizzy: true };
  return { state: { ...s, pokes }, dizzy: false };
}

export const petPickUp = (s: PetState): PetState => go(s, 'drag', null);
export const petDrop = (s: PetState, x: number, y: number): PetState => ({ ...go(s, 'hover', null), x, y, vx: 0, vy: 0, nextWander: s.clock + 10 });
export const petHome = (s: PetState, home: { x: number; y: number }): PetState => go(s, 'home', home);
