import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialAssets, createInitialProject } from './initialProject';
import { clipFadeEnvelope, collectAudioEvents, exportFileName, planExport } from './exportPlan';
import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';

function withSettings(p: StudioProject, s: Partial<StudioProject['exportSettings']>): StudioProject {
  return { ...p, exportSettings: { ...p.exportSettings, ...s } };
}

test('planExport renders the full timeline at full resolution and frame rate', () => {
  const project = { ...createInitialProject(), duration: 75.5 };
  const plan = planExport(withSettings(project, { resolution: '1080p', aspectRatio: '16:9', frameRate: 60, format: 'MP4' }));
  assert.equal(plan.container, 'mp4');
  assert.equal(plan.width, 1920);
  assert.equal(plan.height, 1080);
  assert.equal(plan.fps, 60);
  assert.equal(plan.duration, 75.5);
  assert.equal(plan.totalFrames, 4530);
  assert.equal(plan.includeAudio, true);
  assert.deepEqual(plan.videoCodecs.slice(0, 2), ['avc', 'hevc']);

  const four = planExport(withSettings(project, { resolution: '4K', aspectRatio: '9:16', codec: 'H.265', format: 'MOV' }));
  assert.equal(four.container, 'mov');
  assert.equal(four.width, 2160);
  assert.equal(four.height, 3840);
  assert.equal(four.videoCodecs[0], 'hevc');
});

test('planExport preview renders only the first seconds', () => {
  const project = { ...createInitialProject(), duration: 30 };
  const plan = planExport(withSettings(project, { frameRate: 24 }), { previewSeconds: 5 });
  assert.equal(plan.duration, 5);
  assert.equal(plan.totalFrames, 120);
  assert.match(exportFileName(project, plan, true), /_preview\.mp4$/);
});

test('planExport caps GIF size and frame rate and drops audio', () => {
  const project = createInitialProject();
  const plan = planExport(withSettings(project, { resolution: '4K', aspectRatio: '16:9', frameRate: 60, format: 'GIF' }));
  assert.equal(plan.container, 'gif');
  assert.equal(Math.max(plan.width, plan.height), 960);
  assert.equal(plan.fps, 15);
  assert.equal(plan.includeAudio, false);
});

test('clipFadeEnvelope ramps in and out', () => {
  const clip = { duration: 10, fadeIn: 2, fadeOut: 4 };
  assert.equal(clipFadeEnvelope(clip, 0), 0);
  assert.equal(clipFadeEnvelope(clip, 1), 0.5);
  assert.equal(clipFadeEnvelope(clip, 5), 1);
  assert.equal(clipFadeEnvelope(clip, 8), 0.5);
  assert.equal(clipFadeEnvelope(clip, 10), 0);
});

test('collectAudioEvents covers procedural music, audio files and video soundtracks', () => {
  const project = createInitialProject();
  const assets: Record<string, MediaAsset> = {
    ...createInitialAssets(),
    asset_song: { id: 'asset_song', name: 'song.mp3', kind: 'audio', objectUrl: 'blob:song', duration: 30 },
    asset_cam: { id: 'asset_cam', name: 'cam.mp4', kind: 'video', objectUrl: 'blob:cam', duration: 12 },
  };
  const base = project.tracks.find((t) => t.type === 'audio')!.clips[0];
  const songClip: TimelineClip = { ...base, id: 'clip_song', assetId: 'asset_song', startTime: 2, duration: 6, mediaOffset: 1.5 };
  const mutedClip: TimelineClip = { ...base, id: 'clip_muted', assetId: 'asset_song', muted: true };
  const videoTrack = project.tracks.find((t) => t.type === 'video')!;
  const camClip: TimelineClip = { ...videoTrack.clips[0], id: 'clip_cam', assetId: 'asset_cam', kind: 'video', startTime: 0, duration: 20, volume: 0.7, muted: false };

  const tracks = project.tracks.map((t) =>
    t.type === 'audio'
      ? { ...t, clips: [...t.clips, songClip, mutedClip] }
      : t.id === videoTrack.id
        ? { ...t, clips: [...t.clips, camClip] }
        : t
  );
  const events = collectAudioEvents({ ...project, tracks }, assets, 18);

  const notes = events.filter((e) => e.type === 'note');
  assert.ok(notes.length > 10, 'procedural BGM produces notes');
  assert.ok(notes.every((n) => n.time <= 18 + 1e-9));

  const song = events.find((e) => e.type === 'sample' && e.clipId === 'clip_song');
  assert.ok(song && song.type === 'sample');
  assert.equal(song.source, 'audio-file');
  assert.equal(song.offset, 1.5);
  assert.equal(song.loop, false);

  assert.equal(events.some((e) => e.clipId === 'clip_muted'), false);

  const cam = events.find((e) => e.clipId === 'clip_cam');
  assert.ok(cam && cam.type === 'sample');
  assert.equal(cam.source, 'video-file');
  assert.equal(cam.duration, 18, 'clamped to the render range');
  assert.equal(cam.loop, true);
});

test('collectAudioEvents skips muted tracks', () => {
  const project = createInitialProject();
  const tracks = project.tracks.map((t) => (t.type === 'audio' ? { ...t, muted: true } : t));
  assert.equal(collectAudioEvents({ ...project, tracks }, createInitialAssets()).length, 0);
});
