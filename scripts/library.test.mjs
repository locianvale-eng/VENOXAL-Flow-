import { spawnSync } from 'node:child_process';
import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Library, classifyLicense, resolveJobAssets } from './lib/library.mjs';
import { sources } from './lib/sources.mjs';

const tmp = () => new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-')));
const fake = (map) => async (url) => { const k = Object.keys(map).find((m) => url.includes(m)); return { ok: !!k, status: k ? 200 : 404, json: async () => map[k] }; };

test('licence classification', () => {
  expect(classifyLicense('cc0').risk).toBe('none');
  expect(classifyLicense('CC BY').risk).toBe('attribution');
  expect(classifyLicense('by-sa').risk).toBe('share-alike');
  for (const l of ['by-nc', 'by-nd', 'by-nc-sa', 'mystery', '']) expect(classifyLicense(l).commercial_ok).toBe(false);
});

test('add / search / verify / credits / blocked licence', () => {
  const lib = tmp();
  lib.add({ id: 'a', type: 'image', title: 'Red torii gate', file: 'media/image/a.jpg', license: 'cc0', source: 'test', tags: ['japan'] }, Buffer.from('x'));
  lib.add({ id: 'b', type: 'audio', title: 'Rain', file: 'media/audio/b.mp3', license: 'by', source: 'test', creator: 'Ann', attribution: '"Rain" by Ann (CC BY)' }, Buffer.from('y'));
  lib.add({ id: 'c', type: 'image', title: 'SA pic', file: 'media/image/c.jpg', license: 'by-sa', source: 'test', attribution: 'c' }, Buffer.from('z'));
  expect(() => lib.add({ id: 'd', type: 'image', file: 'media/image/d.jpg', license: 'by-nc', source: 't' }, Buffer.from('q'))).toThrow(/not safe/);
  expect(lib.search('torii').map((i) => i.id)).toEqual(['a']);
  expect(lib.search('sa pic').length).toBe(0);                       // share-alike hidden by default
  expect(lib.search('sa pic', { safe: false }).length).toBe(1);
  expect(lib.credits(['a', 'b'])).toEqual(['"Rain" by Ann (CC BY)']); // cc0 needs none
  expect(lib.verify()).toEqual([]);
  fs.writeFileSync(lib.filePath(lib.get('a')), 'tampered');
  fs.rmSync(lib.filePath(lib.get('b')));
  expect(lib.verify().join('|')).toMatch(/a: file changed.*b: file missing/);
  expect(new Library(lib.root).items.length).toBe(3);                // persisted
});

test('resolveJobAssets maps library ids to files', () => {
  const lib = tmp();
  lib.add({ id: 'pic', type: 'image', title: 't', file: 'media/image/pic.png', license: 'pexels', source: 'pexels' }, Buffer.from('p'));
  const job = { assets: { bg: { id: 'bg', library: 'pic' } } };
  expect(resolveJobAssets(job, lib)).toEqual(['pic']);
  expect(job.assets.bg.src).toBe(lib.filePath(lib.get('pic'))); expect(job.assets.bg.kind).toBe('image');
  expect(() => resolveJobAssets({ assets: { x: { library: 'nope' } } }, lib)).toThrow(/not found/);
});

