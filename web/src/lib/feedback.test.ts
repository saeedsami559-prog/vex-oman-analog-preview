import { describe, expect, it } from 'vitest';
import { rate, summary, type Feedback } from './feedback';

const f = (q: string, vote: 'up' | 'down', reason?: Feedback['reason'], source = 'gemini'): Feedback => ({ at: '2026-11-30', q, a: `a-${q}`, vote, reason, page: 'home', source });

describe('VEX answer ratings', () => {
  it('keeps one vote per answer, the latest', () => {
    let l = rate([], f('q1', 'up'));
    l = rate(l, f('q1', 'down', 'wrong'));
    expect(l).toHaveLength(1);
    expect(l[0].vote).toBe('down');
  });
  it('sums up votes, reasons and sources', () => {
    const s = summary([f('a', 'up'), f('b', 'down', 'unclear'), f('c', 'down', 'unclear', 'builtin'), f('d', 'up', undefined, 'builtin')]);
    expect(s).toMatchObject({ total: 4, up: 2, down: 2, pct: 50, reasons: { unclear: 2 } });
    expect(s.bySource.builtin).toEqual({ up: 1, down: 1 });
    expect(summary([]).pct).toBeNull();
  });
});
