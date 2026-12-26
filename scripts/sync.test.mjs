import { test, expect, describe } from 'bun:test';
import { splitSentences, alignSentences } from './lib/sync.mjs';
import { buildAudio } from './lib/audio.mjs';
test('splits Hindi and English sentences', () => {
  expect(splitSentences('नमस्ते दोस्तो। आज क्या है? Good! ok')).toEqual(['नमस्ते दोस्तो।', 'आज क्या है?', 'Good!', 'ok']);
});
test('aligns sentences monotonically inside speech', () => {
  const al = alignSentences(['aaaa', 'bbbbbbbb'], [{ start: 1, end: 2 }, { start: 3, end: 5 }]);
  expect(al[0].start).toBe(1);
  expect(al[1].end).toBe(5);
  expect(al[0].end).toBeLessThanOrEqual(al[1].start + 1e-6);
});
test('ducking graph only when voice+music', () => {
  expect(buildAudio([{ file: 'a', role: 'music' }], 5).filter).not.toContain('sidechaincompress');
  expect(buildAudio([{ file: 'a', role: 'music' }, { file: 'b', role: 'voice' }], 5).filter).toContain('sidechaincompress');
  expect(buildAudio([], 5)).toBeNull();
});
import { wordsFromAsr, findWord, alignWords } from './lib/sync.mjs';
test('whisper json + word cues', () => {
  const w = wordsFromAsr({ segments: [{ words: [{ word: ' In', start: 0, end: 0.2 }, { word: ' 1809,', start: 0.3, end: 0.8 }, { word: ' 1809', start: 2, end: 2.5 }] }] });
  expect(w.length).toBe(3);
  expect(findWord(w, '1809').start).toBe(0.3);
  expect(findWord(w, '1809', 1).start).toBe(2);
  expect(findWord(w, 'nope')).toBeNull();
});
test('script words land inside speech', () => {
  const al = alignWords('one two three four', [{ start: 0.5, end: 2.5 }]);
  expect(al.length).toBe(4); expect(al[0].start).toBeGreaterThanOrEqual(0.5); expect(al[3].end).toBeLessThanOrEqual(2.5 + 1e-6);
});

// ---- sfx ----
import { sceneEvents, sfxEntries, whooshFor, ensureSynthPack, SYNTH } from './lib/sfx.mjs';
import { Library } from './lib/library.mjs';
import os from 'node:os'; import pth from 'node:path'; import fsx from 'node:fs'; import { spawnSync } from 'node:child_process';

test('sceneEvents: camera kick -> sized whoosh before the landing, pins pop, countries ding', () => {
  const ev = sceneEvents({ type: 'geo', spec: { camera: [{ t: 0, center: [0, 50], zoom: 3 }, { t: 3, center: [-63, 45], zoom: 7, ease: 'kick', dur: 2 }], pins: [{ t: 4, at: [0, 0] }], countries: [{ name: 'Canada', t: 1 }] } }, 10);
  const kinds = ev.map((e) => `${e.kind}@${e.t.toFixed(1)}`);
  expect(kinds).toContain('move:l@11.1');   // starts at (3 - 2*0.95) + 10
  expect(kinds).toContain('pin@14.0');
  expect(kinds).toContain('ding@11.0');
  expect(whooshFor({ dzoom: 0.5, dist: 3 })).toBe('whoosh_s');
});