test('pixabay + pexels normalisation, key required', async () => {
  const env = { PIXABAY_API_KEY: 'k', PEXELS_API_KEY: 'k' };
  const px = await sources.pixabay({ query: 'map', limit: 1 }, { env, f: fake({ 'pixabay.com/api/?': { hits: [{ id: 7, pageURL: 'p', tags: 'map, world', largeImageURL: 'https://x/a.jpg', imageWidth: 10, imageHeight: 5, user: 'u' }] } }) });
  expect(px[0]).toMatchObject({ id: 'pixabay-i7', license: 'pixabay', type: 'image', tags: ['map', 'world'] });
  const pv = await sources.pixabay({ query: 'map', type: 'video', limit: 1 }, { env, f: fake({ '/api/videos/': { hits: [{ id: 3, pageURL: 'p', tags: 'a', user: 'u', duration: 9, videos: { large: { url: 'https://x/v.mp4', width: 1920, height: 1080 } } }] } }) });
  expect(pv[0]).toMatchObject({ type: 'video', download_url: 'https://x/v.mp4', duration: 9 });
  const pe = await sources.pexels({ query: 'sea', type: 'video', limit: 1 }, { env, f: fake({ 'videos/search': { videos: [{ id: 1, url: 'u', user: { name: 'N' }, duration: 5, video_files: [{ file_type: 'video/mp4', link: 'https://x/s.mp4', width: 1280, height: 720 }, { file_type: 'video/mp4', link: 'https://x/b.mp4', width: 1920, height: 1080 }] }] } }) });
  expect(pe[0].download_url).toBe('https://x/b.mp4');
  await expect(sources.pixabay({ query: 'x' }, { env: {}, f: fake({}) })).rejects.toThrow(/PIXABAY_API_KEY/);
});

test('openverse, polyhaven, freesound normalisation', async () => {
  const ov = await sources.openverse({ query: 'cat' }, { f: fake({ 'v1/images': { results: [{ id: 'i', title: 'Cat', url: 'https://x/c.jpg', foreign_landing_url: 'l', creator: 'C', license: 'by', license_url: 'lu', attribution: 'A', tags: [{ name: 'cat' }], width: 1, height: 2 }] } }) });
  expect(ov[0]).toMatchObject({ id: 'openverse-i', license: 'by', attribution: 'A', tags: ['cat'] });
  const ph = await sources.polyhaven({ query: 'chair' }, { f: fake({ 'assets?t=models': { old_chair: { name: 'Old Chair', categories: ['furniture'], tags: [] }, rock: { name: 'Rock', categories: [], tags: [] } }, 'files/old_chair': { gltf: { '1k': { gltf: { url: 'https://x/old_chair.gltf', include: { 'textures/d.jpg': { url: 'https://x/d.jpg' } } } } } } }) });
  expect(ph.length).toBe(1); expect(ph[0].license).toBe('cc0'); expect(ph[0].download_files.map((f) => f.path)).toEqual(['old_chair.gltf', 'textures/d.jpg']);
  const fs2 = await sources.freesound({ query: 'rain' }, { env: { FREESOUND_API_KEY: 'k' }, f: fake({ 'search/text': { results: [{ id: 5, name: 'Rain', url: 'u', username: 'U', duration: 3, tags: [], license: 'http://creativecommons.org/publicdomain/zero/1.0/', previews: { 'preview-hq-mp3': 'https://x/r.mp3' } }] } }) });
  expect(fs2[0]).toMatchObject({ license: 'cc0', download_url: 'https://x/r.mp3' });
});

import { generateImage, generateSpeech, pcmToWav } from './lib/gemini.mjs';
const gem = (parts, ok = true) => async (url, init) => ({ ok, status: ok ? 200 : 400, json: async () => (ok ? { candidates: [{ content: { parts } }] } : { error: { message: 'bad' } }), _url: url, _init: init });

test('gemini image + speech', async () => {
  let seen;
  const f1 = async (url, init) => { seen = { url, body: JSON.parse(init.body), key: init.headers['x-goog-api-key'] }; return gem([{ inlineData: { mimeType: 'image/png', data: Buffer.from('PNG').toString('base64') } }])(); };
  const img = await generateImage({ prompt: 'torii', aspect: '16:9' }, { f: f1, env: { GEMINI_API_KEY: 'k' } });
  expect(img.ext).toBe('.png'); expect(img.data.toString()).toBe('PNG');
  expect(seen.body.generationConfig.imageConfig.aspectRatio).toBe('16:9'); expect(seen.key).toBe('k'); expect(seen.url).toContain('gemini-2.5-flash-image');
  const pcm = Buffer.alloc(48000); // 1 s @ 24 kHz 16-bit mono
  const sp = await generateSpeech({ text: 'hi' }, { f: gem([{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }]), env: { GEMINI_API_KEY: 'k' } });
  expect(sp.data.subarray(0, 4).toString()).toBe('RIFF'); expect(Math.round(sp.seconds)).toBe(1);
  expect(pcmToWav(pcm).length).toBe(48044);
  await expect(generateImage({ prompt: 'x' }, { f: gem([{ text: 'refused' }]), env: { GEMINI_API_KEY: 'k' } })).rejects.toThrow(/no media/);
  await expect(generateImage({ prompt: 'x' }, { f: gem([], false), env: { GEMINI_API_KEY: 'k' } })).rejects.toThrow(/HTTP 400/);
  await expect(generateImage({ prompt: 'x' }, { env: {} })).rejects.toThrow(/GEMINI_API_KEY/);
});

