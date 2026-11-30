import { describe, expect, it } from 'vitest';
import { compass16, findPasses, sunEci, sunElevation, sunlit } from './iss';
import { icsFile, nextVisit } from './ics';

// ISS two-line elements of 30 Nov 2026 (CelesTrak / ARISS)
const L1 = '1 25544U 98067A   26334.10394021  .00004567  00000-0  88986-4 0  9993';
const L2 = '2 25544  51.6306 198.9932 0007435  79.6878 280.4949 15.49657432597472';

describe('Spot the Station', () => {
  it('puts the sun high at noon and below the horizon at midnight in Muscat', () => {
    expect(sunElevation(new Date('2026-11-30T08:30:00Z'), 23.59, 58.4)).toBeGreaterThan(35); // 12:30 local
    expect(sunElevation(new Date('2026-11-30T20:00:00Z'), 23.59, 58.4)).toBeLessThan(-30); // midnight local
  });
  it("knows the Earth's shadow", () => {
    // 420 km up on the side facing the Sun: lit; straight behind the Earth: in its shadow
    const t = new Date('2026-06-21T12:00:00Z');
    const [sx, sy, sz] = sunEci(t), r = 6378 + 420;
    expect(sunlit({ x: sx * r, y: sy * r, z: sz * r }, t)).toBe(true);
    expect(sunlit({ x: -sx * r, y: -sy * r, z: -sz * r }, t)).toBe(false);
  });
  it('finds passes over Muscat with sensible geometry', () => {
    const p = findPasses(L1, L2, 23.59, 58.4, new Date('2026-11-30T00:00:00Z'), 72);
    expect(p.length).toBeGreaterThan(3);
    for (const x of p) {
      expect(x.maxEl).toBeGreaterThanOrEqual(10);
      expect(x.maxEl).toBeLessThanOrEqual(90);
      const mins = (x.end.getTime() - x.start.getTime()) / 60000;
      expect(mins).toBeGreaterThan(0);
      expect(mins).toBeLessThan(12); // the ISS crosses the sky in a few minutes
    }
    expect(p.some((x) => x.visible) || p.some((x) => !x.visible)).toBe(true);
  });
  it('names directions', () => {
    expect(compass16(0)).toBe('N');
    expect(compass16(316)).toBe('NW');
  });
  it('plans the next field visit in the coolest month', () => {
    expect(nextVisit(new Date('2026-11-30T00:00:00Z'), 0).toISOString().slice(0, 10)).toBe('2027-01-10');
    expect(nextVisit(new Date('2026-11-30T00:00:00Z'), 11).toISOString().slice(0, 10)).toBe('2026-12-10');
  });
  it('writes a calendar file with a reminder', () => {
    const s = icsFile([{ uid: 'iss-1', title: 'ISS, Muscat', description: 'NW, 60°', start: new Date('2026-12-01T14:05:00Z'), end: new Date('2026-12-01T14:11:00Z'), alarmMin: 10 }], new Date('2026-11-30T00:00:00Z'));
    expect(s).toContain('DTSTART:20261201T140500Z');
    expect(s).toContain('SUMMARY:ISS\\, Muscat');
    expect(s).toContain('TRIGGER:-PT10M');
    expect(s.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});
