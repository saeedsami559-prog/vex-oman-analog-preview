import { describe, expect, it } from 'vitest';
import { distanceParts, placeLine, plainVerdict, topPercent, verdictMood, plotHealth } from './landReport';
import { parseLocation } from './geoParse';
import type { Check } from './land';
import type { Places } from './places';

const chk = (over: Partial<Record<Check['key'], [Check['level'], string]>> = {}): Check[] =>
  (['flood', 'slope', 'access', 'heat'] as Check['key'][]).map((key) => {
    const [level, code] = over[key] ?? ['ok', 'x'];
    return { key, level, code, vars: {} };
  });

describe('topPercent', () => {
  it('never says better than 100 %', () => {
    expect(topPercent(100)).toBe(1);
    expect(topPercent(99.6)).toBe(1);
    expect(topPercent(85)).toBe(15);
    expect(topPercent(0)).toBe(100);
  });
});

describe('distanceParts', () => {
  it('reads short distances as less than 100 m', () => {
    expect(distanceParts(0)).toEqual({ key: 'lt100', km: '0.1' });
    expect(distanceParts(0.09)).toEqual({ key: 'lt100', km: '0.1' });
    expect(distanceParts(0.1)).toEqual({ key: 'km', km: '0.1' });
    expect(distanceParts(3.46)).toEqual({ key: 'km', km: '3.5' });
    expect(distanceParts(23.4)).toEqual({ key: 'km', km: '23' });
  });
});

describe('plainVerdict', () => {
  it('puts safety first', () => {
    expect(plainVerdict(chk({ flood: ['bad', 'inWadi'] }), 95).key).toBe('wadi');
    expect(plainVerdict(chk({ slope: ['bad', 'steep'] }), 95).key).toBe('steep');
    expect(plainVerdict(chk({ access: ['bad', 'remote'] }), 95).key).toBe('remote');
  });
  it('names the one thing to check', () => {
    expect(plainVerdict(chk({ slope: ['warn', 'sloping'] }), 90)).toEqual({ key: 'butSlope', level: 'warn' });
    expect(plainVerdict(chk({ slope: ['warn', 'sloping'], heat: ['warn', 'hot'] }), 90).key).toBe('several');
    expect(plainVerdict(chk({ access: ['warn', 'noData'] }), 90).key).toBe('great');
  });
  it('uses the model when no check warns', () => {
    expect(plainVerdict(chk(), 80).key).toBe('great');
    expect(plainVerdict(chk(), 50).key).toBe('good');
    expect(plainVerdict(chk(), 10).key).toBe('unusual');
    expect(verdictMood('wadi')).toBe('worried');
    expect(verdictMood('great')).toBe('excited');
  });
});

describe('placeLine', () => {
  const places = {
    border: { type: 'Polygon', coordinates: [] },
    governorates: [],
    towns: [['Rustaq', 'الرستاق', 23.39, 57.42, 3], ['Tiny', null, 23.2, 57.6, 0]],
    note: '',
  } as unknown as Places;
  it('names a place only when the plot is in it', () => {
    expect(placeLine(places, 23.391, 57.421).at?.[0]).toBe('Rustaq');
    const far = placeLine(places, 23.6, 57.42);
    expect(far.at).toBeNull();
    expect(far.from?.town[0]).toBe('Rustaq');
    expect(Math.round(far.from!.km)).toBe(23);
  });
});

describe('parseLocation', () => {
  const pt = (s: string) => { const r = parseLocation(s); return r.kind === 'point' ? [r.lat, r.lon] : r.kind; };
  it('reads plain coordinates', () => {
    expect(pt('23.62, 57.56')).toEqual([23.62, 57.56]);
    expect(pt('23.62 57.56')).toEqual([23.62, 57.56]);
    expect(pt('23.62، 57.56')).toEqual([23.62, 57.56]);
    expect(pt('geo:23.5,58.4')).toEqual([23.5, 58.4]);
  });
  it('reads degrees, minutes and seconds', () => {
    const [la, lo] = pt(`23°35'12.0"N 58°24'36.0"E`) as number[];
    expect(la).toBeCloseTo(23.5867, 3);
    expect(lo).toBeCloseTo(58.41, 3);
  });
  it('reads Google Maps links', () => {
    expect(pt('https://www.google.com/maps/@23.5859,58.4059,15z')).toEqual([23.5859, 58.4059]);
    expect(pt('https://www.google.com/maps/place/Muscat/@23.58,58.38,12z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d23.5880!4d58.3829')).toEqual([23.588, 58.3829]);
    expect(pt('https://maps.google.com/?q=23.6,58.5')).toEqual([23.6, 58.5]);
    expect(pt('https://www.google.com/maps/search/?api=1&query=23.61%2C58.54')).toEqual([23.61, 58.54]);
    expect(pt('https://www.google.com/maps/search/23.61,+58.54')).toEqual([23.61, 58.54]);
    expect(pt('https://www.google.com/maps/dir/?api=1&destination=23.1,57.9')).toEqual([23.1, 57.9]);
    expect(pt('https://www.google.com/maps/place/23%C2%B035\'12.0%22N+58%C2%B024\'36.0%22E/@23.5867,58.41,17z')).toEqual([23.5867, 58.41]);
  });
  it('flags short links and rejects junk', () => {
    expect(parseLocation('https://maps.app.goo.gl/AbC123').kind).toBe('short');
    expect(parseLocation('maps.app.goo.gl/AbC123').kind).toBe('short');
    expect(parseLocation('hello').kind).toBe('none');
    expect(parseLocation('95.0, 58.0').kind).toBe('none');
  });
});

describe('plot health', () => {
  it('starts at 100 and loses 15 per caution and 40 per risk', () => {
    expect(plotHealth([{ key: 'flood', level: 'ok' }, { key: 'slope', level: 'ok' }]).score).toBe(100);
    expect(plotHealth([{ key: 'flood', level: 'warn' }, { key: 'access', level: 'ok' }]).score).toBe(85);
    expect(plotHealth([{ key: 'flood', level: 'bad' }, { key: 'slope', level: 'bad' }, { key: 'heat', level: 'bad' }]).score).toBe(0);
    expect(plotHealth([{ key: 'flood', level: 'bad' }]).parts).toEqual([{ key: 'flood', minus: 40 }]);
  });
});
