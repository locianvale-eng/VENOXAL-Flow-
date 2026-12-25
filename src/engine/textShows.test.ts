import assert from 'node:assert/strict';
import test from 'node:test';
import type { TimelineClip } from '../types/studio';
import { textShows } from './canvasCompositor';

test('never two captions on one frame, and the last one stays to the end', () => {
  const c = (startTime: number, duration: number) => ({ startTime, duration }) as TimelineClip;
  const clips = [c(24.58, 0.92), c(25.5, 0.72)], shown = (t: number) => clips.filter((x) => textShows(x, clips, t)).length;
  for (let i = 738; i <= 786; i++) assert.equal(shown(i / 30), 1, `frame ${i}`);
  assert.equal(shown(25.5), 1); assert.ok(textShows(clips[1], clips, 25.5)); assert.ok(textShows(clips[1], clips, clips[1].startTime + clips[1].duration)); assert.equal(shown(26.3), 0);
});
