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
  const r = importZip(lib, zip, {
    'ship.glb': { name: 'Ship', author: 'A. Maker', license: 'CC-BY-4.0', url: 'https://example.org/ship', credit: '"Ship" by A. Maker (CC BY 4.0)' },
    'wave.ogg': { name: 'Wave', author: 'B', license: 'CC0' },
    'chirp.opus': { name: 'Chirp', author: 'C', license: 'CC-BY-NC-4.0' },
  }, { prefix: 'p' });
  expect(r.added.map((a) => a.id).sort()).toEqual(['p-music-wave', 'p-ship']);
  expect(r.skipped.length).toBe(2);
  expect(lib.get('p-ship').type).toBe('model3d');
  const job = { assets: { s: { id: 's', kind: 'video', src: '/x.mp4', credits: { library: ['p-ship'], eox: true } } } };
  const { lines } = jobCredits(job, lib);
  expect(lines).toContain('"Ship" by A. Maker (CC BY 4.0)');
  expect(lines.some((l) => l.includes('EOX'))).toBe(true);
});
