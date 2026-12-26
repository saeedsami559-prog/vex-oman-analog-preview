import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandLink, oneWayDelayS, splitDuration, type Cmd } from './commsDelay';

describe('mission-control delay', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-26T12:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('one-way light time is in the real range for Mars (3–22 min) and the Moon (~1.2–1.4 s)', () => {
    const m = oneWayDelayS('mars', new Date()), l = oneWayDelayS('moon', new Date());
    expect(m).toBeGreaterThan(182); expect(m).toBeLessThan(1340);
    expect(l).toBeGreaterThan(1.18); expect(l).toBeLessThan(1.37);
  });

  it('runs a command only after the delay, in order, with the confirmation one more delay later', () => {
    const ran: Cmd[] = [];
    const link = new CommandLink((c) => ran.push(c), 600, 60); // 10 min real, ×60 -> 10 s
    expect(link.delayMs).toBe(10_000);
    const t0 = Date.now();
    link.send('takeOff', t0);
    vi.advanceTimersByTime(4000);
    link.send('alt120', Date.now());
    vi.advanceTimersByTime(5999);
    expect(link.tick(Date.now())).toEqual([]);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(link.tick(Date.now()).map((p) => p.cmd)).toEqual(['takeOff']);
    expect(link.done[0].confirmAt - t0).toBe(20_000);
    vi.advanceTimersByTime(4000);
    link.tick(Date.now());
    expect(ran).toEqual(['takeOff', 'alt120']);
    expect(link.pending).toEqual([]);
  });

  it('switching it off mid-flight drops what is still on its way', () => {
    const ran: Cmd[] = [];
    const link = new CommandLink((c) => ran.push(c), 1.3, 1);
    link.send('land', Date.now());
    link.send('photo', Date.now());
    vi.advanceTimersByTime(500);
    expect(link.cancelAll()).toBe(2);
    vi.advanceTimersByTime(5000);
    expect(link.tick(Date.now())).toEqual([]);
    expect(ran).toEqual([]);
  });

  it('formats durations', () => {
    expect(splitDuration(754.3)).toEqual({ min: 12, sec: 34 });
    expect(splitDuration(1.28)).toEqual({ min: 0, sec: 1.3 });
  });
});