test('sfx pack is generated, normalised, mixed into a loudnorm -14 LUFS track', () => {
  const lib = new Library(fsx.mkdtempSync(pth.join(os.tmpdir(), 'sfx-')));
  expect(ensureSynthPack(lib).length).toBe(Object.keys(SYNTH).length);
  for (const n of Object.keys(SYNTH)) {   // every sound, mono source or stereo, peaks at -3 dB
    const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', pth.join(lib.root, `media/sfx/sfx-synth-${n}.wav`), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    expect(Math.abs(Number(/max_volume: (-?[\d.]+)/.exec(log)[1]) + 3)).toBeLessThan(0.4);
  }
  const entries = sfxEntries(lib, [{ t: 0.5, kind: 'cut' }, { t: 0.55, kind: 'cut' }, { t: 1.2, kind: 'boom' }, { t: 2, kind: 'pop' }]);
  expect(entries.length).toBe(3);           // second cut is inside the 0.3s gap -> dropped
  const a = buildAudio(entries, 4);
  expect(a.filter).toContain('loudnorm=I=-14');
  const out = pth.join(lib.root, 'mix.m4a');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=4', ...a.inArgs, '-filter_complex', a.filter, '-map', '0:v', '-map', a.map, '-t', '4', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', out], { encoding: 'utf8' });
  expect(r.status).toBe(0);
  const m = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', out, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  expect(Number(/max_volume: (-?[\d.]+)/.exec(m)[1])).toBeLessThan(0);
  const berg = sceneEvents({ type: 'blender', dur: 7, spec: { objects: [{ kind: 'cut', model: 'iceberg', reveal: 5, revealTime: 1, count: [2, 4], parts: {} }] } }).map((x) => `${x.kind}@${x.t}`);
  for (const k of ['eraser@5', 'ding@6', 'ruler@2', 'number@4']) expect(berg).toContain(k);
  const shot = (o) => sceneEvents({ type: 'blender', dur: 6, spec: { objects: [{ kind: 'shot', ...o }] } }).map((x) => x.kind); expect(shot({ model: 'scan' })).toContain('scan'); expect(shot({ model: 'helicopter', place: 'arctic' })).toEqual(expect.arrayContaining(['bed:heli', 'bed:ice'])); expect(shot({ model: 'size', to: { distance: 700 } }).filter((k) => k === 'ruler').length).toBe(3);
}, 30000);   // makes 31 sounds with ffmpeg

import { segmentRanges, segmentHash } from './lib/segcache.mjs';
test('segment cache: only the changed scene gets a new hash', () => {
  const mk = (txt) => ({ project: { duration: 12, segments: [4, 8], tracks: [
    { id: 'v', type: 'video', clips: [0, 4, 8].map((s) => ({ id: 'c' + s, assetId: 'a', startTime: s, duration: 4 })) },
    { id: 't', type: 'text', clips: [{ id: 'x', startTime: 5, duration: 1, textStyle: { content: txt } }] }] }, assets: { a: { id: 'a' } } });
  const A = mk('hello'), B = mk('hellp'), r = segmentRanges(A, 12);
  expect(r.length).toBe(3);
  const hs = (j) => r.map(([a, b]) => segmentHash(j, a, b));
  expect(hs(A)[0]).toBe(hs(B)[0]); expect(hs(A)[1]).not.toBe(hs(B)[1]); expect(hs(A)[2]).toBe(hs(B)[2]);
});

import { placeCaption, captionBox, SAFE_Y, textZoneProblems, textBoxPx } from './lib/safezone.mjs';
test('placeCaption: stays in the safe band and moves away from avoid boxes', () => {
  expect(placeCaption({ want: 'bottom' })).toBeLessThanOrEqual(SAFE_Y[1] * 100);
  expect(placeCaption({ want: 'top' })).toBeGreaterThanOrEqual(SAFE_Y[0] * 100);
  const avoid = [{ x: 0, y: 55, w: 100, h: 20 }], y = placeCaption({ want: 66, avoid });
  const b = captionBox(20, 54, y); expect(b.y + b.h <= 55 || b.y >= 75).toBe(true);
});

