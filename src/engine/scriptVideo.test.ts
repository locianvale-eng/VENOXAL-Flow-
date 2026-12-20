import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScriptVideo, SCRIPT_VIDEO_PREFIX } from './scriptVideo';
import { createInitialProject } from './initialProject';
import { VOICEOVER_CAPTION_TRACK_LABEL, VOICEOVER_TRACK_LABEL } from './voiceover';
import type { MediaAsset } from '../types/studio';

const wav = (id: string, duration: number): MediaAsset => ({ id, name: `${id}.wav`, kind: 'audio', objectUrl: 'blob:x', duration });
const photo = (id: string): MediaAsset => ({ id, name: `${id}.jpg`, kind: 'image', objectUrl: 'blob:p', duration: 3600 });
const video = (id: string, duration: number): MediaAsset => ({ id, name: `${id}.mp4`, kind: 'video', objectUrl: 'blob:v', duration });
const music: MediaAsset = { id: 'song', name: 'song.mp3', kind: 'audio', objectUrl: 'blob:m', duration: 5 };

function build(extra = {}) {
  return buildScriptVideo(
    createInitialProject(),
    [
      {
        voice: [
          { asset: wav('l1', 2), text: 'गोवा भारत का सबसे छोटा राज्य है।', duration: 2 },
          { asset: wav('l2', 1.5), text: 'यहाँ के समुद्र तट बहुत सुंदर हैं।', duration: 1.5 },
        ],
        media: [photo('p1'), photo('p2')],
        onScreenText: 'गोवा',
      },
      { voice: [{ asset: wav('l3', 3), text: 'Come visit soon.', duration: 3 }], media: [video('v1', 2)] },
    ],
    { title: 'Goa', endText: 'Follow for more', music, aspectRatio: '9:16', resolution: '1080p', gradeId: 'cinematic', ...extra },
    's'
  );
}

test('scenes are timed to their voice, back to back, with title lead-in and end card', () => {
  const res = build();
  const p = res.project;
  assert.equal(p.exportSettings.aspectRatio, '9:16');
  assert.equal(p.activeFilterPreset, 'cinematic');
  assert.equal(p.title, 'Goa');
  // lead-in 1.6, line 2 s, gap 0.25, line 1.5 s, scene gap 0.35 -> scene 1 ends at 5.7
  assert.deepEqual(res.scenes.map((s) => [s.start, s.duration]), [
    [0, 5.7],
    [5.7, 3.35],
  ]);
  assert.equal(res.durationSec, 11.05); // + 2 s end card
  assert.equal(p.duration, 11.05);

  const voice = p.tracks.find((t) => t.label === VOICEOVER_TRACK_LABEL)!;
  assert.deepEqual(voice.clips.map((c) => c.startTime), [1.6, 3.85, 5.7]);

  const pictures = p.tracks.find((t) => t.type === 'video')!.clips;
  assert.equal(pictures.length, 3);
  assert.deepEqual(pictures.map((c) => [c.startTime, c.duration]), [
    [0, 2.85],
    [2.85, 2.85],
    [5.7, 5.35],
  ]);
  // Photos zoom gently, the video does not; the short video is slowed, not frozen.
  assert.equal(pictures[0].keyframes.length, 2);
  assert.equal(pictures[2].keyframes.length, 0);
  assert.ok(pictures[2].speed >= 0.5 && pictures[2].speed < 1);
  assert.equal(pictures[0].transitionIn, 'none');
  assert.equal(pictures[1].transitionIn, 'cross-dissolve');

  // Nothing from the demo project is left.
  assert.ok(p.tracks.flatMap((t) => t.clips).every((c) => c.id.startsWith(SCRIPT_VIDEO_PREFIX) || c.id.startsWith('clip_vo')));
});

test('text, captions and looping music', () => {
  const res = build();
  const p = res.project;
  const texts = p.tracks.find((t) => t.label === 'Titles')!.clips.map((c) => c.textStyle!.content);
  assert.deepEqual(texts, ['Goa', 'गोवा', 'Follow for more']);
  const caps = p.tracks.find((t) => t.label === VOICEOVER_CAPTION_TRACK_LABEL)!.clips;
  assert.equal(caps.length, res.captionCount);
  assert.ok(caps.length >= 3);
  assert.ok(caps[0].startTime >= 1.6);
  const songs = p.tracks.find((t) => t.label === 'Music')!.clips;
  assert.deepEqual(songs.map((c) => [c.startTime, c.duration]), [
    [0, 5],
    [5, 5],
    [10, 1.05],
  ]);
  assert.ok(songs.every((c) => c.volume === 0.18));
});

test('options: no captions, no music, no title; empty input fails', () => {
  const res = build({ captions: false, music: undefined, title: undefined, endText: '' });
  assert.ok(!res.project.tracks.some((t) => t.label === VOICEOVER_CAPTION_TRACK_LABEL));
  assert.ok(!res.project.tracks.some((t) => t.label === 'Music'));
  assert.equal(res.scenes[0].lines[0].start, 0.6);
  assert.throws(() => buildScriptVideo(createInitialProject(), []), /at least one scene/);
  const noPic = buildScriptVideo(createInitialProject(), [{ voice: [{ asset: wav('x', 1), text: 'Hi.', duration: 1 }], media: [] }]);
  assert.ok(noPic.notes.some((n) => n.includes('no picture')));
});
