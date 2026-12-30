import { test, expect } from 'bun:test';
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
