import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { islandAt, islandZoom } from './islands';
import { loadHd, readMapsWith } from './places';

readMapsWith(async (rel) => JSON.parse(fs.readFileSync(`public/maps/${rel}`, 'utf8')));
test('small islands: the camera comes so near that the land fills the picture; big islands and coasts stay as they are', async () => {
  await loadHd(); const z = (n: string) => islandZoom(n);
  assert.ok(z('Bouvet Island')!.zoom > 11); assert.ok(z('Falkland Islands')!.zoom > 7.6 && z('Falkland Islands')!.zoom < 9.6); for (const n of ['Easter Island', 'Santorini', 'Malta', 'Saint Helena', 'Nauru']) assert.ok(z(n)!.km < 80 && z(n)!.zoom > 9.4, n);
  for (const n of ['Iceland', 'Paris', 'Kuwait', 'Mount Everest', 'Madagascar']) assert.equal(z(n), null, n); assert.equal(islandAt([10, 50]), null);
});
