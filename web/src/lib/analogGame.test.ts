import { describe, expect, it } from 'vitest';
import { eqTile, imageOf, makeGame, mercTile, PLACES } from './analogGame';

describe('Earth, Mars or the Moon?', () => {
  it('finds the right tiles', () => {
    expect(mercTile(23.59, 58.42, 11)).toEqual({ x: 1356, y: 885 });
    expect(eqTile(18.44, 77.45, 7)).toEqual({ col: Math.floor((77.45 + 180) / (180 / 128)), row: Math.floor((90 - 18.44) / (180 / 128)) });
    expect(eqTile(90, -180, 0)).toEqual({ col: 0, row: 0 });
  });
  it('uses NASA imagery for every body', () => {
    expect(imageOf(PLACES.find((p) => p.body === 'earth')!).url).toContain('gibs.earthdata.nasa.gov');
    expect(imageOf(PLACES.find((p) => p.body === 'mars')!).url).toContain('trek.nasa.gov/tiles/Mars');
    expect(imageOf(PLACES.find((p) => p.body === 'moon')!).url).toContain('trek.nasa.gov/tiles/Moon');
  });
  it('deals different places, the same game for the same seed', () => {
    const g = makeGame(10, 42);
    expect(new Set(g.map((p) => p.id)).size).toBe(10);
    expect(makeGame(10, 42).map((p) => p.id)).toEqual(g.map((p) => p.id));
    expect(new Set(PLACES.map((p) => p.body))).toEqual(new Set(['earth', 'mars', 'moon']));
  });
});
