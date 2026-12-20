import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDirectorSuggestion,
  applyDirectorSuggestions,
  buildDirectorContext,
  parseDirectorSuggestions,
} from './aiDirector';
import { createInitialProject } from './initialProject';

function firstVideoClip(project: ReturnType<typeof createInitialProject>) {
  const track = project.tracks.find((t) => t.type === 'video' && t.clips.length > 0)!;
  return { track, clip: track.clips[0] };
}

test('buildDirectorContext summarizes clips sorted by start and skips camera tracks', () => {
  const project = createInitialProject();
  const ctx = buildDirectorContext(project);
  assert.equal(ctx.aspectRatio, project.exportSettings.aspectRatio);
  assert.ok(ctx.clips.length > 0);
  for (let i = 1; i < ctx.clips.length; i++) assert.ok(ctx.clips[i].start >= ctx.clips[i - 1].start);
  assert.ok(ctx.availableGrades.includes('golden-dusk'));
  assert.equal(ctx.uploadedVideo, undefined);
});

test('parseDirectorSuggestions keeps valid suggestions and drops unknown clips, bad enums and no-op reframes', () => {
  const project = createInitialProject();
  const { clip } = firstVideoClip(project);
  const mid = clip.startTime + clip.duration / 2;
  const otherAspect = project.exportSettings.aspectRatio === '9:16' ? '16:9' : '9:16';
  const parsed = parseDirectorSuggestions(
    [
      { type: 'split_clip', reason: 'pace', clipId: clip.id, atTime: mid },
      { type: 'split_clip', reason: 'bad', clipId: 'nope', atTime: 1 },
      { type: 'split_clip', reason: 'edge', clipId: clip.id, atTime: clip.startTime + 0.05 },
      { type: 'add_caption', reason: 'hook', startTime: 1, duration: 99, text: '  Hello  ' },
      { type: 'set_transition', reason: 'x', clipId: clip.id, transition: 'teleport' },
      { type: 'apply_grade', reason: 'mood', presetId: 'noir', intensity: 140 },
      { type: 'apply_grade', reason: 'x', presetId: 'not-a-grade' },
      { type: 'reframe', reason: 'same', aspectRatio: project.exportSettings.aspectRatio },
      { type: 'reframe', reason: 'shorts', aspectRatio: otherAspect },
      { type: 'delete_everything', reason: 'x' },
      null,
    ],
    project
  );
  assert.deepEqual(
    parsed.map((s) => s.type),
    ['split_clip', 'add_caption', 'apply_grade', 'reframe']
  );
  const cap = parsed.find((s) => s.type === 'add_caption')!;
  assert.equal(cap.type === 'add_caption' && cap.text, 'Hello');
  assert.equal(cap.type === 'add_caption' && cap.duration, 10);
  const grade = parsed.find((s) => s.type === 'apply_grade')!;
  assert.equal(grade.type === 'apply_grade' && grade.intensity, 100);
  assert.deepEqual(parseDirectorSuggestions('garbage', project), []);
});

test('applyDirectorSuggestions handles two cuts on the same original clip', () => {
  const project = createInitialProject();
  const { track, clip } = firstVideoClip(project);
  const t1 = clip.startTime + clip.duration / 3;
  const t2 = clip.startTime + (2 * clip.duration) / 3;
  const parsed = parseDirectorSuggestions(
    [
      { type: 'split_clip', reason: 'a', clipId: clip.id, atTime: t1 },
      { type: 'split_clip', reason: 'b', clipId: clip.id, atTime: t2 },
    ],
    project
  );
  assert.equal(parsed.length, 2);
  const next = applyDirectorSuggestions(project, parsed);
  const nextTrack = next.tracks.find((t) => t.id === track.id)!;
  assert.equal(nextTrack.clips.length, track.clips.length + 2);
  const total = nextTrack.clips.slice(0, 3).reduce((sum, c) => sum + c.duration, 0);
  assert.ok(Math.abs(total - clip.duration) < 0.01);
  // original project untouched (pure)
  assert.equal(project.tracks.find((t) => t.id === track.id)!.clips.length, track.clips.length);
});

test('applyDirectorSuggestion adds captions, transitions, grades and reframes', () => {
  const project = createInitialProject();
  const { clip } = firstVideoClip(project);
  const textBefore = project.tracks.filter((t) => t.type === 'text').flatMap((t) => t.clips).length;

  let next = applyDirectorSuggestion(project, {
    id: 's1', type: 'add_caption', reason: '', startTime: 2, duration: 3, text: 'Hook line',
  });
  const textAfter = next.tracks.filter((t) => t.type === 'text').flatMap((t) => t.clips);
  assert.equal(textAfter.length, textBefore + 1);
  assert.ok(textAfter.some((c) => c.textStyle?.content === 'Hook line'));

  next = applyDirectorSuggestion(next, {
    id: 's2', type: 'set_transition', reason: '', clipId: clip.id, transition: 'whip-pan', duration: 0.5,
  });
  const updated = next.tracks.flatMap((t) => t.clips).find((c) => c.id === clip.id)!;
  assert.equal(updated.transitionIn, 'whip-pan');
  assert.equal(updated.transitionDuration, 0.5);

  next = applyDirectorSuggestion(next, { id: 's3', type: 'apply_grade', reason: '', presetId: 'noir', intensity: 70 });
  assert.equal(next.activeFilterPreset, 'noir');
  assert.equal(next.filterIntensity, 70);

  next = applyDirectorSuggestion(next, { id: 's4', type: 'reframe', reason: '', aspectRatio: '1:1' });
  assert.equal(next.exportSettings.aspectRatio, '1:1');
});

test('delete_clip and move_clip validate ids and update the timeline', () => {
  const project = createInitialProject();
  const { track, clip } = firstVideoClip(project);
  const parsed = parseDirectorSuggestions(
    [
      { type: 'move_clip', reason: '', clipId: clip.id, startTime: 1.5 },
      { type: 'move_clip', reason: '', clipId: 'missing', startTime: 1 },
      { type: 'delete_clip', reason: '', clipId: clip.id },
      { type: 'delete_clip', reason: '' },
    ],
    project
  );
  assert.deepEqual(parsed.map((s) => s.type), ['move_clip', 'delete_clip']);
  const moved = applyDirectorSuggestion(project, parsed[0]);
  assert.equal(moved.tracks.flatMap((t) => t.clips).find((c) => c.id === clip.id)!.startTime, 1.5);
  const deleted = applyDirectorSuggestion(project, parsed[1]);
  assert.equal(deleted.tracks.find((t) => t.id === track.id)!.clips.length, track.clips.length - 1);
});
