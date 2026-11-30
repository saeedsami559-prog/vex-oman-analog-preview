import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gridGeoJson } from './openData';
import type { ScoutGrid } from './scout';

describe('open data', () => {
  it('writes every Scout cell as a closed GeoJSON square with its scores', () => {
    const grid = JSON.parse(readFileSync(new URL('../../public/data/oman_grid.json', import.meta.url), 'utf8')) as ScoutGrid;
    const g = gridGeoJson(grid);
    expect(g.features).toHaveLength(grid.cells.length);
    const f = g.features[0];
    const ring = f.geometry.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(ring[2][0] - ring[0][0]).toBeCloseTo(grid.method.cell_deg);
    expect(f.properties.mars_rank).toBeGreaterThan(0);
    expect(g.metadata.licence).toContain('CC BY 4.0');
  });
});