test('ai-generated licence is usable without credit', () => {
  expect(classifyLicense('ai-generated')).toMatchObject({ risk: 'none', commercial_ok: true, attribution_required: false });
});

test('licence strings with versions (CC-BY-4.0, CC0 1.0)', () => {
  expect(classifyLicense('CC-BY-4.0').risk).toBe('attribution');
  expect(classifyLicense('CC0 1.0').risk).toBe('none');
  expect(classifyLicense('CC BY-SA 4.0').risk).toBe('share-alike');
  expect(classifyLicense('CC-BY-NC-4.0').risk).toBe('blocked');
});

test('import-zip records licence + credit, skips NC and unlisted files', async () => {
  const { importZip } = await import('./lib/importZip.mjs');
  const { jobCredits } = await import('./lib/credits.mjs');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-'));
  for (const f of ['ship.glb', 'wave.ogg', 'chirp.opus', 'tex.webp']) fs.writeFileSync(path.join(d, f), 'x' + f);
  const zip = path.join(d, 'pack.zip');
  const { spawnSync } = await import('node:child_process');
  spawnSync('python3', ['-I', '-c', 'import sys,zipfile,os; z=zipfile.ZipFile(sys.argv[1],"w"); [z.write(os.path.join(sys.argv[2],f),"assets/"+f) for f in sys.argv[3:]]; z.close()', zip, d, 'ship.glb', 'wave.ogg', 'chirp.opus', 'tex.webp']);
  const lib = tmp();
  const r = await importZip(lib, zip, {
    'ship.glb': { name: 'Ship', author: 'A. Maker', license: 'CC-BY-4.0', url: 'https://example.org/ship', credit: '"Ship" by A. Maker (CC BY 4.0)' },
    'wave.ogg': { name: 'Wave', author: 'B', license: 'CC0' },
    'chirp.opus': { name: 'Chirp', author: 'C', license: 'CC-BY-NC-4.0' },
  }, { prefix: 'p' });
  expect(r.added.map((a) => a.id).sort()).toEqual(['p-sfx-wave', 'p-ship']);
  expect(r.skipped.length).toBe(2);
  expect(lib.get('p-ship').type).toBe('model3d');
  const job = { assets: { s: { id: 's', kind: 'video', src: '/x.mp4', credits: { library: ['p-ship'], eox: true } } } };
  const { lines } = jobCredits(job, lib);
  expect(lines).toContain('"Ship" by A. Maker (CC BY 4.0)');
  expect(lines.some((l) => l.includes('EOX'))).toBe(true);
});

