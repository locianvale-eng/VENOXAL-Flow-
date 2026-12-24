import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaAsset } from '../types/studio';
import { guessAudioRole, soundShape } from './audioRole';
import { addPower, duckingPlan, envelopeFor } from './ducking';
import { createInitialProject } from './initialProject';
import { mediaKindFromName, placeImportedMedia } from './mediaImport';

const rate = 8000;
const talk = (sec: number) => Float32Array.from({ length: sec * rate }, (_, i) => ((i / rate) % 3 < 0.5 ? 0 : 0.4 * Math.sin(i / 6)));
const tune = (sec: number) => Float32Array.from({ length: sec * rate }, (_, i) => 0.3 * Math.sin(i / 9));

test('every sound type is known by its ending, also with an empty or wrong type', () => {
  for (const e of ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac']) { assert.equal(mediaKindFromName(`x.${e}`, ''), 'audio'); assert.equal(mediaKindFromName(`X.${e.toUpperCase()}`, 'video/ogg'), 'audio'); }
});
test('voice, music and effects are told apart by name, then by pauses and length', () => {
  assert.equal(guessAudioRole('AUD-20261224-WA0001.opus', soundShape(tune(20), rate)), 'voice');
  assert.equal(guessAudioRole('epic_music.mp3', soundShape(talk(20), rate)), 'music');
  assert.equal(guessAudioRole('whoosh 02.wav', soundShape(tune(20), rate)), 'sfx');
  assert.equal(guessAudioRole('file1.m4a', soundShape(talk(65), rate)), 'voice');
  assert.equal(guessAudioRole('file2.m4a', soundShape(tune(90), rate)), 'music');
  assert.equal(guessAudioRole('file3.m4a', soundShape(tune(2), rate)), 'sfx');
});
test('a 65 s voice and 90 s music keep their full length, each on its own track', () => {
  const a = (id: string, duration: number, audioRole: MediaAsset['audioRole']): MediaAsset => ({ id, name: id, kind: 'audio', duration, audioRole });
  let p = createInitialProject();
  p = placeImportedMedia(p, [{ asset: a('v', 65, 'voice'), kind: 'audio' }], { track: 'audio', startTime: 0 }, 's1').project;
  p = placeImportedMedia(p, [{ asset: a('m', 90, 'music'), kind: 'audio' }], { track: 'audio', startTime: 0 }, 's2').project;
  const of = (id: string) => p.tracks.flatMap((t) => t.clips.map((c) => ({ t, c }))).find((x) => x.c.assetId === id)!;
  assert.equal(of('v').c.duration, 65); assert.equal(of('m').c.duration, 90); assert.notEqual(of('v').t.id, of('m').t.id); assert.ok(p.duration >= 90);
  assert.equal(of('v').c.audioRole, 'voice');
});
test('music goes about 22 dB under the voice and comes up in long pauses', () => {
  const v = envelopeFor(20), m = envelopeFor(20);
  addPower(v, tune(5), rate, { start: 2, offset: 0, duration: 5, speed: 1, volume: 1 });
  addPower(v, tune(5), rate, { start: 12, offset: 0, duration: 5, speed: 1, volume: 1 });
  addPower(m, tune(20), rate, { start: 0, offset: 0, duration: 20, speed: 1, volume: 1 });
  const plan = duckingPlan(v, m), at = (t: number) => plan.filter((p) => p.t <= t).pop()!.gain, db = (g: number) => 20 * Math.log10(g);
  assert.ok(Math.abs(db(at(4)) + 22) < 1.5); assert.ok(Math.abs(db(at(10)) + 11) < 1.5); assert.ok(Math.abs(db(at(14)) + 22) < 1.5); assert.equal(plan.length, 5);
  assert.deepEqual(duckingPlan(envelopeFor(5), m), []);
});
