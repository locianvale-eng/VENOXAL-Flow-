import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { askLicence, choose, describe, findAll, gotId, readQuery, wordsIn } from './lib/find.mjs';
import { fillFound, getOne } from './lib/getone.mjs';
import { boxOf, packGlb, place, readGlb, shrinkImages, writeGlb } from './lib/glb.mjs';
import { Library, pickModel, resolveCast } from './lib/library.mjs';
import { moodPool } from './lib/music.mjs';
import { metres, realSize } from './lib/realsize.mjs';
import { poolSfx } from './lib/sfx.mjs';
import { musicLicence } from './lib/venoxalSources.mjs';

const tmp = () => new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'get-')));
/** a box of this size (x, y, z), one corner at `at` */
function boxGlb([x, y, z], at = [0, 0, 0]) {
  const p = []; for (let k = 0; k < 8; k++) p.push(at[0] + (k & 1 ? x : 0), at[1] + (k & 2 ? y : 0), at[2] + (k & 4 ? z : 0));
  const pos = Buffer.from(new Float32Array(p).buffer), ix = Buffer.from(new Uint16Array([0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7]).buffer);
  return { json: { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: at, max: at.map((a, i) => a + [x, y, z][i]) }, { bufferView: 1, componentType: 5123, count: 12, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.length }, { buffer: 0, byteOffset: pos.length, byteLength: ix.length }], buffers: [{ byteLength: pos.length + ix.length }] }, bin: Buffer.concat([pos, ix]) };
}
const M = (key, title, more = {}) => ({ key, kind: 'model', title, tags: [], text: '', look: 0, license: 'cc0', creator: 'Ann', source: 'test', page: 'https://x/1', url: `https://x/${key}.glb`, front: '+z', up: '+y', ...more });
const lists = (list) => async (n) => (n === 'mint' ? list : []);
const serve = (glb) => async () => new Response(writeGlb(glb));

test('realistic comes first, toys last, things only named after it do not push it away', async () => {
  const all = [M('a:toy', 'Toy Helicopter', { look: 2 }), M('a:pad', 'Helicopter Landing Pad'), M('a:drawn', 'Yellow Helicopter', { look: 1 }), M('a:war', 'Attack Helicopter'), M('a:civil', 'Civilian Helicopter'), M('a:nc', 'Free Helicopter', { license: 'by-nc' }), M('a:cargo', 'Cargo Box')];
  const { found } = await findAll('helicopters', { lib: tmp(), lists: lists(all), kind: 'model' });
  expect(found.map((e) => e.key)).toEqual(['a:civil', 'a:war', 'a:drawn', 'a:toy', 'a:pad']);
  expect((await choose(found, { limit: 4 })).map((e) => e.key)).toEqual(['a:civil', 'a:war', 'a:drawn', 'a:toy']);
});
test('"car" is a word, not a part of cargo or card; the same car in other colours comes once', async () => {
  const { found } = await findAll('car', { lib: tmp(), kind: 'model', lists: lists([M('a', 'Cargo Ship'), M('b', 'Card Table'), M('c', 'Blue City Car'), M('d', 'Red City Car'), M('e', 'Family Sedan')]) });
  expect(found.map((e) => e.key).sort()).toEqual(['c', 'd', 'e']); expect((await choose(found, { limit: 2 })).map((e) => e.key).sort()).toEqual(['c', 'e']);
});
test('at most six, a sound keeps its place beside the pictures, a song does not', async () => {
  const pics = ['Army', 'Police', 'Rescue', 'Navy', 'Desert', 'News', 'Farm', 'Forest', 'Old'].map((w, i) => M(`m${i}`, `${w} Helicopter`)), all = async (n) => (n === 'mint' ? pics : n === 'freesfx' ? [M('s', 'Helicopter Loop', { kind: 'sound', seconds: 4 })] : n === 'music' ? [M('x', 'Helicopter', { kind: 'music' })] : []);
  const c = await choose((await findAll('helicopter', { lib: tmp(), lists: all })).found); expect(c.length).toBe(6); expect(c.at(-1).key).toBe('s'); expect(c.some((e) => e.kind === 'music')).toBe(false); expect(describe(c.at(-1))).toContain('4 s');
});
test('a list that cannot be read is named, the others still answer', async () => { const r = await findAll('lion', { lib: tmp(), kind: 'model', lists: async (n) => { if (n === 'nasa') throw new Error('HTTP 404'); return n === 'mint' ? [M('l', 'Lion')] : []; } }); expect(r.found.length).toBe(1); expect(r.missing).toEqual(['nasa: HTTP 404']); });
test('words of a question and of a name', () => { expect(readQuery('siren sound')).toEqual({ words: ['siren'], kind: 'sound' }); expect(readQuery('music').words).toEqual(['music']); expect(wordsIn('HelicopterLoop1')).toEqual(['helicopter', 'loop', '1']); expect(gotId('mint:attack-helicopter')).toBe('got-mint-attack-helicopter'); });
test('a licence kept in a file of its own: one part that is not free and the model is not offered', async () => {
  const ask = (...l) => askLicence({ license: 'ask', ask: 'x' }, async () => Response.json({ legal: l.map((license) => ({ license, artist: 'Bo' })) }));
  expect((await ask('CC0-1.0', 'CC-BY-4.0')).license).toBe('by'); expect((await ask('CC0-1.0')).license).toBe('cc0'); expect(await ask('CC0-1.0', 'CC-BY-NC-4.0')).toBe(null); expect(await ask('LicenseRef-Trademark')).toBe(null); expect(await ask()).toBe(null);
});
test('music: most tracks are CC BY and carry the name of their author', () => { const m = musicLicence({ licence: 'CC-BY-3.0', title: 'Sea', artist: 'Cy', url: 'https://x/s' }); expect(m.license).toBe('by'); expect(m.attribution).toBe('"Sea" by Cy (CC BY 3.0) https://x/s'); expect(musicLicence({ licence: 'PD' }).license).toBe('cc0'); expect(musicLicence({ licence: 'CC-BY-NC-3.0' }).license).toBe('CC-BY-NC-3.0'); });

