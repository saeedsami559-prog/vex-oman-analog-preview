/**
 * The crew card: the site's "sign in", inspired by Team VEX's Smart Plant Pot accounts, but with no server.
 * A visitor joins the crew with a call sign (a nickname), a role and a destination; the card lives only in
 * this browser. Ranks rise with missions, and finished missions unlock accessories for VEX (as Sprout's Minty
 * unlocks accessories with badges). A crew code moves the card to another device without any account.
 */
export type Role = 'explorer' | 'engineer' | 'scientist' | 'landowner';
export type Destination = 'moon' | 'mars';
export type Accessory = 'none' | 'helmet' | 'flag' | 'star' | 'gold';

export interface Crew { v: 1; callSign: string; role: Role; dest: Destination; accessory: Accessory; joined: number }

export const ROLES: Role[] = ['explorer', 'engineer', 'scientist', 'landowner'];
export const ACCESSORIES: { id: Accessory; need: number }[] = [
  { id: 'none', need: 0 }, { id: 'helmet', need: 1 }, { id: 'flag', need: 3 }, { id: 'star', need: 5 }, { id: 'gold', need: 8 },
];
export const RANKS: { id: 'cadet' | 'pilot' | 'commander' | 'director'; need: number }[] = [
  { id: 'cadet', need: 0 }, { id: 'pilot', need: 2 }, { id: 'commander', need: 4 }, { id: 'director', need: 7 },
];

export const rankOf = (done: number) => [...RANKS].reverse().find((r) => done >= r.need)!.id;
export const unlocked = (a: Accessory, done: number) => done >= (ACCESSORIES.find((x) => x.id === a)?.need ?? Infinity);

/** A call sign: 2-20 letters (any script), digits, spaces, dots or dashes. Returns the cleaned text or null. */
export function cleanCallSign(s: string): string | null {
  const c = s.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (c.length < 2 || c.length > 20) return null;
  return /^[\p{L}\p{M}\p{N} .\-_]+$/u.test(c) ? c : null;
}

export function makeCrew(callSign: string, role: Role, dest: Destination, now = Date.now()): Crew | null {
  const c = cleanCallSign(callSign);
  if (!c || !ROLES.includes(role) || (dest !== 'moon' && dest !== 'mars')) return null;
  return { v: 1, callSign: c, role, dest, accessory: 'none', joined: now };
}

function valid(x: unknown): x is Crew {
  const c = x as Crew;
  return !!c && c.v === 1 && !!cleanCallSign(String(c.callSign)) && ROLES.includes(c.role) && (c.dest === 'moon' || c.dest === 'mars')
    && ACCESSORIES.some((a) => a.id === c.accessory) && Number.isFinite(c.joined);
}

/** The crew code: the card (and mission progress) as base64 text, to paste on another device. */
export function toCode(c: Crew, missions?: unknown): string {
  const json = JSON.stringify({ c, m: missions ?? null });
  return 'VEX1-' + btoa(String.fromCharCode(...new TextEncoder().encode(json)));
}
export function fromCode(code: string): { crew: Crew; missions: unknown } | null {
  try {
    const raw = code.trim().replace(/^VEX1-/, '');
    const json = new TextDecoder().decode(Uint8Array.from(atob(raw), (ch) => ch.charCodeAt(0)));
    const d = JSON.parse(json);
    return valid(d.c) ? { crew: d.c, missions: d.m } : null;
  } catch {
    return null;
  }
}

const KEY = 'vex-crew';
export function loadCrew(): Crew | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return valid(c) ? c : null;
  } catch {
    return null;
  }
}
export function saveCrew(c: Crew | null) {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c));
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable: the card lasts for this visit */ }
  window.dispatchEvent(new Event('vex-crew'));
}
