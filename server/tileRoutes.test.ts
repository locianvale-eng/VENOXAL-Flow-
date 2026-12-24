import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { registerTileRoutes, tileKey } from './tileRoutes';
import { tilePath } from '../scripts/lib/tiles.mjs';

test('only tiles of known sources inside the world are accepted', () => {
  assert.equal(tileKey('s2/12/2928/1706'), 's2/12/2928/1706');
  for (const bad of ['s2/12/2928', '../../etc/passwd', 's2/../../x/1', 's2/19/1/1', 's2/3/8/0', 'constructor/1/0/0', 5, null]) assert.equal(tileKey(bad), null, String(bad));
});
test('a cached tile is served, a missing one is 404, a wrong request is refused', async () => {
  const app = express(); registerTileRoutes(app); const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const f = tilePath('ne/5/31/31'), had = fs.existsSync(f); if (!had) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'tile'); }
  try {
    const ok = await fetch(`${base}/__tiles/ne/5/31/31.jpg`); assert.equal(ok.status, 200); assert.match(ok.headers.get('content-type')!, /jpeg/);
    assert.equal((await fetch(`${base}/__tiles/ne/5/30/30.jpg`)).status === 200, fs.existsSync(tilePath('ne/5/30/30')));
    assert.equal((await fetch(`${base}/__tiles/..%2f..%2findex.jpg`)).status, 404);
    const need = (keys: unknown) => fetch(`${base}/__tiles/need`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys }) });
    assert.equal((await need(['nope'])).status, 400); assert.deepEqual(await (await need(['ne/5/31/31'])).json(), { ready: 1, missing: 0 });
  } finally { srv.close(); if (!had) fs.rmSync(f); }
});