test('real sizes: the thing at the end of the name decides', () => {
  for (const [n, m] of [['Attack Helicopter', 17.5], ['Remote Control Helicopter', 0.45], ['Car Wheel', 0.65], ['Aerial Ladder Fire Truck', 10], ['Cargo Container Ship', 300], ['Helicopter Landing Pad', 20], ['Jet Ski', 3.3]]) expect(realSize(n).m).toBe(m);
  expect(realSize('Zorgon', 'cars')).toEqual({ m: 4.6, sure: false }); expect(realSize('Zorgon')).toBe(null); expect(realSize('Old Man').tall).toBe(true); expect(metres(0.13)).toBe('13 cm'); expect(metres(3000)).toBe('3 km');
});
test('a model is turned to +Z, gets its size and stands on the ground in the middle', () => {
  const g = boxGlb([4, 1, 2], [10, 5, -3]); const { size } = place(g, { front: '-x', up: '+y', lengthM: 20 }); expect(size).toEqual([10, 5, 20]);
  const b = boxOf(readGlb(writeGlb(g))); b.lo.forEach((v, i) => expect(v).toBeCloseTo([-5, 0, -10][i], 4)); b.hi.forEach((v, i) => expect(v).toBeCloseTo([5, 5, 10][i], 4));
  const lying = boxGlb([1, 6, 2]); expect(place(lying, { front: '+y', up: '+z', lengthM: 6 }).size).toEqual([1, 2, 6]); expect(() => place(boxGlb([1, 1, 1]), { front: '+y', up: '-y' })).toThrow(/do not go together/);
  const man = boxGlb([2, 1.8, 0.4]); expect(place(man, { lengthM: 1.7, tall: true }).size[1]).toBe(1.7);
});
test('loose files are packed in, large pictures get smaller', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pic-')), png = path.join(dir, 'a.png'); Bun.spawnSync(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1500x1000', '-frames:v', '1', png]);
  const g = boxGlb([1, 1, 1]), bin = g.bin; g.json.buffers[0].uri = 'shape.bin'; g.json.images = [{ uri: 'my%20pic.png' }]; g.json.textures = [{ source: 0 }]; g.json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
  const p = packGlb({ json: g.json, bin: Buffer.alloc(0) }, (u) => (u === 'my pic.png' ? fs.readFileSync(png) : bin)); expect(p.json.images[0].uri).toBe(undefined); expect(boxOf(readGlb(writeGlb(p))).hi).toEqual([1, 1, 1]);
  const s = readGlb(writeGlb(shrinkImages(p, 256))), v = s.json.bufferViews[s.json.images[0].bufferView], out = path.join(dir, 'b.jpg'); fs.writeFileSync(out, s.bin.subarray(v.byteOffset, v.byteOffset + v.byteLength)); expect(s.json.images[0].mimeType).toBe('image/jpeg'); expect(Bun.spawnSync(['ffprobe', '-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', out]).stdout.toString().trim()).toBe('256'); expect(boxOf(s).hi).toEqual([1, 1, 1]);
});

