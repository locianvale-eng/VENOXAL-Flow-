import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaKindFromName, mimeFromName, placeImportedMedia, soundStart } from './mediaImport';
import { createInitialProject } from './initialProject';
import type { MediaAsset } from '../types/studio';

const asset = (id: string, kind: MediaAsset['kind'], duration: number): MediaAsset => ({ id, name: id, kind, objectUrl: 'blob:x', duration });

test('mediaKindFromName uses the mime type, then the extension', () => {
  assert.equal(mediaKindFromName('a.MP4'), 'video');
  assert.equal(mediaKindFromName('song.m4a'), 'audio');
  assert.equal(mediaKindFromName('pic.jpeg'), 'image');
  assert.equal(mediaKindFromName('x.bin', 'audio/mpeg'), 'audio');
  assert.equal(mediaKindFromName('notes.txt'), null);
  assert.equal(mimeFromName('clip.mov'), 'video/quicktime');
});

test('videos and photos follow each other; replace starts from a clean timeline', () => {
  const project = createInitialProject();
  const { project: next, placed } = placeImportedMedia(
    project,
    [
      { asset: asset('v', 'video', 5), kind: 'video' },
      { asset: asset('p', 'image', 3600), kind: 'image' },
    ],
    { replace: true, imageDuration: 2 },
    'x'
  );
  const track = next.tracks.find((t) => t.id === placed[0].trackId)!;
  assert.deepEqual(track.clips.map((c) => [c.assetId, c.startTime, c.duration]), [
    ['v', 0, 5],
    ['p', 5, 2],
  ]);
  assert.equal(placed[1].kind, 'image');
  const others = next.tracks.flatMap((t) => (t.type === 'camera' ? [] : t.clips)).filter((c) => !['v', 'p'].includes(c.assetId ?? ''));
  assert.deepEqual(others, [], 'demo clips, text and music are gone');
  // The original project is untouched.
  assert.ok(project.tracks.find((t) => t.id === track.id)!.clips.some((c) => !c.assetId?.startsWith('v')));
});

test('without replace, video is appended after the existing clips', () => {
  const project = createInitialProject();
  const track = project.tracks.find((t) => t.type === 'video' && t.clips.length > 0)!;
  const end = Math.max(...track.clips.map((c) => c.startTime + c.duration));
  const { placed } = placeImportedMedia(project, [{ asset: asset('v', 'video', 4), kind: 'video' }], {}, 'y');
  assert.equal(placed[0].startTime, Number(end.toFixed(3)));
});

test('music goes on a free audio track at 0 s, or a new one', () => {
  const project = createInitialProject();
  const a = placeImportedMedia(project, [{ asset: asset('m', 'audio', 40), kind: 'audio' }], {}, 'z');
  const audioTracks = a.project.tracks.filter((t) => t.type === 'audio');
  const placedTrack = a.project.tracks.find((t) => t.id === a.placed[0].trackId)!;
  assert.equal(placedTrack.type, 'audio');
  assert.equal(a.placed[0].startTime, 0);
  assert.equal(a.placed[0].duration, 40);
  assert.equal(placedTrack.clips.filter((c) => c.startTime < 40).length, 1, 'no overlap on its track');
  assert.ok(audioTracks.length >= project.tracks.filter((t) => t.type === 'audio').length);
  assert.ok(a.project.duration >= 40);
});

test('a photo cannot be forced onto an audio track', () => {
  assert.throws(() => placeImportedMedia(createInitialProject(), [{ asset: asset('p', 'image', 3), kind: 'image' }], { track: 'audio' }));
});

test('the first voice starts with the video, not where the playhead jumped to by itself', () => {
  const project = createInitialProject(), v = { ...asset('v', 'audio', 5), audioRole: 'voice' as const };
  assert.equal(soundStart(project, 18.5, true, 'voice', { v }), 0);
  assert.equal(soundStart(project, 18.5, false, 'voice', { v }), 18.5, 'a place the person chose is kept');
  const one = placeImportedMedia(project, [{ asset: v, kind: 'audio' }], {}, 'q').project;
  assert.equal(soundStart(one, 18.5, true, 'voice', { v }), 18.5, 'a second voice does not lie on the first');
});
