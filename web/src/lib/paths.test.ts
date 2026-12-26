import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PATHS } from './paths';

describe('home paths', () => {
  it('three paths, at most three steps each, every step to a real route, with EN and AR text', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8')).hp;
    const ar = JSON.parse(readFileSync('src/i18n/ar.json', 'utf8')).hp;
    expect(PATHS.map((p) => p.id)).toEqual(['judge', 'company', 'school']);
    for (const p of PATHS) {
      expect(p.steps.length).toBeLessThanOrEqual(3);
      expect(en[p.id] && ar[p.id]).toBeTruthy();
      for (const s of p.steps) {
        const route = s.to.split(/[/?]/)[1];
        expect(app).toContain(`path="${route}"`);
        expect(en[s.key] && ar[s.key]).toBeTruthy();
      }
    }
  });
});
