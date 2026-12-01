import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_START, loadStart, nearestCell, saveStart } from './scoutStart';

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as Storage;
});

describe('VEX Scout start point', () => {
  it('starts in Muscat by default', () => expect(loadStart()).toEqual({ lat: 23.5752, lon: 58.3633 }));
  it('keeps a new start in Oman, and forgets it on reset', () => {
    saveStart({ lat: 22.93, lon: 57.53, name: 'Nizwa' });
    expect(loadStart()).toEqual({ lat: 22.93, lon: 57.53, name: 'Nizwa' });
    saveStart({ lat: 40, lon: 10 }); // outside Oman: not kept
    expect(loadStart()).toEqual(DEFAULT_START);
    saveStart({ lat: 22.93, lon: 57.53 });
    saveStart(null);
    expect(loadStart()).toEqual(DEFAULT_START);
  });
  it('finds the nearest square', () => {
    const cells = [{ id: 'a', lat: 23.625, lon: 58.375 }, { id: 'b', lat: 22.875, lon: 57.625 }];
    expect(nearestCell(cells, 23.5752, 58.3633).cell?.id).toBe('a');
  });
});
