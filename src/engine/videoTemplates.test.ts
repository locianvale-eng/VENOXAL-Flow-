import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTemplate, describeTemplates, TEMPLATE_TEXT_PREFIX, VIDEO_TEMPLATES } from './videoTemplates';
import { findMainVideoTrack } from './beatSync';
import { createInitialProject } from './initialProject';
import { placeImportedMedia } from './mediaImport';
import { FILTER_PRESETS } from './colorGrading';
import type { MediaAsset, StudioProject } from '../types/studio';

const video = (id: string, duration: number): MediaAsset => ({ id, name: `${id}.mp4`, kind: 'video', objectUrl: 'blob:x', duration });
const assets: Record<string, MediaAsset> = { a: video('a', 6), b: video('b', 9) };

function footage(): StudioProject {
  return placeImportedMedia(
    createInitialProject(),
    [
      { asset: assets.a, kind: 'video' },
      { asset: assets.b, kind: 'video' },
    ],
    { replace: true },
    't'
  ).project;
}

function endOfAll(p: StudioProject) {
  return Math.max(...p.tracks.filter((t) => t.type !== 'camera').flatMap((t) => t.clips.map((c) => c.startTime + c.duration)));
}

test('every template points at a real grade and has a unique id', () => {
  assert.equal(new Set(VIDEO_TEMPLATES.map((t) => t.id)).size, VIDEO_TEMPLATES.length);
  for (const t of VIDEO_TEMPLATES) assert.ok(FILTER_PRESETS.some((p) => p.id === t.gradeId), t.id);
  assert.ok(describeTemplates().some((t) => t.id === 'reel'));
});

test('reel: vertical canvas, cuts on beats, title, captions and end card, everything trimmed to length', () => {
  const beats = Array.from({ length: 40 }, (_, i) => i * 0.5);
  const res = applyTemplate(footage(), assets, 'reel', {
    title: 'Goa trip',
    captions: ['Day one', 'Beach', 'Sunset'],
    beats,
    durationSec: 12,
  });
  const p = res.project;
  assert.equal(p.exportSettings.aspectRatio, '9:16');
  assert.equal(p.activeFilterPreset, 'anime-vivid');
  assert.equal(res.durationSec, 12);
  assert.ok(res.usedBeats);
  const shots = findMainVideoTrack(p)!.clips;
  for (const c of shots) assert.ok(beats.includes(c.startTime), `shot at ${c.startTime} on beat`);
  assert.equal(res.textClips, 5);
  const texts = p.tracks.flatMap((t) => t.clips).filter((c) => c.id.startsWith(TEMPLATE_TEXT_PREFIX));
  assert.equal(texts.length, 5);
  assert.ok(texts.some((c) => c.textStyle?.content === 'Follow for more'));
  assert.ok(endOfAll(p) <= 12 + 1e-6, 'nothing runs past the end');
  assert.equal(p.duration, 12);
});

test('re-applying a template replaces its text instead of stacking it', () => {
  const once = applyTemplate(footage(), assets, 'teaser', { title: 'One', captions: ['a'] }).project;
  const twice = applyTemplate(once, assets, 'youtube-short', { title: 'Two', endText: '' });
  const texts = twice.project.tracks.flatMap((t) => t.clips).filter((c) => c.id.startsWith(TEMPLATE_TEXT_PREFIX));
  assert.deepEqual(texts.map((c) => c.textStyle?.content), ['Two']);
  assert.equal(twice.project.exportSettings.aspectRatio, '9:16');
});

test('without beats the cuts follow the template rhythm and say so', () => {
  const res = applyTemplate(footage(), assets, 'square-post', { durationSec: 10 });
  assert.equal(res.usedBeats, false);
  assert.ok(res.notes.some((n) => n.includes('rhythm')));
  assert.equal(res.shots, 5);
});

test('captions with their own times are placed there', () => {
  const res = applyTemplate(footage(), assets, 'youtube-video', { captions: [{ text: 'Hi', startTime: 7, duration: 2 }], durationSec: 20 });
  const cap = res.project.tracks.flatMap((t) => t.clips).find((c) => c.textStyle?.content === 'Hi')!;
  assert.equal(cap.startTime, 7);
  assert.equal(cap.duration, 2);
});

test('unknown templates and empty video tracks are refused with a clear message', () => {
  assert.throws(() => applyTemplate(footage(), assets, 'nope'), /Unknown template/);
  const empty = createInitialProject();
  empty.tracks = empty.tracks.map((t) => (t.type === 'video' ? { ...t, clips: [] } : t));
  assert.throws(() => applyTemplate(empty, assets, 'reel'), /Import video/);
});

test('a long YouTube video: shots and music repeat to the asked length', () => {
  const p = footage();
  const audio = p.tracks.find((t) => t.type === 'audio')!;
  const song = { ...p.tracks.find((t) => t.type === 'video')!.clips[0], id: 'song', kind: 'audio' as const, trackId: audio.id, startTime: 0, duration: 150, muted: false };
  p.tracks = p.tracks.map((t) => (t.type === 'audio' ? { ...t, muted: false, clips: t === audio ? [song] : [] } : t));
  const res = applyTemplate(p, assets, 'youtube-video', { durationSec: 720 });
  assert.equal(res.durationSec, 720);
  const music = res.project.tracks.find((t) => t.id === audio.id)!.clips;
  assert.deepEqual(music.map((c) => [c.startTime, c.duration]), [[0, 150], [150, 150], [300, 150], [450, 150], [600, 120]]);
  assert.equal(new Set(music.map((c) => c.id)).size, 5);
  const shots = findMainVideoTrack(res.project)!.clips;
  assert.ok(Math.abs(Math.max(...shots.map((c) => c.startTime + c.duration)) - 720) < 0.05);
});
