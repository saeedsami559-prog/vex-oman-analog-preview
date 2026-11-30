import { describe, expect, it } from 'vitest';
import { cameraName, kmBetween, nearEvents, pickMars } from './nasaLive';

describe('NASA live feeds', () => {
  it('measures distances on the globe', () => {
    expect(kmBetween([23.588, 58.383], [17.019, 54.089])).toBeGreaterThan(800); // Muscat to Salalah
    expect(kmBetween([23.588, 58.383], [17.019, 54.089])).toBeLessThan(900);
  });
  it('lists the latest position of each EONET event, newest first, once per event', () => {
    const ev = [
      { id: 'A', title: 'Wildfire in Sudan', categories: [{ id: 'wildfires', title: 'Wildfires' }], link: 'a', geometry: [{ date: '2026-11-01T00:00:00Z', type: 'Point', coordinates: [35, 12] }, { date: '2026-11-05T00:00:00Z', type: 'Point', coordinates: [35.2, 12.1] }] },
      { id: 'B', title: 'Flood in Syria 1104274', categories: [{ id: 'floods', title: 'Floods' }], link: 'b', geometry: [{ date: '2026-11-06T00:00:00Z', type: 'Polygon', coordinates: [[[39.7, 34.6], [40, 34.3]]] }] },
      { id: 'C', title: 'Wildfire in Sudan', categories: [{ id: 'wildfires', title: 'Wildfires' }], link: 'c', geometry: [{ date: '2026-10-01T00:00:00Z', type: 'Point', coordinates: [35, 12] }] },
    ];
    const r = nearEvents(ev);
    expect(r.map((x) => x.id)).toEqual(['B', 'A']);
    expect(r[1].lat).toBeCloseTo(12.1);
    expect(r[0].lon).toBeCloseTo(39.7);
    expect(r[0].title).toBe('Flood in Syria');
  });
  it('keeps ground pictures from Perseverance and names the cameras', () => {
    const img = (id: string, inst: string) => ({ imageid: id, sol: 2032, camera: { instrument: inst }, image_files: { medium: `${id}.jpg` }, date_taken_utc: '2026-11-07', link: 'l', credit: 'NASA/JPL-Caltech', sample_type: 'Full' });
    const r = pickMars([img('sky', 'SKYCAM'), img('nav', 'NAVCAM_LEFT'), img('mcz', 'MCZ_RIGHT')]);
    expect(r.map((x) => x.id)).toEqual(['nav', 'mcz']);
    expect(cameraName('MCZ_RIGHT')).toBe('Mastcam-Z');
  });
});
