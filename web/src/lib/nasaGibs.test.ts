import { describe, expect, it } from 'vitest';
import { isoDay, LAYERS, lastRain, rateFromRgba, tileOf, tileUrl } from './nasaGibs';

describe('NASA GIBS', () => {
  it('builds the WMTS tile URL with the layer, day and tile matrix set', () => {
    expect(tileUrl(LAYERS.today, '2026-11-29')).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/2026-11-29/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg');
  });
  it('counts days back in UTC', () => {
    expect(isoDay(1, new Date('2026-03-01T02:00:00Z'))).toBe('2026-02-28');
  });
  it('finds the tile of Muscat', () => {
    expect(tileOf(23.59, 58.42, 11)).toMatchObject({ x: 1356, y: 885 });
  });
  it('reads IMERG colours as rain rates', () => {
    expect(rateFromRgba(0, 118, 78, 255)).toBeCloseTo(0.1); // lowest class
    expect(rateFromRgba(195, 228, 0, 255)).toBe(1);
    expect(rateFromRgba(0, 0, 0, 0)).toBe(0); // transparent: no rain
    expect(rateFromRgba(255, 255, 255, 255)).toBe(0); // not an IMERG colour
  });
  it('finds the most recent rainy day', async () => {
    const wet = new Uint8ClampedArray([0, 0, 0, 0, 195, 228, 0, 255]);
    const dry = new Uint8ClampedArray([0, 0, 0, 0]);
    const r = await lastRain(23.4, 57.4, async (day) => (day === '2026-11-26' ? wet : dry), 10, new Date('2026-11-30T10:00:00Z'));
    expect(r).toEqual({ day: '2026-11-26', daysAgo: 4, mmh: 1 });
    expect(await lastRain(23.4, 57.4, async () => dry, 5)).toBeNull();
  });
});
