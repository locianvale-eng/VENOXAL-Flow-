import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lengthKm, lineOf } from './mapLines';
import { loadHd, loadWater } from './places';

globalThis.fetch = (async (u: any) => ({ ok: true, json: async () => JSON.parse(readFileSync(`public/${String(u).replace(/^.*?maps\//, 'maps/')}`, 'utf8')) })) as never;
test('rivers, borders and coasts are whole lines', async () => {
  await loadHd(); await loadWater();
  const nile = lineOf({ river: 'Nile' }), ends = [nile[0], nile.at(-1)!].map((p) => p[1]).sort((a, b) => a - b); assert.ok(ends[0] < 0.5 && ends[1] > 29.5, `Nile from Lake Victoria to the sea, got ${ends}`);
  const km = lengthKm(lineOf({ border: ['India', 'Nepal'] })); assert.ok(km > 900 && km < 2000, String(km));
  assert.ok(lengthKm(lineOf({ coast: 'Norway' })) > 1500); assert.throws(() => lineOf({ border: ['India', 'France'] }), /no land border between India and France/); assert.throws(() => lineOf({ river: 'Nope' }), /river called "Nope"/);
});