test('A6: licence names of Sketchfab and Creative Commons links; NC and ND stay blocked', () => {
  const risk = (l) => classifyLicense(l).risk;
  for (const l of ['CC Attribution', 'Creative Commons Attribution 4.0 International', 'https://creativecommons.org/licenses/by/4.0/', 'CC BY 3.0', 'Attribution']) expect([l, risk(l)]).toEqual([l, 'attribution']);
  for (const l of ['CC0 Public Domain', 'CC0', 'Creative Commons 0', 'http://creativecommons.org/publicdomain/zero/1.0/', 'Public Domain', 'https://creativecommons.org/publicdomain/mark/1.0/']) expect([l, risk(l)]).toEqual([l, 'none']);
  for (const l of ['CC Attribution-ShareAlike', 'https://creativecommons.org/licenses/by-sa/3.0/']) expect([l, risk(l)]).toEqual([l, 'share-alike']);
  for (const l of ['CC Attribution-NonCommercial', 'CC Attribution-NonCommercial-ShareAlike', 'CC Attribution-NoDerivs', 'CC Attribution-NonCommercial-NoDerivs', 'CC BY Non Commercial', 'https://creativecommons.org/licenses/by-nc/4.0/', 'https://creativecommons.org/licenses/by-nd/4.0', 'Free Standard', 'Editorial', '', undefined, 'attribution, personal use only', 'not public domain']) expect([l, risk(l)]).toEqual([l, 'blocked']);
});

test('A6: a folder of parts with a separate licence list, other extensions, LICENSES.md, long sounds', async () => {
  const { importZip, parseLicensesMd } = await import('./lib/importZip.mjs');
  const { spawnSync } = await import('node:child_process');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-')), src = path.join(d, 'src'), pack = path.join(d, 'pack');
  for (const x of ['sfx', 'sounds', 'calm']) fs.mkdirSync(path.join(src, x), { recursive: true }); fs.mkdirSync(pack);
  const tone = (f, s) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=duration=${s}`, f]);
  tone(path.join(src, 'sfx/whoosh_0.ogg'), 1); tone(path.join(src, 'sounds/wind_long.ogg'), 8); tone(path.join(src, 'calm/song.ogg'), 8); tone(path.join(src, 'sounds/listed.ogg'), 1);
  fs.writeFileSync(path.join(src, 'cube.obj'), 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
  const zip = (n, files) => spawnSync('python3', ['-I', '-c', 'import sys,zipfile,os; z=zipfile.ZipFile(sys.argv[1],"w"); [z.write(os.path.join(sys.argv[2],f),f) for f in sys.argv[3:]]; z.close()', path.join(pack, n), src, ...files]);
  zip('part1.zip', ['sfx/whoosh_0.ogg', 'sounds/wind_long.ogg']); zip('part2.zip', ['calm/song.ogg', 'sounds/listed.ogg', 'cube.obj']);
  fs.writeFileSync(path.join(pack, 'pack_licenses.json'), JSON.stringify({ 'whoosh_0.wav': { license: 'CC0', author: 'A' }, 'wind_long.wav': { license: 'CC0 Public Domain' }, 'song.ogg': { license: 'CC0', mood: 'calm' }, 'cube.obj': { license: 'CC Attribution', author: 'C' } }));
  fs.writeFileSync(path.join(pack, 'LICENSES.md'), '# Licences\n\n| File | Title | Author | License | URL |\n|---|---|---|---|---|\n| `listed.ogg` | Listed | Dee | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | https://example.org/l |\n');
  const lib = tmp(), r = await importZip(lib, pack);
  const by = Object.fromEntries(r.added.map((a) => [a.id, a.tags]));
  expect(by['sfx-whoosh-0']).toContain('sfx');
  expect(by['sfx-wind-long']).toEqual(expect.arrayContaining(['sfx', 'ambience']));
  expect(by['music-song']).toEqual(expect.arrayContaining(['music', 'calm']));
  expect(lib.get('sfx-listed')).toMatchObject({ creator: 'Dee', source_url: 'https://example.org/l', attribution: '"Listed" by Dee (CC BY 4.0) https://example.org/l' });
  if (lib.get('cube')) { expect(lib.get('cube').file).toBe('media/model3d/cube.glb'); expect(fs.readFileSync(lib.filePath(lib.get('cube'))).subarray(0, 4).toString()).toBe('glTF'); }
  else expect(r.skipped.join()).toMatch(/need Blender/);
  // one part alone: its list lies beside it, or inside another part
  zip('snd.part01of02.zip', ['sounds/listed.ogg']);
  fs.writeFileSync(path.join(src, 'licenses.json'), JSON.stringify({ 'listed.ogg': { license: 'CC0', author: 'A' } })); zip('snd.part02of02.zip', ['sfx/whoosh_0.ogg', 'licenses.json']);
  expect((await importZip(tmp(), path.join(pack, 'snd.part01of02.zip'))).added.length).toBe(1);
  fs.copyFileSync(path.join(pack, 'part1.zip'), path.join(d, 'pack.part1.zip')); fs.copyFileSync(path.join(pack, 'pack_licenses.json'), path.join(d, 'pack_licenses.json'));
  expect((await importZip(tmp(), path.join(d, 'pack.part1.zip'))).added.length).toBe(2);
  expect(parseLicensesMd('- `hit.wav`: "Hit" by Eve (CC-BY-NC 4.0) https://x.y/z')['hit.wav']).toMatchObject({ license: 'CC-BY-NC 4.0', author: 'Eve' });
}, 120000);

test('A6: sketchfab keeps only free licences and asks for the GLB link late; polyhaven HDRI and textures', async () => {
  const env = { SKETCHFAB_API_KEY: 'k' }, m = (uid, label) => ({ uid, name: uid, viewerUrl: `https://sketchfab.com/${uid}`, license: { label }, user: { displayName: 'Z' }, tags: [] });
  const r = await sources.sketchfab({ query: 'plane' }, { env, f: fake({ '/v3/search': { results: [m('a', 'CC Attribution'), m('b', 'CC Attribution-NonCommercial'), m('c', 'CC0 Public Domain')] }, '/v3/models/a/download': { glb: { url: 'https://x/a.glb' } } }) });
  expect(r.map((x) => [x.id, x.license])).toEqual([['sketchfab-a', 'by'], ['sketchfab-c', 'cc0']]);
  expect(await r[0].resolve_download()).toBe('https://x/a.glb');
  const h = await sources.polyhaven({ query: 'sky', type: 'hdri' }, { f: fake({ 'assets?t=hdris': { sky1: { name: 'Sky' } }, 'files/sky1': { hdri: { '2k': { hdr: { url: 'https://x/s.hdr' } } } } }) });
  expect(h[0]).toMatchObject({ type: 'hdri', download_url: 'https://x/s.hdr' });
  const t = await sources.polyhaven({ query: 'grass', type: 'texture' }, { f: fake({ 'assets?t=textures': { grass: { name: 'Grass' } }, 'files/grass': { Diffuse: { '2k': { jpg: { url: 'https://x/d.jpg' } } }, nor_gl: { '1k': { jpg: { url: 'https://x/n.jpg' } } } } }) });
  expect(t[0].download_files.map((x) => x.path)).toEqual(['color.jpg', 'normal.jpg']);
});

