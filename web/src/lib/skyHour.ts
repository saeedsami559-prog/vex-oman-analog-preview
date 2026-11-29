/**
 * Sky colour by hour, as in Team VEX's Smart Plant Pot scene: a keyframe table from night through dawn,
 * noon and sunset back to night, blended linearly. Used for the drone's sky, fog and light tint.
 */
export type Rgb = [number, number, number];
export interface SkyKey { h: number; top: Rgb; hz: Rgb; light: Rgb; night: number }
export interface Sky { top: Rgb; mid: Rgb; hz: Rgb; light: Rgb; night: number }

// colours 0..255; `light` multiplies the scene (white = noon light), `night` 0..1 drives stars and fireflies
export const SKY_KEYS: SkyKey[] = [
  { h: 0, top: [6, 9, 22], hz: [22, 30, 54], light: [70, 82, 120], night: 1 },
  { h: 5, top: [14, 20, 46], hz: [52, 58, 92], light: [92, 100, 140], night: 0.9 },
  { h: 6, top: [58, 82, 140], hz: [244, 170, 120], light: [236, 178, 140], night: 0.25 },
  { h: 8, top: [62, 118, 196], hz: [204, 222, 238], light: [255, 238, 220], night: 0 },
  { h: 12, top: [47, 108, 179], hz: [201, 220, 238], light: [255, 255, 255], night: 0 },
  { h: 16, top: [56, 112, 186], hz: [214, 224, 232], light: [255, 246, 232], night: 0 },
  { h: 17.6, top: [76, 96, 168], hz: [250, 176, 106], light: [255, 196, 150], night: 0.05 },
  { h: 18.6, top: [36, 40, 92], hz: [190, 96, 90], light: [150, 120, 150], night: 0.55 },
  { h: 20, top: [10, 14, 34], hz: [30, 36, 66], light: [78, 88, 128], night: 1 },
  { h: 24, top: [6, 9, 22], hz: [22, 30, 54], light: [70, 82, 120], night: 1 },
];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;

export function skyAt(hour: number): Sky {
  const h = ((hour % 24) + 24) % 24;
  let i = 1;
  while (i < SKY_KEYS.length - 1 && SKY_KEYS[i].h <= h) i++;
  const a = SKY_KEYS[i - 1], b = SKY_KEYS[i];
  const t = b.h === a.h ? 0 : (h - a.h) / (b.h - a.h);
  const top = mix(a.top, b.top, t), hz = mix(a.hz, b.hz, t);
  return { top, hz, mid: mix(top, hz, 0.55), light: mix(a.light, b.light, t), night: a.night + (b.night - a.night) * t };
}

/** Sun elevation (deg) and azimuth for an hour in Oman: rises in the east, south at noon, sets in the west. */
export function sunAt(hour: number): { el: number; az: number } {
  return { el: 72 * Math.sin(((hour - 6) / 12) * Math.PI), az: 90 + (hour - 6) * 15 };
}

export const rgbCss = (c: Rgb, a = 1) => (a >= 1 ? `rgb(${c.join(',')})` : `rgba(${c.join(',')},${a})`);
