import { describe, expect, it } from 'vitest';
import { offlineAnswer } from './vexOffline';

const project = {
  sites: [
    { name: 'Samail Ophiolite', best_mars: { target: 'Nili Fossae', similarity_pct: 85 }, best_moon: { target: 'Shackleton rim', similarity_pct: 40 } },
    { name: 'Jebel Shams', best_mars: { target: 'Jezero', similarity_pct: 70 }, best_moon: { target: 'Shackleton rim', similarity_pct: 79 } },
  ],
  datasets: ['NASADEM (NASA LP DAAC, 30 m): Elevation', 'EMIT L2A Reflectance (NASA JPL, 60 m): minerals'],
};
const land = {
  verdict: 'Not advised: inside a wadi channel.',
  model: { top_percent: 3, factors_up: [{ feature: 'Distance to road', label: 'المسافة إلى الطريق' }], factors_down: [] },
  checks: [
    { topic: 'flood', level: 'bad', finding: 'The plot sits in a wadi channel.' },
    { topic: 'access', level: 'ok', finding: 'A paved road runs right next to the plot.' },
  ],
};

describe('VEX built-in answers (no AI)', () => {
  it('answers the analog questions from the project data, in both languages', () => {
    expect(offlineAnswer('Which place in Oman is most like Mars?', 'en', 'home', { project })?.answer).toContain('Samail Ophiolite, 85% similar to Nili Fossae');
    expect(offlineAnswer('أي مكان في عُمان يشبه القمر أكثر؟', 'ar', 'home', { project })?.answer).toContain('Jebel Shams');
    expect(offlineAnswer('What NASA data did you use?', 'en', 'home', { project })?.answer).toContain('NASADEM');
  });
  it('answers about the plot from its own report', () => {
    const f = offlineAnswer('هل هذه الأرض آمنة من السيول؟', 'ar', 'scout-land', { project, page: land })!;
    expect(f.answer).toContain('wadi channel');
    expect(f.mood).toBe('worried');
    expect(f.point_to).toBe('check-flood');
    expect(offlineAnswer('Can a normal car reach this plot?', 'en', 'scout-land', { project, page: land })).toMatchObject({ mood: 'happy', point_to: 'check-access' });
    expect(offlineAnswer('Why did this plot get this score?', 'ar', 'scout-land', { project, page: land })?.answer).toContain('المسافة إلى الطريق');
    expect(offlineAnswer('Is my land good for building?', 'en', 'scout-land', { project, page: land })).toMatchObject({ mood: 'worried', point_to: 'verdict' });
  });
  it('answers about the tower', () => {
    const page = { area_in_sight_km2: 584, share_of_cell_in_sight_pct: 75, buildings_in_sight: { seen: 3, total: 4 }, towns_in_sight: ['Sad'] };
    expect(offlineAnswer('How far can this tower see?', 'en', 'scout-tower', { page })?.answer).toContain('584 km² (75% of the cell) and 75% of its buildings, including Sad');
  });
  it('shows the way to the land check from other pages', () => {
    expect(offlineAnswer('Is my land good for building?', 'en', 'home', { project })?.answer).toContain('Check my land');
  });
  it('says nothing it does not know', () => {
    expect(offlineAnswer('What is the price per square metre?', 'en', 'scout-land', { project, page: land })).toBeNull();
    expect(offlineAnswer('Write me a poem', 'en', 'home', { project })).toBeNull();
  });
});
