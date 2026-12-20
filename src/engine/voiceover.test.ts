import test from 'node:test';
import assert from 'node:assert/strict';
import {
  layoutVoiceLines,
  placeVoiceover,
  splitScript,
  voiceCaptionCues,
  VOICEOVER_CAPTION_TRACK_LABEL,
  VOICEOVER_TRACK_LABEL,
} from './voiceover';
import { createInitialProject } from './initialProject';
import { placeImportedMedia } from './mediaImport';
import type { MediaAsset, StudioProject } from '../types/studio';

const wav = (id: string, duration: number): MediaAsset => ({ id, name: `${id}.wav`, kind: 'audio', objectUrl: 'blob:x', duration });
const music: MediaAsset = { id: 'm', name: 'song.mp3', kind: 'audio', objectUrl: 'blob:m', duration: 30 };
const clipVideo: MediaAsset = { id: 'v', name: 'beach.mp4', kind: 'video', objectUrl: 'blob:v', duration: 10 };

function withFootageAndMusic(): StudioProject {
  return placeImportedMedia(
    createInitialProject(),
    [
      { asset: clipVideo, kind: 'video' },
      { asset: music, kind: 'audio' },
    ],
    { replace: true },
    't'
  ).project;
}

test('splitScript: sentences, Hindi danda, line breaks and long sentences', () => {
  assert.deepEqual(splitScript('Hello there. How are you?  Fine!'), ['Hello there.', 'How are you?', 'Fine!']);
  assert.deepEqual(splitScript('नमस्ते दोस्तों। आज हम गोवा चलेंगे।'), ['नमस्ते दोस्तों।', 'आज हम गोवा चलेंगे।']);
  assert.deepEqual(splitScript('First line\n\nSecond line'), ['First line', 'Second line']);
  assert.deepEqual(splitScript('Wait... what?!'), ['Wait...', 'what?!']);
  const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ') + ', and then the end.';
  const parts = splitScript(long, 120);
  assert.ok(parts.length >= 3);
  assert.ok(parts.every((p) => p.length <= 120));
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), long);
  assert.deepEqual(splitScript('  \n ... \n'), []);
});

test('layoutVoiceLines plays lines one after another with a pause', () => {
  assert.deepEqual(layoutVoiceLines([1.5, 2, 0.75], 1, 0.25), [
    { start: 1, duration: 1.5 },
    { start: 2.75, duration: 2 },
    { start: 5, duration: 0.75 },
  ]);
});

test('voiceCaptionCues stay inside each spoken line and never overlap', () => {
  const lines = [
    { text: 'Welcome to the beach of Goa.', start: 0.5, duration: 2 },
    { text: 'Here the sun sets late and the water is warm all year long.', start: 2.75, duration: 3.5 },
  ];
  const cues = voiceCaptionCues(lines, '9:16');
  assert.ok(cues.length >= 2);
  assert.equal(cues[0].start, 0.5);
  assert.ok(cues.every((c, i) => i === 0 || c.start >= cues[i - 1].end - 1e-9));
  assert.ok(cues[cues.length - 1].end <= 6.25 + 1e-6);
  // A cue never mixes words from two lines.
  assert.ok(!cues.some((c) => c.text.includes('Goa.') && c.text.includes('Here')));
  assert.ok(cues.every((c) => c.text.split('\n').every((l) => l.length <= 24 || !l.includes(' '))));
});

test('placeVoiceover adds voice clips, captions and ducks the music', () => {
  const project = withFootageAndMusic();
  const res = placeVoiceover(
    project,
    [
      { asset: wav('a', 2), line: { text: 'Welcome to Goa.', start: 0.3, duration: 2 } },
      { asset: wav('b', 1.5), line: { text: 'Lets go!', start: 2.55, duration: 1.5 } },
    ],
    { duckOthersTo: 0.2 },
    's1'
  );
  const voice = res.project.tracks.find((t) => t.label === VOICEOVER_TRACK_LABEL)!;
  assert.equal(voice.type, 'audio');
  assert.deepEqual(voice.clips.map((c) => [c.startTime, c.duration, c.assetId]), [
    [0.3, 2, 'a'],
    [2.55, 1.5, 'b'],
  ]);
  const caps = res.project.tracks.find((t) => t.label === VOICEOVER_CAPTION_TRACK_LABEL)!;
  assert.ok(caps.clips.length >= 2);
  assert.ok(caps.clips.every((c) => c.kind === 'text' && c.textStyle?.content));
  const musicClip = res.project.tracks.flatMap((t) => t.clips).find((c) => c.assetId === 'm')!;
  assert.equal(musicClip.volume, 0.2);
  assert.equal(res.voiceEnd, 4.05);
  assert.deepEqual(res.notes.filter((n) => n.includes('picture ends')), []);

  // Again with replace: the old voiceover and captions go, no tracks stack up.
  const again = placeVoiceover(res.project, [{ asset: wav('c', 12), line: { text: 'Much longer line.', start: 0, duration: 12 } }], { captions: false }, 's2');
  assert.equal(again.project.tracks.filter((t) => t.label === VOICEOVER_TRACK_LABEL).length, 1);
  assert.deepEqual(again.project.tracks.find((t) => t.label === VOICEOVER_TRACK_LABEL)!.clips.map((c) => c.assetId), ['c']);
  assert.ok(!again.project.tracks.some((t) => t.label === VOICEOVER_CAPTION_TRACK_LABEL));
  assert.ok(again.notes.some((n) => n.includes('picture ends at 10')));
});
