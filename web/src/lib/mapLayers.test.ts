import { describe, expect, it } from 'vitest';
import { hazardColor, layerPixels, probeAt, roughness } from './mapLayers';

const n = 4;
const flat = { heights: new Float32Array(n * n).fill(100), slope: new Float32Array(n * n), n, res: 217 };

describe('map layers', () => {
  it('draws nothing over the satellite base', () => {
    expect(layerPixels('satellite', flat)).toBeNull();
  });
  it('colours slope by the same classes as VEX Scout', () => {
    const slope = new Float32Array(n * n); slope[1] = 15; slope[2] = 30;
    const p = layerPixels('slope', { ...flat, slope })!;
    expect([p[0], p[1], p[2]]).toEqual([69, 171, 94]); // green: < 10°
    expect(p[4]).toBeGreaterThan(200); // yellow: 10-25°
    expect(p[8]).toBeGreaterThan(200); expect(p[9]).toBeLessThan(100); // red: > 25°
  });
  it('marks wadi channels purple and the sea blue on the hazard layer', () => {
    const water = new Uint8Array(n * n); water[0] = 30; water[1] = 90;
    const p = layerPixels('hazard', { ...flat, layers: { cover: new Uint8Array(n * n), water } })!;
    expect([p[0], p[1], p[2]]).toEqual([158, 82, 235]);
    expect(p[6]).toBeGreaterThan(p[4]);
    expect(p[10]).toBeGreaterThan(p[8]); // flat dry ground: blue-ish safest
  });
  it('needs the land-cover layer for ground cover', () => {
    expect(layerPixels('cover', flat)).toBeNull();
  });
  it('measures roughness as the height range around a pixel', () => {
    const h = new Float32Array(n * n); h[5] = 50;
    expect(roughness(h, n, 217)[0]).toBe(50);
    expect(roughness(h, n, 217)[15]).toBe(0);
    expect(hazardColor(1)[0]).toBeCloseTo(0.92);
  });
});

describe('point probe', () => {
  it('reads height, slope, hazard level, cover and water at a pixel', () => {
    const cover = new Uint8Array(n * n).fill(60), water = new Uint8Array(n * n); water[5] = 40;
    const p = probeAt({ ...flat, layers: { cover, water } }, 1, 1)!;
    expect(p).toMatchObject({ elev: 100, slope: 0, level: 'safest', cover: 60, water: 40 });
    const steep = new Float32Array(n * n).fill(30);
    expect(probeAt({ ...flat, slope: steep }, 0, 0)!.level).toBe('hazard');
    expect(probeAt(flat, 9, 0)).toBeNull();
  });
});