describe('textZoneProblems (shared by qa.mjs and pack.mjs)', () => {
  const st = (o) => ({ content: 'a long green peninsula', fontSize: 54, x: 45, y: 66, maxWidth: 76, animation: 'karaoke', ...o });
  test('default karaoke caption is inside the safe area', () => { expect(textZoneProblems(st(), 1080, 1920)).toEqual([]); });
  test('caption pushed right touches the button rail', () => { expect(textZoneProblems(st({ x: 70 }), 1080, 1920)).toContain('right buttons'); });
  test('caption low on screen hits the bottom zone', () => { expect(textZoneProblems(st({ y: 86 }), 1080, 1920)).toContain('bottom title/description'); });
  test('box is capped at maxWidth like the compositor', () => { const b = textBoxPx(st({ content: 'x'.repeat(80) }), 1080, 1920); expect(b.x1 - b.x0).toBeLessThanOrEqual(1080 * 0.76 + 1); });
});

test('C8: sounds by meaning: recordings first, never one file twice in a row, quiet starts cut, backgrounds last as long as the scene', () => {
  const lib = new Library(fsx.mkdtempSync(pth.join(os.tmpdir(), 'sfx-'))); ensureSynthPack(lib);
  const pops = sfxEntries(lib, [0, 1, 2, 3, 4, 5].map((t) => ({ t, kind: 'pop' })));
  for (let i = 1; i < pops.length; i++) expect(pops[i].id).not.toBe(pops[i - 1].id);
  expect(sfxEntries(lib, [{ t: 0, kind: 'bed:sea', dur: 5 }])[0]).toMatchObject({ id: 'sfx-synth-bed_sea', duration: 5 });   // no recording: the stand-in
  expect(sfxEntries(lib, [{ t: 0, kind: 'cheer' }])).toEqual([]);
  const add = (id, tags, af, d) => { const file = `media/sfx/${id}.wav`; spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=440:duration=${d}`, '-af', af, pth.join(lib.root, file)]); lib.add({ id, type: 'audio', title: id, file, license: 'cc0', source: 't', creator: 't', tags: ['sfx', ...tags], duration: d }); };
  add('jet0', ['jet_flyby'], 'volume=0.05,adelay=700', 8); add('sea', ['waves'], 'volume=0.5', 3); add('horn', ['ship_horn'], 'volume=1', 2);
  const e = sfxEntries(lib, [{ t: 1, kind: 'vehicle:airliner' }, { t: 3, kind: 'vehicle:cargo_ship' }, { t: 3, kind: 'bed:sea', dur: 7 }], { end: 9 });
  expect(e.map((x) => x.id).sort()).toEqual(['horn', 'jet0', 'sea']);
  const jet = e.find((x) => x.id === 'jet0'), sea = e.find((x) => x.id === 'sea');
  expect(jet.offset).toBeGreaterThan(0.6); expect(jet.duration).toBeLessThanOrEqual(6); expect(jet.volume).toBeGreaterThan(1);
  expect(sea).toMatchObject({ duration: 6, loop: true });
  const cut = sceneEvents({ type: 'blender', dur: 5, spec: { objects: [{ kind: 'cut', model: 'trench', parts: { floor: { label: 'Floor', t: 2 } } }] } }, 10);
  expect(cut).toContainEqual({ t: 10, kind: 'bed:under', dur: 5 }); expect(cut).toContainEqual({ t: 12, kind: 'key' });
  const berg = sceneEvents({ type: 'blender', dur: 7, spec: { objects: [{ kind: 'cut', model: 'iceberg', reveal: 5, revealTime: 1, count: [2, 4], parts: {} }] } }).map((x) => `${x.kind}@${x.t}`);
  for (const k of ['eraser@5', 'ding@6', 'ruler@2', 'number@4']) expect(berg).toContain(k);
  const shot = (o) => sceneEvents({ type: 'blender', dur: 6, spec: { objects: [{ kind: 'shot', ...o }] } }).map((x) => x.kind); expect(shot({ model: 'scan' })).toContain('scan'); expect(shot({ model: 'helicopter', place: 'arctic' })).toEqual(expect.arrayContaining(['bed:heli', 'bed:ice'])); expect(shot({ model: 'size', to: { distance: 700 } }).filter((k) => k === 'ruler').length).toBe(3);
}, 30000);   // makes 31 sounds with ffmpeg

test('fix A5: density high: two effects a second, no holes, no file twice in 5 s, big moments in layers, all of it 5 to 8 dB under the voice', async () => {
  const { planSfx, soundMarks, sfxStats, checkSound, LABEL_PEAK_DB, SFX_BOOST, SFX_PEAK_DB } = await import('./lib/sfx.mjs'), amp = (db) => 10 ** (db / 20);
  const lib = new Library(fsx.mkdtempSync(pth.join(os.tmpdir(), 'sfx-'))); ensureSynthPack(lib);
  const add = (tag, n) => { for (let i = 0; i < n; i++) { const id = `r-${tag}-${i}`, file = `media/sfx/${id}.wav`; spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=${300 + i * 90}:duration=0.6:r=22050`, '-af', `volume=${0.2 + 0.1 * (i % 5)}`, pth.join(lib.root, file)]); lib.add({ id, type: 'audio', title: id, file, license: 'cc0', source: 't', creator: 't', tags: ['sfx', tag], duration: 0.6 }); } };
  for (const t of ['pop', 'whoosh', 'swoosh_fast', 'ui_click', 'transition_swish', 'page_turn', 'drill']) add(t, 6);
  const ev = [{ t: 0, kind: 'bed:wind', dur: 20 }, { t: 6, kind: 'cut' }, { t: 9, kind: 'pin' }, { t: 12, kind: 'hit' }, { t: 14.4, kind: 'drill', dur: 0.5, own: true }], phrases = [0.2, 1.3, 2.6, 4, 5.1, 7, 8.2, 10.3], total = 20, speech = [{ start: 0, end: 12.8 }];
  const count = (density) => sfxEntries(lib, planSfx(ev, { density, total, phrases }), { end: total, speech }).filter((e) => !e.bed).length;
  const out = sfxEntries(lib, planSfx(ev, { density: 'high', total, phrases }), { end: total, speech, voiceDb: -20 }), st = sfxStats(out, total);
  expect(st.perSecond).toBeGreaterThanOrEqual(2); expect(st.holes).toEqual([]); expect(st.repeats).toEqual([]);
  expect(count('low')).toBeLessThan(count('normal')); expect(count('normal')).toBeLessThan(out.length);
  const near = (kind, t) => out.some((e) => e.kind === kind && Math.abs(e.start - t) < 0.15); expect([near('riser', 10.7), near('hit', 12), near('sub', 12), near('tail', 12.1)]).toEqual([true, true, true, true]);
  expect(out.find((e) => e.kind === 'drill')).toMatchObject({ duration: 0.5 }); expect(out.find((e) => e.kind === 'pin').id).toMatch(/^r-pop/);   // the recording, not the synth
  for (const e of out.filter((x) => !x.bed && x.start < 11.5)) { const m = soundMarks(lib, lib.get(e.id)), under = -20 - 20 * Math.log10(e.volume * m.loud); const top = amp(e.pop || /^(textpop|key)$/.test(e.kind) ? LABEL_PEAK_DB : SFX_PEAK_DB); expect(under).toBeGreaterThan(4.9); expect(e.volume * m.hit).toBeLessThan(top * 1.02); if (e.volume * m.hit < top * 0.98 && e.volume < SFX_BOOST) expect(under).toBeLessThan(8.1); }
  expect(st.pops).toBeGreaterThan(0); expect(st.popsClose).toEqual([]);
  // 12 pins in 3 seconds: a pop at most every 1.1 s, soft air for the others
  const many = sfxEntries(lib, Array.from({ length: 12 }, (_, i) => ({ t: 1 + i * 0.25, kind: 'pin' })), { end: 9 }), pops = many.filter((e) => e.pop).map((e) => e.start); expect(many.length).toBeGreaterThan(9); expect(pops.length).toBe(3); for (let i = 1; i < pops.length; i++) expect(pops[i] - pops[i - 1]).toBeGreaterThan(1.09);
  // a scene that asks for its pops gets them, and the automatic ones keep away from it
  const own = sfxEntries(lib, [{ t: 2, kind: 'pop' }, { t: 2.6, kind: 'pop', own: true }], { end: 9 }); expect(own.map((e) => !!e.pop)).toEqual([false, true]);
  expect(checkSound(lib, 'drill')).toBe(''); expect(checkSound(lib, 'stamp')).toBe(''); expect(checkSound(lib, 'kazoo')).toMatch(/not known/);
}, 60000);