test('an import has size, direction, source and credit, and a second one loads nothing', async () => {
  const lib = tmp(), e = M('mint:x-helicopter', 'X Helicopter', { metres: 13, metresSure: true, license: 'by', licenceText: 'CC-BY-4.0' }), it = await getOne(lib, e, { f: serve(boxGlb([1, 1, 2])) });
  expect(it.id).toBe('got-mint-x-helicopter'); expect(it.sizeM).toEqual([6.5, 6.5, 13]); expect(it.pose).toMatchObject({ front: '+z', up: '+y', lengthM: 13, kind: 'helicopter' }); expect(it.attribution).toBe('"X Helicopter" by Ann (CC BY 4.0) https://x/1'); expect(it.attribution_required).toBe(true); expect(lib.verify()).toEqual([]);
  expect((await getOne(lib, e, { f: () => { throw new Error('no network'); } })).id).toBe(it.id); expect((await getOne(lib, e, { f: serve(boxGlb([1, 1, 2])), fix: { lengthM: 20 } })).pose.lengthM).toBe(20);
});
test('other licences, heavy shapes of browsers only and broken downloads are refused', async () => {
  const lib = tmp(), f = serve(boxGlb([1, 1, 1])); for (const license of ['by-sa', 'by-nc', 'unknown', 'ask']) await expect(getOne(lib, M('a:b', 'B', { license }), { f })).rejects.toThrow(/only CC0/);
  const g = boxGlb([1, 1, 1]); g.json.extensionsRequired = ['KHR_texture_basisu']; await expect(getOne(lib, M('a:b', 'B'), { f: serve(g) })).rejects.toThrow(/basisu/); await expect(getOne(lib, M('a:b', 'B'), { f: async () => new Response('x', { status: 404 }) })).rejects.toThrow(/HTTP 404/); await expect(getOne(lib, M('a:b', 'B'), { f: async () => new Response('<html>not a model at all</html>') })).rejects.toThrow(/not a GLB/); expect(lib.items.filter((i) => !i.starter)).toEqual([]);
});
test('a story with "find:": model, size, music and sound; its ids are found again without a search', async () => {
  const lib = tmp(), heli = await getOne(lib, M('mint:x-helicopter', 'X Helicopter', { metres: 13 }), { f: serve(boxGlb([1, 1, 2])), asked: 'civilian helicopter' }), ship = await getOne(lib, M('mint:x-ship', 'X Ship', { metres: 300 }), { f: serve(boxGlb([1, 1, 2])), asked: 'big ship' });
  const add = (id, tag, asked) => lib.add({ id, type: 'audio', title: id, file: `media/audio/${id}.mp3`, license: 'cc0', source: 't', byName: true, tags: [tag, id, `find:${asked}`] }, Buffer.from('x')); add('got-song', 'music', 'epic drums'); add('got-siren', 'sfx', 'siren');
  const st = { music: 'find:epic drums', scenes: [{ use: 'shot.helicopter', model: 'find:Civilian Helicopter' }, { use: 'map.route', from: 'A', to: 'B', model: 'find:big ship', sfx: [{ sound: 'find:siren', t: 1 }] }, { use: 'shot.build', objects: [{ name: 'h', model: 'find:civilian helicopter' }, { name: 's', model: 'find:big ship', size: 90 }] }, { use: 'text.title', text: 'find:me' }] }, said = await fillFound(st, lib);
  expect(st.music).toEqual({ library: 'got-song' }); expect(st.scenes[0]).toMatchObject({ model: heli.id, size: 13 }); expect(st.scenes[1]).toMatchObject({ model: ship.id, vehicle: 'ship', sfx: [{ sound: 'got-siren' }] }); expect(st.scenes[1].size).toBe(undefined); expect(st.scenes[2].objects.map((x) => x.size)).toEqual([13, 90]); expect(st.scenes[3].text).toBe('find:me'); expect(said.length).toBe(6);
});
test('imports never slip into a story that does not name them', async () => {
  const lib = tmp(), it = await getOne(lib, M('mint:x-helicopter', 'X Helicopter', { metres: 13 }), { f: serve(boxGlb([1, 1, 2])) }); for (const [id, tag] of [['got-a', 'whoosh'], ['got-b', 'epic']]) lib.add({ id, type: 'audio', title: id, file: `media/audio/${id}.mp3`, license: 'cc0', source: 't', byName: true, tags: [tag === 'epic' ? 'music' : 'sfx', id, tag, 'strings'] }, Buffer.from('x'));
  expect(pickModel(lib, 'helicopter')).toBe(null); expect(lib.model('helicopter', { auto: true })).toBe(undefined); expect(poolSfx(lib, ['whoosh']).length).toBe(0); expect(moodPool(lib, 'epic').length).toBe(0);
  expect(lib.model(it.id).id).toBe(it.id); expect(poolSfx(lib, ['got-a']).map((i) => i.id)).toEqual(['got-a']);
  const spec = { objects: [{ kind: 'shot', cast: [{ word: 'helicopter' }, { word: it.id }] }] }; resolveCast(spec, lib, '/app', []); expect(spec.objects[0].cast[0].file).toBe('/app/public/assets/vehicles/helicopter.glb'); expect(spec.objects[0].cast[1]).toMatchObject({ library: it.id, front: '+z' });
});
