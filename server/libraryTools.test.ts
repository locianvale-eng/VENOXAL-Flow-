import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { readLibrary, registerLibraryRoutes, searchLibrary, storyFolder, storyStatus } from './libraryTools';
import { shelf, findOnShelf } from '../src/engine/libraryItems';
import { getBuiltInDriveAssets } from '../src/engine/projectStorage';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vlib-'));
const put = (f: string, s = 'x') => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); return f; };
fs.writeFileSync(path.join(root, 'index.json'), JSON.stringify({ items: [
  { id: 'taxi', type: 'model3d', title: 'Taxi.fbx', file: put('media/model3d/taxi.glb'), license: 'cc0', tags: ['car'], risk: 'none' },
  { id: 'war', type: 'audio', title: 'War drums', file: put('media/audio/war.ogg'), license: 'CC BY', tags: ['music', 'tense'], risk: 'attribution', attribution_required: true, attribution: '"War drums" by A (CC BY)' },
  { id: 'hit', type: 'audio', title: 'Hit', file: put('media/sfx/hit.wav'), license: 'cc0', tags: ['sfx'], risk: 'none' },
  { id: 'bad', type: 'audio', title: 'NC song', file: put('media/audio/nc.ogg'), license: 'CC BY-NC', tags: ['music'], risk: 'blocked' },
  { id: 'gone', type: 'image', title: 'Gone', file: 'media/image/gone.png', license: 'cc0', risk: 'none' },
  { id: 'out', type: 'image', title: 'Outside', file: '../../etc/hostname', license: 'cc0', risk: 'none' },
] }));

test('the library lists usable files only, sorted into kinds, with credits', () => {
  const all = readLibrary(root); assert.deepEqual(all.map((i) => [i.id, i.kind, i.title]), [['taxi', '3d', 'Taxi'], ['war', 'music', 'War drums'], ['hit', 'sfx', 'Hit']]);
  assert.equal(all[1].creditNeeded, true); assert.match(all[1].credit, /by A/);
  assert.deepEqual(searchLibrary(all, 'tense').map((i) => i.id), ['war']); assert.deepEqual(searchLibrary(all, '', '3d').map((i) => i.id), ['taxi']);
});
test('only listed files can be fetched', async () => {
  process.env.VENOXAL_LIBRARY_DIR = root; const app = express(); registerLibraryRoutes(app); const s = app.listen(0); await new Promise((r) => s.once('listening', r)); const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/library`;
  try {
    const d = await (await fetch(u)).json(); assert.equal(d.items.length, 3); assert.equal(JSON.stringify(d).includes(root), false);
    assert.equal((await fetch(`${u}/file/taxi`)).status, 200); for (const id of ['bad', 'out', 'gone', '..%2F..%2Fetc%2Fpasswd']) assert.equal((await fetch(`${u}/file/${id}`)).status, 404);
  } finally { s.close(); delete process.env.VENOXAL_LIBRARY_DIR; }
});
test('the shelf joins device, library and built-in things; built-in shapes claim no file size', () => {
  const s = shelf(getBuiltInDriveAssets(), readLibrary(root)); assert.ok(s.some((i) => i.sfxId)); assert.ok(getBuiltInDriveAssets().every((f) => f.sizeBytes === 0 && !/\.glb$/.test(f.name)));
  assert.deepEqual(findOnShelf(s, 'taxi').map((i) => i.key), ['l:taxi']);
});
test('a story video stays inside the exports folder', () => {
  assert.equal(storyFolder('/x', 'My Border Story'), path.join('/x', 'my-border-story')); assert.equal(path.dirname(storyFolder('/x', '../../etc')), '/x'); assert.throws(() => storyFolder('/x', '...'), /name/);
  assert.equal(storyStatus(path.join(root, 'none')).state, 'not started');
});
