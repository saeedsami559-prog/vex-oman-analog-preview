import { describe, expect, it } from 'vitest';
import { nextChatter, pageKeyOf, pickLine } from './vexTalk';

describe('vexTalk', () => {
  it('names the page', () => {
    expect(pageKeyOf('/', null)).toBe('home');
    expect(pageKeyOf('/scout', 'land')).toBe('land');
    expect(pageKeyOf('/scout', 'tower')).toBe('tower');
    expect(pageKeyOf('/scout', null)).toBe('scout');
    expect(pageKeyOf('/site/jebel_shams', null)).toBe('site');
    expect(pageKeyOf('/nowhere', null)).toBe('other');
  });
  it('does not repeat itself', () => {
    expect(pickLine(['a', 'b', 'c'], ['a', 'b'], 0.9)).toBe('c');
    expect(pickLine(['a'], ['a'], 0.5)).toBe('a');
    expect(pickLine([], [], 0.5)).toBeNull();
    expect(nextChatter(0)).toBe(55);
  });
});
