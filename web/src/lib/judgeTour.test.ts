import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import ar from '../i18n/ar.json';
import { nextStep, targetsFor, TOUR, tourShare } from './judgeTour';

describe("judges' tour", () => {
  it('has every line in both languages', () => {
    for (const s of TOUR) {
      const e = (en as unknown as Record<string, Record<string, Record<string, string>>>).jt[s.id];
      const a = (ar as unknown as Record<string, Record<string, Record<string, string>>>).jt[s.id];
      expect(e.title && a.title).toBeTruthy();
      for (let i = 1; i <= s.lines; i++) { expect(e[`l${i}`]).toBeTruthy(); expect(a[`l${i}`]).toBeTruthy(); }
    }
  });
  it('walks the stops in order and stops at the end', () => {
    expect(nextStep(0)).toBe(1);
    expect(nextStep(TOUR.length - 1)).toBeNull();
    expect(TOUR.map((s) => s.route)).toContain('/scout?tab=land&lat=23.392&lon=57.425&flood=1');
  });
  it('gives every line a part of the page to frame, with the title as a last resort', () => {
    for (const s of TOUR) {
      expect(s.target.length).toBe(s.lines);
      for (let i = 0; i < s.lines; i++) expect(targetsFor(s, i).at(-1)).toBe('main h1');
    }
    expect(targetsFor(TOUR[2], 1)).toEqual(['[data-vex="decision"]', '[data-vex="drone"]', 'main h1']);
  });
  it('reports progress inside a stop', () => {
    expect(tourShare(0, 0)).toBeCloseTo(0.5 / TOUR.length);
    expect(tourShare(TOUR.length - 1, TOUR[TOUR.length - 1].lines - 1)).toBe(1);
  });
});
