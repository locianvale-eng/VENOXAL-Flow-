import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { venoxalSources } from './lib/venoxalSources.mjs';

const mockJsonFetch = (payload) => async () => ({ ok: true, json: async () => payload, text: async () => String(payload) });

test('venoxalSources.kenney maps CC0 catalog entries', async () => {
  const f = mockJsonFetch([{ kit: 'watercraft', name: 'ship-cargo-a', path: 'watercraft/ship-cargo-a.glb' }]);
  const res = await venoxalSources.kenney({ query: 'cargo', limit: 5 }, { f });
  expect(res.length).toBe(1);
  expect(res[0].type).toBe('model3d');
  expect(res[0].license).toBe('cc0');
  expect(res[0].download_url).toMatch(/shorepine\/kenney\/main\/watercraft\/ship-cargo-a\.glb$/);
});

test('venoxalSources.freesfx parses CSV catalog rows into audio items', async () => {
  const csv = 'path,source,category,duration_s\nsounds/sfx-kit/whooshes/whoosh-fast.wav,sfx-kit,whooshes,0.42\n';
  const f = async () => ({ ok: true, text: async () => csv });
  const res = await venoxalSources.freesfx({ query: 'whoosh', limit: 5 }, { f });
  expect(res.length).toBe(1);
  expect(res[0].type).toBe('audio');
  expect(res[0].duration).toBe(0.42);
  expect(res[0].tags.includes('sfx')).toBe(true);
});

test('venoxalSources.cc0music normalizes instrumental CC0/PDM tracks', async () => {
  const f = mockJsonFetch({ tracks: [{ id: 't1', title: 'Hidden Strings', moods: ['mystery'], instruments: ['strings'], duration: 120, licence: 'pdm', url: 'https://example.com/a.m4a' }] });
  const res = await venoxalSources.cc0music({ query: 'mystery', limit: 5 }, { f });
  expect(res.length).toBe(1);
  expect(res[0].license).toBe('cc0');
  expect(res[0].tags.includes('music')).toBe(true);
  expect(res[0].tags.includes('mystery')).toBe(true);
});

test('a library that cannot be reached says what to do, not only 404', async () => {
  const f = async () => ({ ok: false, status: 404 });
  await expect(venoxalSources.kenney({ query: 'ship' }, { f })).rejects.toThrow(/private repository.*VENOXAL_3D_LIBRARY.*404/s);
});

test('mint3d never offers a withdrawn model', async () => {
  const f = mockJsonFetch([{ slug: 'cartoon-tow-truck', name: 'Cartoon Tow Truck', category: 'cars', glbUrl: 'https://x/1' }, { slug: 'flatbed-tow-truck', name: 'Flatbed Tow Truck', category: 'cars', glbUrl: 'https://x/2' }]);
  const res = await venoxalSources.mint3d({ query: 'tow truck' }, { f });
  expect(res.map((r) => r.id)).toEqual(['mint3d-flatbed-tow-truck']);
});

test('a copy of the library on this computer is read, also for the file itself', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v3d-'));
  fs.mkdirSync(path.join(dir, 'assets/models'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets/models/a.glb'), 'x');
  fs.writeFileSync(path.join(dir, 'assets/index.json'), JSON.stringify({ items: [{ id: 'v3d-a', type: 'model3d', title: 'A ship', file: 'models/a.glb', license: 'cc0', tags: [] }] }));
  const [r] = await venoxalSources.venoxal3d({ query: 'ship' }, { env: { VENOXAL_3D_LIBRARY: dir } });
  expect(r.local_file).toBe(path.join(dir, 'assets/models/a.glb'));
  fs.rmSync(dir, { recursive: true });
});
