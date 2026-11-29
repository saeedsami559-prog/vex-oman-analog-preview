import { describe, expect, it } from 'vitest';
import { lineMs, narrateLand } from './narrate';

describe('narrateLand', () => {
  it('opens with the verdict, puts problems first and sums up the good news', () => {
    const lines = narrateLand({
      verdict: 'V', where: 'W', scoreLine: 'S', okIntro: 'Fine:', outro: 'O', scan: 'D',
      checks: [
        { key: 'flood', level: 'ok', label: 'Floods:', text: 'dry' },
        { key: 'slope', level: 'warn', label: 'Slope:', text: 'sloping' },
        { key: 'access', level: 'bad', label: 'Road:', text: 'far' },
        { key: 'heat', level: 'ok', label: 'Heat:', text: 'normal' },
      ],
    });
    expect(lines.map((l) => l.target ?? '-')).toEqual(['verdict', 'map', 'score', 'check-access', 'check-slope', 'check-flood', 'drone', '-']);
    expect(lines[5].text).toBe('Fine: Floods, Heat.');
    expect(lines[3].text).toBe('Road: far');
  });
  it('gives time to read', () => {
    expect(lineMs('hi')).toBe(3500);
    expect(lineMs('x'.repeat(500))).toBe(11000);
  });
});
