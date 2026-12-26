import { earthMarsDistanceKm, earthMoonDistanceKm, LIGHT_KM_S } from './orbits';

/**
 * Mission-control delay for the drone view: commands sent from "Earth" reach the drone only after the
 * one-way light time to Mars or the Moon (today's distance from orbits.ts), optionally compressed so a
 * demo does not take 20 minutes. The real delay is always shown beside the compressed one.
 * Off by default; flying, autopilot, scan and the tour are untouched when it is off. Tested with a fake
 * clock in commsDelay.test.ts.
 */
export type LinkBody = 'mars' | 'moon';
export type Cmd = 'takeOff' | 'land' | 'returnHome' | 'photo' | 'alt60' | 'alt120' | 'hover';

export function oneWayDelayS(body: LinkBody, date: Date): number {
  const km = body === 'mars' ? earthMarsDistanceKm(date) : earthMoonDistanceKm(date);
  return km / LIGHT_KM_S;
}

export const COMPRESSIONS: Record<LinkBody, number[]> = { mars: [1, 10, 60, 600], moon: [1] };

export interface Pending { id: number; cmd: Cmd; sentAt: number; arriveAt: number }
export interface Done { id: number; cmd: Cmd; arrivedAt: number; confirmAt: number }

/** A queue of commands in flight. All times in ms from the clock passed in, so tests use a fake one. */
export class CommandLink {
  private next = 1;
  pending: Pending[] = [];
  done: Done[] = [];
  constructor(private exec: (c: Cmd) => void, public delayS: number, public compression = 1) {}

  /** Wall-clock milliseconds a message takes, after compression. */
  get delayMs(): number { return (this.delayS * 1000) / Math.max(1, this.compression); }

  send(cmd: Cmd, now: number): Pending {
    const p = { id: this.next++, cmd, sentAt: now, arriveAt: now + this.delayMs };
    this.pending.push(p);
    return p;
  }

  /** Runs every command whose signal has arrived, in the order sent. Returns the ones run now. */
  tick(now: number): Pending[] {
    const ready = this.pending.filter((p) => p.arriveAt <= now).sort((a, b) => a.arriveAt - b.arriveAt || a.id - b.id);
    if (!ready.length) return [];
    this.pending = this.pending.filter((p) => p.arriveAt > now);
    for (const p of ready) {
      this.exec(p.cmd);
      // the drone's confirmation needs the same time to come back
      this.done.unshift({ id: p.id, cmd: p.cmd, arrivedAt: p.arriveAt, confirmAt: p.arriveAt + this.delayMs });
    }
    this.done = this.done.slice(0, 8);
    return ready;
  }

  /** Switching the delay off: commands still in flight are dropped, never run. Returns how many. */
  cancelAll(): number {
    const n = this.pending.length;
    this.pending = [];
    return n;
  }
}

/** 754.3 s -> "12 min 34 s"; 1.28 s -> "1.3 s". Units are translated by the caller. */
export function splitDuration(s: number): { min: number; sec: number } {
  if (s < 60) return { min: 0, sec: Math.round(s * 10) / 10 };
  return { min: Math.floor(s / 60), sec: Math.round(s % 60) };
}
