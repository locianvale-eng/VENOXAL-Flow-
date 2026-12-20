import test from 'node:test';
import assert from 'node:assert/strict';
import { beatSyncProject, cutPointsFromBeats, findMainVideoTrack, layoutMontage, uniformCutPoints } from './beatSync';
import { createInitialAssets, createInitialProject } from './initialProject';
import { placeImportedMedia } from './mediaImport';
import type { MediaAsset } from '../types/studio';

const video = (id: string, duration: number): MediaAsset => ({ id, name: `${id}.mp4`, kind: 'video', objectUrl: 'blob:x', duration });

function projectWithClips() {
  const assets: Record<string, MediaAsset> = { ...createInitialAssets(), v1: video('v1', 4), v2: video('v2', 10) };
  const { project } = placeImportedMedia(
    createInitialProject(),
    [
      { asset: assets.v1, kind: 'video' },
      { asset: assets.v2, kind: 'video' },
    ],
    { replace: true },
    'seed'
  );
  return { project, assets };
}

const beats = Array.from({ length: 33 }, (_, i) => Number((i * 0.5).toFixed(3))); // 120 BPM for 16 s

test('cutPointsFromBeats starts and ends on the section and takes every Nth beat', () => {
  assert.deepEqual(cutPointsFromBeats(beats, 4, 0, 6), [0, 2, 4, 6]);
  assert.deepEqual(cutPointsFromBeats([0.1, 0.2, 3], 1, 0, 3.1), [0, 3.1]);
});

test('uniformCutPoints divides the section evenly', () => {
  assert.deepEqual(uniformCutPoints(0, 10, 2.4), [0, 2.5, 5, 7.5, 10]);
});

test('montage puts every cut on a beat, fills the section and never reads past a source', () => {
  const { project, assets } = projectWithClips();
  const res = beatSyncProject(project, assets, beats, { mode: 'montage', beatsPerCut: 2, endTime: 12 });
  const track = findMainVideoTrack(res.project)!;
  assert.equal(res.segments, 12);
  let t = 0;
  for (const c of track.clips) {
    assert.ok(Math.abs(c.startTime - t) < 1e-6, 'no gaps');
    assert.ok(beats.some((b) => Math.abs(b - c.startTime) < 1e-6), `cut ${c.startTime} on a beat`);
    assert.ok(c.mediaOffset + c.duration * c.speed <= c.sourceDuration + 1e-6, 'within source');
    t = c.startTime + c.duration;
  }
  assert.ok(Math.abs(t - 12) < 1e-6);
  assert.equal(new Set(track.clips.map((c) => c.id)).size, track.clips.length, 'unique ids');
  // Alternates between the two sources.
  assert.equal(track.clips[0].assetId, 'v1');
  assert.equal(track.clips[1].assetId, 'v2');
});

test('montage slows a source that is shorter than its shot instead of leaving a gap', () => {
  const assets = { short: video('short', 0.5) };
  const src = placeImportedMedia(createInitialProject(), [{ asset: assets.short, kind: 'video' }], { replace: true }, 's').project;
  const track = findMainVideoTrack(src)!;
  const clips = layoutMontage(track.clips, [0, 1], assets, { trackId: track.id });
  assert.equal(clips[0].duration, 1);
  assert.equal(clips[0].speed, 0.5);
});

test('cut mode splits existing clips on the beats', () => {
  const { project, assets } = projectWithClips();
  const before = findMainVideoTrack(project)!.clips.length;
  const res = beatSyncProject(project, assets, beats, { mode: 'cut', beatsPerCut: 4, transition: 'flash-cut' });
  const after = findMainVideoTrack(res.project)!.clips;
  assert.ok(res.cuts > 0);
  assert.equal(after.length, before + res.cuts);
  const total = after.reduce((s, c) => s + c.duration, 0);
  assert.ok(Math.abs(total - 14) < 1e-3, 'same total length');
  assert.ok(after.some((c) => c.transitionIn === 'flash-cut'));
});

test('beatSyncProject reports, without changing anything, when there is nothing to sync', () => {
  const { project, assets } = projectWithClips();
  const res = beatSyncProject(project, assets, [1], {});
  assert.equal(res.project, project);
  assert.equal(res.segments, 0);
});
