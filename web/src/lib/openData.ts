/**
 * Open data: VEX Scout's 449 cells of Oman as one GeoJSON file anyone can load in QGIS, Google Earth Engine or a web
 * map: terrain, built-up share, Mars and Moon similarity and ranks, the AI second opinion, the nearest town.
 * Built in the browser from the same oman_grid.json the site uses. Tested in openData.test.ts.
 */
import type { ScoutGrid } from './scout';

export function gridGeoJson(grid: ScoutGrid, siteUrl = 'https://vex-oman-analog-preview.vercel.app/') {
  const h = grid.method.cell_deg / 2;
  const r = (v: unknown, d = 3) => (typeof v === 'number' ? Number(v.toFixed(d)) : v ?? null);
  return {
    type: 'FeatureCollection',
    name: 'oman_analog_explorer_cells',
    metadata: {
      title: 'Oman Analog Explorer: VEX Scout cells',
      generated: grid.generated,
      cells: grid.cells.length,
      cell_size_deg: grid.method.cell_deg,
      terrain: grid.method.terrain_source,
      land_cover: grid.method.landcover_source,
      climate: grid.method.climate_source,
      criteria: grid.method.criteria,
      licence: 'Derived data by Team VEX (UTAS Al Musannah), CC BY 4.0. The source datasets keep their own licences (see the Sources page).',
      cite: `Team VEX (2026). Oman Analog Explorer, VEX Scout cells. NASA Space Apps Challenge 2026. ${siteUrl}`,
      fields: 'mars_score / moon_score: terrain similarity 0-1 to the best Mars / Moon target; *_rank: 1 = most similar of all cells; ai_*_p: AI second opinion (0-100); safe_pct: share of ground under 10° slope.',
    },
    features: grid.cells.map((c) => ({
      type: 'Feature',
      id: c.id,
      geometry: { type: 'Polygon', coordinates: [[[c.lon - h, c.lat - h], [c.lon + h, c.lat - h], [c.lon + h, c.lat + h], [c.lon - h, c.lat + h], [c.lon - h, c.lat - h]]] },
      properties: {
        id: c.id, lat: c.lat, lon: c.lon,
        governorate: c.place?.gov_en ?? null, nearest_town: c.place?.town_en ?? null,
        slope_deg: r(c.slope_deg, 2), roughness_m: r(c.roughness_m, 1), relief_m: r(c.relief_m, 1), elev_mean_m: r(c.elev_mean, 0),
        built_pct: r(c.built_pct, 2), safe_pct: r(c.safe_pct, 1),
        mars_score: r(c.mars_score), mars_best_target: c.mars_best ?? null, mars_rank: c.mars_rank ?? null,
        moon_score: r(c.moon_score), moon_rank: c.moon_rank ?? null,
        ai_mars_p: r(c.ai?.mars?.p, 1), ai_moon_p: r(c.ai?.moon?.p, 1),
        scout_link: `${siteUrl}#/scout?cell=${c.id}`,
      },
    })),
  };
}
