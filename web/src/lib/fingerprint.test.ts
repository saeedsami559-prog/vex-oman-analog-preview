import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { sha256Hex, verify, type Manifest } from './fingerprint';

const manifest = JSON.parse(readFileSync('public/data-manifest.json', 'utf8')) as Manifest;

describe('data fingerprints', () => {
  it('SHA-256 of a known string', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('every data JSON served by the site matches the committed manifest (fails on drift)', async () => {
    const data = manifest.files.filter((e) => e.path.startsWith('data/'));
    expect(data.length).toBeGreaterThanOrEqual(10);
    const res = await verify(data, async (p) => new Uint8Array(readFileSync(`public/${p}`)).buffer);
    expect(res.filter((r) => !r.ok)).toEqual([]);
  });
  it('reports a changed file and a missing file', async () => {
    const e = manifest.files.slice(0, 2);
    const res = await verify(e, async (p) => (p === e[0].path ? new TextEncoder().encode('changed').buffer : null));
    expect(res.map((r) => r.status)).toEqual(['mismatch', 'missing']);
  });
  it('the UI text says the hash proves the file is unchanged, not that the data are correct', () => {
    const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8')).fp;
    expect(en.honest).toMatch(/unchanged/);
    expect(en.honest).toMatch(/not.*correct/);
  });
});
