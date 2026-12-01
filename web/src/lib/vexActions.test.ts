import { describe, expect, it } from 'vitest';
import { actionRoute, asksWhatDone, cleanActions, findPlace, gazetteer, norm, parseCommand, resolveActions } from './vexActions';

const gaz = gazetteer(
  [{ name: { en: 'Jebel Shams / Wadi Ghul', ar: 'جبل شمس / وادي غول' }, lat: 23.24, lon: 57.26 },
    { name: { en: 'Umm as Samim (salt sabkha)', ar: 'أم السميم (سبخة ملحية)' }, lat: 21.3, lon: 56.0 }],
  [['Muscat', 'مسقط', 23.58, 58.41, 3], ['Sur', 'صور', 22.57, 59.53, 3], ['Ibra', 'إبراء', 22.69, 58.53, 3], ['Nizwa', 'نزوى', 22.93, 57.53, 3], ['Adam', 'أدم', 22.38, 57.53, 2]],
);

describe('VEX commands', () => {
  it('normalises Arabic letters', () => {
    expect(norm('إبراء')).toBe('ابراء');
    expect(norm('الخطيرة')).toBe('الخطيره');
  });
  it('finds places by their name, in Arabic or English, with or without the article', () => {
    expect(findPlace('خذني إلى جبل شمس', gaz)?.place.lat).toBe(23.24);
    expect(findPlace('fly to Nizwa please', gaz)?.place.en).toBe('Nizwa');
    expect(findPlace('اذهب الى ابراء', gaz)?.place.en).toBe('Ibra');
    expect(findPlace('وديني لمسقط', gaz)?.place.en).toBe('Muscat');
    // "صورة" (photo) is not the town of Sur
    expect(findPlace('التقط صورة', gaz)).toBeNull();
    expect(findPlace('اقلع وصور', gaz)).toBeNull();
    expect(findPlace('اذهب إلى صور', gaz)?.place.en).toBe('Sur');
  });
  it('goes to a place in Scout, with a layer and the Moon or Mars', () => {
    const a = parseCommand('انطلق إلى جبل شمس واعرض طبقة الخطر', gaz)!;
    expect(a).toEqual([expect.objectContaining({ type: 'scout', lat: 23.24, lens: 'hazard' })]);
    expect(parseCommand('show Mars around Umm as Samim', gaz)![0]).toMatchObject({ type: 'scout', body: 'mars', lat: 21.3 });
  });
  it('opens pages', () => {
    expect(parseCommand('افتح صفحة الأطلس', gaz)).toEqual([{ type: 'open', page: 'atlas' }]);
    expect(parseCommand('go to VEX Scout', gaz)).toEqual([{ type: 'scout' }]);
    expect(parseCommand('take me home', gaz)).toEqual([{ type: 'open', page: 'home' }]);
  });
  it('flies the drone', () => {
    expect(parseCommand('اقلع وصور', gaz)).toEqual([{ type: 'drone', do: 'takeoff' }, { type: 'drone', do: 'photo' }]);
    expect(parseCommand('خذني إلى صور', gaz)).toEqual([expect.objectContaining({ type: 'scout', lat: 22.57 })]);
    expect(parseCommand('اقلع وافحص المكان', gaz)).toEqual([{ type: 'drone', do: 'takeoff' }, { type: 'drone', do: 'scan' }]);
    expect(parseCommand('take off over Nizwa', gaz)!.map((x) => x.do ?? x.type)).toEqual(['scout', 'takeoff']);
  });
  it('checks land and sites towers at a place', () => {
    expect(parseCommand('افحص الأرض في نزوى مع السيول', gaz)).toEqual([expect.objectContaining({ type: 'land', lat: 22.93, flood: true })]);
    expect(parseCommand('put a tower in Ibra', gaz)![0]).toMatchObject({ type: 'tower', lon: 58.53 });
  });
  it('moves the start point of VEX Scout', () => {
    expect(parseCommand('اجعل نقطة الانطلاق في نزوى', gaz)).toEqual([expect.objectContaining({ type: 'start', lat: 22.93 })]);
    expect(parseCommand('make this the start point here', gaz)).toEqual([{ type: 'start', here: true }]);
    expect(parseCommand('أعد نقطة الانطلاق إلى الافتراضي', gaz)).toEqual([{ type: 'start', reset: true }]);
    expect(actionRoute({ type: 'start', reset: true })).toBe('/scout');
  });
  it('leaves questions to the answer', () => {
    expect(parseCommand('ما هي طبقة الخطر؟', gaz)).toBeNull();
    expect(parseCommand('why is Jebel Shams like the Moon?', gaz)).toBeNull();
    expect(parseCommand('hello VEX', gaz)).toBeNull();
  });
  it('knows when it is asked what it did', () => {
    expect(asksWhatDone('ماذا فعلت؟')).toBe(true);
    expect(asksWhatDone('what did you do')).toBe(true);
    expect(asksWhatDone('ما هو المريخ')).toBe(false);
  });
  it('checks the AI actions and places them', () => {
    const a = cleanActions([{ type: 'scout', place: 'Nizwa', lens: 'hazard' }, { type: 'drone', do: 'explode' }, { type: 'open', page: 'admin' }, { type: 'land', lat: 40, lon: 10 }, { type: 'open', page: 'trust' }]);
    expect(a).toEqual([{ type: 'scout', place: 'Nizwa', lens: 'hazard' }, { type: 'land' }, { type: 'open', page: 'trust' }]);
    const r = resolveActions(a, gaz, true);
    expect(r[0]).toMatchObject({ lat: 22.93, name: 'نزوى' });
    expect(r).toHaveLength(2); // the land check without a place is dropped
  });
  it('builds the links', () => {
    expect(actionRoute({ type: 'land', lat: 22.9, lon: 57.5, flood: true })).toBe('/scout?tab=land&lat=22.90000&lon=57.50000&flood=1');
    expect(actionRoute({ type: 'open', page: 'home' })).toBe('/');
    expect(actionRoute({ type: 'drone', do: 'scan' })).toBe('/scout');
  });
});
