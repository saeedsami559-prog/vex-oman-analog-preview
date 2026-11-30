import { describe, expect, it } from 'vitest';
import { applyEvent, doneCount, emptyState, MISSIONS } from './missions';
import { buildNotices, moonPhase } from './notices';

describe('missions', () => {
  it('completes a mission once, on the right event only', () => {
    let s = emptyState();
    let r = applyEvent(s, { type: 'scan', body: 'moon', verdict: 'conditional' });
    expect(r.completed).toEqual([]);
    r = applyEvent(r.state, { type: 'scan', body: 'moon', verdict: 'go' }, 5);
    expect(r.completed).toEqual(['moonGo']);
    expect(r.state.done.moonGo).toBe(5);
    r = applyEvent(r.state, { type: 'scan', body: 'moon', verdict: 'go' });
    expect(r.completed).toEqual([]);
    s = r.state;
    expect(doneCount(s)).toBe(1);
  });
  it('counts distinct sites', () => {
    let s = emptyState();
    for (const id of ['a', 'a', 'b']) s = applyEvent(s, { type: 'site', id }).state;
    expect(s.progress.sites).toBe(2);
    const r = applyEvent(s, { type: 'site', id: 'c' });
    expect(r.completed).toEqual(['sites']);
  });
  it('rewards the plot verdicts and a tower that sees half the buildings', () => {
    expect(applyEvent(emptyState(), { type: 'land', verdict: 'wadi' }).completed).toEqual(['wadiPlot']);
    expect(applyEvent(emptyState(), { type: 'land', verdict: 'great' }).completed).toEqual(['goodPlot']);
    expect(applyEvent(emptyState(), { type: 'tower', bldPct: 49 }).completed).toEqual([]);
    expect(applyEvent(emptyState(), { type: 'tower', bldPct: 50 }).completed).toEqual(['tower']);
    expect(applyEvent(emptyState(), { type: 'challenge', won: false }).completed).toEqual([]);
    expect(applyEvent(emptyState(), { type: 'challenge', won: true }).completed).toEqual(['beatVex']);
    expect(applyEvent(emptyState(), { type: 'flood' }).completed).toEqual(['floodSim']);
    expect(applyEvent(emptyState(), { type: 'game', score: 7 }).completed).toEqual([]);
    expect(applyEvent(emptyState(), { type: 'game', score: 8 }).completed).toEqual(['analogEye']);
    expect(applyEvent(emptyState(), { type: 'moonjump' }).completed).toEqual(['moonJump']);
    expect(MISSIONS.length).toBe(12);
  });
});

describe('notices', () => {
  it('finds the Moon phase', () => {
    expect(moonPhase(new Date(Date.UTC(2000, 0, 6, 18, 14))).key).toBe('new');
    const full = moonPhase(new Date(Date.UTC(2000, 0, 21, 4, 40))); // full moon of 21 Jan 2000
    expect(full.key).toBe('full');
    expect(full.illum).toBeGreaterThan(0.98);
  });
  it('builds notices with their sources', () => {
    const n = buildNotices(new Date(Date.UTC(2026, 6, 1)), { climate: [{ id: 'a', name: 'A', t2m: Array(12).fill(20) }, { id: 'b', name: 'B', t2m: Array(12).fill(35) }], flights: 2, missionsDone: 1, missionsTotal: 8 });
    expect(n.map((x) => x.id)).toEqual(['mars', 'moon', 'season', 'missions', 'flights']);
    expect(n.every((x) => x.source.startsWith('notice.'))).toBe(true);
    expect(n[2].key).toBe('notice.seasonHot');
    expect(n[2].vars).toMatchObject({ cool: 'A', ct: 20, hot: 'B', ht: 35 });
  });
});
