import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { airAt, airOf, heardAt, hushEntries, hushEvents, placeEvents } from './lib/soundspace.mjs';
import { badMotif, inKey, keyOf, midi } from './lib/motif.mjs';
import * as mix from './lib/mixdown.mjs';

test('a sound comes from its side of the picture; far away it is duller', () => {
  assert.equal(heardAt(0.5, 0.5, 8).pan, 0); assert.ok(heardAt(0.05, 0.5, 8).pan < -0.5); assert.ok(heardAt(0.9, 0.5, 8).pan > 0.4); assert.ok(heardAt(0.5, 0.5, 2).far > 0.6); assert.equal(heardAt(0.5, 0.5, 8).far, 0);
  const ev = [{ t: 1, kind: 'pin' }, { t: 2, kind: 'vehicle:ship', dur: 2 }, { t: 1, kind: 'bed:wind', dur: 9 }], m = { start: 0, dur: 9, zoom: () => 8, things: [{ t: 1, dur: 0, at: () => [0.2, 0.5] }, { t: 2, dur: 2, vehicle: true, at: (t) => [t / 4, 0.5] }] };
  assert.equal(placeEvents(ev, [m]), 2); assert.ok(ev[0].pan < 0); assert.ok(Array.isArray(ev[1].pan) && ev[1].pan.at(-1)[1] > ev[1].pan[0][1]); assert.equal(ev[2].pan, undefined);
});
test('space is almost silent, clouds have wind, the ground has its own sound', () => {
  assert.ok(airAt(1).wind < 0.1 && airAt(1).ground === 0); assert.ok(airAt(7).wind > 0.9); assert.ok(airAt(13).ground === 1 && airAt(13).wind < 0.3);
  const l = airOf({ start: 2, dur: 4, zoom: (t) => 1 + t * 3 }, 'bed:sea'); assert.deepEqual(l.map((e) => e.kind), ['bed:wind', 'bed:sea']); assert.equal(airOf({ start: 0, dur: 4, zoom: () => 2 }, 'bed:sea').length, 1);
});
test('silence, then one deep hit; the background is cut out, a sound after it is not', () => {
  const e = hushEvents([{ t: 4.7, kind: 'pin' }, { t: 5, kind: 'hit' }, { t: 5.1, kind: 'pin' }, { t: 0, kind: 'bed:wind', dur: 9 }], 5); assert.deepEqual(e.map((x) => x.kind), ['pin', 'bed:wind', 'sub']);
  const a = [{ role: 'sfx', start: 0, duration: 9 }, { role: 'sfx', start: 5.1, duration: 1 }, { role: 'music', start: 0, duration: 9 }]; hushEntries(a, 5); assert.equal(a[0].dips.length, 1); assert.ok(!a[1].dips && !a[2].dips);
});
test('the notes go to the key of the music', () => {
  assert.equal(midi('A4'), 69); assert.equal(badMotif({ notes: ['H2', 'A3'] }) !== '', true); assert.equal(badMotif(true), '');
  assert.deepEqual(inKey(['A3', 'E4'], { root: 0, minor: true, sure: 0.9 }), ['C4', 'G4']); assert.deepEqual(inKey(['A3', 'E4'], { root: 0, minor: false, sure: 0.9 }), ['A3', 'E4']); assert.deepEqual(inKey(['A3', 'E4'], { root: 5, sure: 0.1 }), ['A3', 'E4']);
  const rate = 11025, pcm = Buffer.alloc(rate * 6 * 2), chord = [62, 65, 69, 74, 77, 62, 69]; for (let i = 0; i < rate * 6; i++) pcm.writeInt16LE(Math.round(chord.reduce((s, n) => s + Math.sin((2 * Math.PI * 440 * 2 ** ((n - 69) / 12) * i) / rate), 0) * 2500), i * 2);
  const k = keyOf(pcm, rate); assert.equal(k.root, 2); assert.equal(k.minor, true);
});
test('panning keeps the loudness on one speaker, and a curve can make a sound silent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pan-')), f = path.join(dir, 'a.wav'); spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:duration=2', '-ac', '2', '-ar', '48000', f]);
  const run = (x) => { const out = path.join(dir, `${Math.random()}.wav`); mix.mergeSfx([{ file: f, start: 0, duration: 2, volume: 0.5, role: 'sfx', ...x }], 2, out); const b = spawnSync('ffmpeg', ['-v', 'error', '-i', out, '-f', 'f32le', '-ac', '2', '-ar', '48000', '-'], { maxBuffer: 1 << 26 }).stdout; let l = 0, r = 0, m = 0, late = 0; for (let i = 0; i + 8 <= b.length; i += 8) { const a = b.readFloatLE(i), c = b.readFloatLE(i + 4); l += a * a; r += c * c; m += ((a + c) / 2) ** 2; if (i > b.length * 0.75) late += a * a; } return { l, r, m, late }; };
  const plain = run({}), side = run({ pan: 0.6 }), gone = run({ curve: [[0, 1], [1, 0]] }), far = run({ far: 1 });
  assert.ok(side.r > side.l * 4); assert.ok(Math.abs(side.m / plain.m - 1) < 0.05); assert.ok(gone.late < 1e-6 && gone.l > 0); assert.ok(far.l < plain.l * 0.2); fs.rmSync(dir, { recursive: true });
});
