import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../timelineEngine';
import { addSceneToProject, scenesEnd, withoutDemo } from './sceneClips';
import { createInitialProject } from '../initialProject';
import type { StudioProject } from '../../types/studio';

const project = () => ({ tracks: [{ ...createTrack('video', 1), clips: [] }, createTrack('text', 2)].map((t) => ({ ...t, clips: [] })), duration: 3, exportSettings: { aspectRatio: '9:16' } }) as unknown as StudioProject;
test('scenes fill free room, overlap goes on its own track, titles stay on top', () => {
  const a = addSceneToProject(project(), { use: 'map.country', place: 'India' }, 0, 5, 'a'); assert.equal(a.project.duration, 5); assert.equal(a.project.tracks.length, 2);
  const b = addSceneToProject(a.project, { use: 'chart.counter', value: 7, overlay: [{ type: 'name', text: 'X' }] }, 3, 4, 'b');
  assert.equal(b.clipIds.length, 2); assert.equal(b.project.duration, 7); assert.equal(b.project.tracks.at(-1)!.type, 'text'); assert.equal(b.project.tracks.length, 4);
  const ov = addSceneToProject(b.project, { use: 'overlay', overlay: [{ type: 'subscribe' }] }, 0, 2, 'c'); assert.equal(ov.clipIds.length, 1); assert.equal(ov.project.tracks.length, 4);
  assert.throws(() => addSceneToProject(project(), { use: 'overlay' }, 0, 2, 'd'), /Nothing to add/);
});
test('the first own scene takes the place of the demo video, not of own clips', () => {
  const demo = createInitialProject(), clean = withoutDemo(demo);
  assert.equal(clean.tracks.flatMap((t) => t.clips).length, 0); assert.equal(scenesEnd(clean), 0);
  const a = addSceneToProject(clean, { use: 'map.country', place: 'India' }, 0, 5, 'x').project; assert.equal(a.duration, 5); assert.equal(scenesEnd(a), 5); assert.equal(withoutDemo(a), a);
});