test('B7/B8: a 3D model is found by word, and Blender gets its front', async () => {
  const { blenderForward } = await import('./lib/library.mjs'); const lib = tmp();
  lib.add({ id: 'an225', type: 'model3d', title: 'Antonov', file: 'media/model3d/a.glb', license: 'cc0', source: 'test', tags: ['plane'], pose: { front: '-z', up: '+y', lengthM: 84, ground: 0, sure: 0.9, kind: 'plane' } }, Buffer.from('x'));
  lib.add({ id: 'sa', type: 'model3d', title: 'Helicopter', file: 'media/model3d/h.glb', license: 'by-sa', source: 'test', attribution: 'x', tags: ['helicopter'] }, Buffer.from('x'));
  expect(lib.model('plane').id).toBe('an225'); expect(lib.model('an225').id).toBe('an225'); expect(lib.model('helicopter')).toBeUndefined(); expect(lib.model('train')).toBeUndefined();
  expect(blenderForward(lib.model('plane').pose)).toBe('+Y'); expect(blenderForward({ front: '+z' })).toBe('-Y');
});

test('a LICENSES.md with one line per folder covers files by prefix or folder; a file without a line is skipped, not guessed', async () => {
  const { importZip } = await import('./lib/importZip.mjs');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'glob-')), lib = new Library(path.join(d, 'lib')), src = path.join(d, 'pack'); fs.mkdirSync(src);
  fs.writeFileSync(path.join(src, 'LICENSES.md'), '# 3D asset licences\n- quaternius/* : Quaternius (quaternius.com), CC0 1.0 public domain. Credit optional.\n- polyhaven/*  : Poly Haven (polyhaven.com), CC0 1.0 public domain.\n- badones/* : Someone, CC BY-NC 4.0\n');
  for (const f of ['TreeStump.png', 'polyhaven__axe__axe.png', 'badones__x.png']) fs.writeFileSync(path.join(src, f), 'x');
  const { added, skipped } = await importZip(lib, src);
  expect(added.map((a) => [a.creator, a.license]).sort()).toEqual([['Poly Haven', 'CC0 1.0']]);
  expect(skipped.join()).toContain('badones__x.png'); expect(skipped.join()).toMatch(/TreeStump\.png: no licence entry/);
  // unless the person says it themselves
  expect((await importZip(new Library(path.join(d, 'lib2')), src, { '*': { author: 'Quaternius', license: 'CC0 1.0' } })).added.map((a) => a.creator).sort()).toEqual(['Poly Haven', 'Quaternius']);
});