test('sounds that hurt: scraping, piezo, scissors, knife, eraser and scratch only when a scene asks; quiet recordings at most 2x louder', async () => {
  const { HARSH, POPPY, soundMarks } = await import('./lib/sfx.mjs'), lib = new Library(fsx.mkdtempSync(pth.join(os.tmpdir(), 'sfx-')));
  const add = (id, title, tag, vol) => { const file = `media/sfx/${id}.wav`; fsx.mkdirSync(pth.join(lib.root, 'media/sfx'), { recursive: true }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=440:duration=0.6:r=22050', '-af', `volume=${vol}`, pth.join(lib.root, file)]); lib.add({ id, type: 'audio', title, file, license: 'cc0', source: 't', creator: 't', tags: ['sfx', tag], duration: 0.6 }); };
  add('a', '1234_Scissors_Cut.ogg', 'whoosh', 1); add('b', 'knife scraping', 'whoosh', 1); add('c', 'soft air', 'whoosh', 0.02); add('d', 'Beer can opening', 'air_rush', 1);
  expect(sfxEntries(lib, [0, 6, 12, 18].map((t) => ({ t: t + 1, kind: 'cut' }))).map((e) => e.id)).toEqual(['c', 'c', 'c', 'c']); expect(sfxEntries(lib, [1, 2, 3].map((t) => ({ t, kind: 'cut', own: true }))).map((e) => e.id).sort()).toEqual(['a', 'b', 'c']);
  const [q] = sfxEntries(lib, [{ t: 1, kind: 'cut' }]); expect(q.volume).toBe(2); expect(soundMarks(lib, lib.get('c')).peak).toBeLessThan(0.01);
  for (const w of ['-eraser-', '-chalk-scratching-', '-piezo-']) expect(HARSH.test(w)).toBe(true); expect(HARSH.test('-skyscraper-')).toBe(false); expect(POPPY.test('-pill-bottle-')).toBe(true); expect(POPPY.test('-popular-')).toBe(false);
}, 20000);

test('fix A5: words that sound the same are the same; a covered word is found', async () => {
  const { wordDiff } = await import('./lib/mixcheck.mjs'); const w = (t) => t.split(' ');
  expect(wordDiff(w('It was Neverland. It was dirt'), w('it was never land, it was dirt'))).toEqual([]); expect(wordDiff(w('they drilled into the ice'), w('they drilled the rice'))).toEqual([{ voice: 'into', mix: '' }, { voice: 'ice', mix: 'rice' }]);
});

test('every self-made sound is as long as the library says', async () => {
  const { SYNTH, synthesize, checkSynthFile } = await import('./lib/sfx.mjs'), d = fsx.mkdtempSync(pth.join(os.tmpdir(), 'synth-')), bad = [];
  for (const n of Object.keys(SYNTH)) { const f = pth.join(d, `${n}.wav`); synthesize(n, f); const p = checkSynthFile(f, SYNTH[n].dur); if (p) bad.push(`${n}: ${p}`); }
  fsx.rmSync(d, { recursive: true, force: true }); expect(bad).toEqual([]);
}, 60000);