test('a ship nobody named is never a caravel; asked for by name it is', () => {
  const lib = Object.assign(Object.create(Library.prototype), { items: [{ id: 'caravel-ship', type: 'model3d', risk: 'none', tags: [] }], get(id) { return this.items.find((i) => i.id === id); }, filePath: () => '/' });
  expect(lib.model('ship', { auto: true })).toBeUndefined(); expect(lib.model('ship').id).toBe('caravel-ship'); expect(lib.model('caravel-ship', { auto: true }).id).toBe('caravel-ship');
});

const sound = (f, s, hz = 440) => { fs.mkdirSync(path.dirname(f), { recursive: true }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${s}`, '-ar', '8000', '-ac', '1', f]); };
test('fix A2/A4: packs side by side keep their own authors; music is music; nothing gets the 3D maker\'s licence', async () => {
  const { importZip } = await import('./lib/importZip.mjs'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-')), src = path.join(d, 'src'), pack = path.join(d, 'pack'); fs.mkdirSync(pack);
  sound(path.join(src, 'epic/Minima.ogg'), 169); sound(path.join(src, 'whoosh/494789_Jacket_Cloth.ogg'), 1); sound(path.join(src, 'whoosh/no_entry.ogg'), 1); sound(path.join(src, 'epic/Unlisted Song.ogg'), 40);
  const zip = (n, files) => spawnSync('python3', ['-I', '-c', 'import sys,zipfile,os; z=zipfile.ZipFile(sys.argv[1],"w"); [z.write(os.path.join(sys.argv[2],f),f) for f in sys.argv[3:]]; z.close()', path.join(pack, n), src, ...files]);
  zip('music_x_CCBY.part01of02.zip', ['epic/Minima.ogg', 'epic/Unlisted Song.ogg']); zip('sfx_y_CC0.part01of01.zip', ['whoosh/494789_Jacket_Cloth.ogg', 'whoosh/no_entry.ogg']);
  fs.writeFileSync(path.join(pack, 'LICENSES.md'), '- quaternius/* : Quaternius (quaternius.com), CC0 1.0 public domain.\n');
  fs.writeFileSync(path.join(pack, 'music_x_CCBY_credits.json'), JSON.stringify({ 'epic/Minima.opus': { title: 'Minima', license: 'CC BY 4.0', credit: '"Minima" Kevin MacLeod (incompetech.com) CC BY 4.0', artist: 'Kevin MacLeod' } }));
  fs.writeFileSync(path.join(pack, 'sfx_y_CC0_licenses.json'), JSON.stringify({ 'whoosh/494789_Jacket_Cloth.ogg': { id: 494789, name: 'Jacket Cloth', user: 'someone', license: 'http://creativecommons.org/publicdomain/zero/1.0/', url: 'https://freesound.org/s/494789/' } }));
  for (const input of [pack, path.join(pack, 'music_x_CCBY.part01of02.zip'), path.join(pack, 'sfx_y_CC0.part01of01.zip')]) {
    const lib = tmp(), r = await importZip(lib, input); expect(lib.items.some((i) => /quaternius/i.test(i.creator ?? ''))).toBe(false);
    if (!input.includes('sfx_y')) { const m = lib.get('music-minima'); expect(m).toMatchObject({ creator: 'Kevin MacLeod', license: 'CC BY 4.0', attribution_required: true }); expect(m.tags).toEqual(expect.arrayContaining(['music', 'epic'])); expect(m.tags).not.toContain('sfx'); expect(r.skipped.join()).toMatch(/Unlisted Song\.ogg: no licence entry/); }
    if (!input.includes('music_x')) { expect(lib.items.find((i) => /494789/.test(i.id))).toMatchObject({ creator: 'someone' }); expect(r.skipped.join()).toMatch(/no_entry\.ogg: no licence entry/); }
  }
}, 60000);

test('fix A2: repair-licenses finds the real authors, the rest is unknown and refused', async () => {
  const { repairItems } = await import('./lib/licenseRepair.mjs'), { jobCredits, creditProblems } = await import('./lib/credits.mjs'), { poolSfx } = await import('./lib/sfx.mjs');
  const lib = tmp(), bad = { type: 'audio', license: 'CC0 1.0', creator: 'Quaternius', source: 'import-zip:packs', source_url: 'https://quaternius.com' }, put = (id, title, duration, tags) => lib.add({ ...bad, id, title, duration, tags, file: `media/audio/${id}.ogg` }, Buffer.from('x'));
  const lengths = { 'Tempting Secrets': 0, 'The Chamber': 0, 'The Pyre': 0, Minima: 0, 'Night Break': 0, 'Oppressive Gloom': 0, 'Unanswered Questions': 0, Vanes: 0, 'Zap Beat': 0, 'Agnus Dei X': 0 }, { savedPieces, pieceFor } = await import('./lib/licenseRepair.mjs');
  for (const t of Object.keys(lengths)) put(`sfx-${t.toLowerCase().replace(/ /g, '-')}`, `${t}.opus`, pieceFor(t).seconds, ['sfx', 'ambience', 'epic']);
  put('sfx-494789-jacket', '494789_Jacket_Cloth.ogg', 1, ['sfx', 'whoosh']); put('sfx-777-drum', '777777_Drum.ogg', 1, ['sfx']); put('sfx-minima2', 'Minima.ogg', 3, ['sfx']);
  expect(savedPieces().size).toBeGreaterThan(1400);
  const done = repairItems(lib, { sounds: { 494789: { name: 'Jacket Cloth Rustle', user: 'someone', license: 'http://creativecommons.org/licenses/by/3.0/', url: 'https://freesound.org/s/494789/' }, 777777: { name: 'Rain', user: 'other', license: 'cc0' } } });
  expect(done.length).toBe(13);
  for (const t of Object.keys(lengths)) { const i = lib.get(`sfx-${t.toLowerCase().replace(/ /g, '-')}`); expect(i).toMatchObject({ creator: 'Kevin MacLeod', license: 'CC BY 4.0', attribution_required: true, tags: ['music', 'epic'] }); expect(jobCredits({ project: {}, audio: [{ id: i.id }] }, lib).lines.join()).toContain(`"${t}" Kevin MacLeod (incompetech.com)`); }
  expect(lib.get('sfx-494789-jacket')).toMatchObject({ creator: 'someone', attribution_required: true });
  for (const id of ['sfx-777-drum', 'sfx-minima2']) { expect(lib.get(id)).toMatchObject({ license: 'unknown', risk: 'blocked' }); expect(creditProblems({ project: {}, audio: [{ id }] }, lib).join()).toMatch(/unknown/); }
  expect(repairItems(lib, {}).length).toBe(0);
});
