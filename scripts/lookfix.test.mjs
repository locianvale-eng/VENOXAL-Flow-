import { describe, expect, test } from 'bun:test';
import { bestShift, captionProblems, fixLook, pictureKey } from './lib/lookfix.mjs';
import { placementProblems } from './lib/look.mjs';
import { TOKENS, smallSize, tokensOf } from './lib/smallcopy.mjs';

const text = (t, y, caption = false, h = 0.05) => ({ text: t, x: 0.2, y, w: 0.4, h, size: h, a: 1, caption });
const job = (scenes = [[0, 4], [4, 4]]) => ({ project: { duration: 8, tracks: [
  { type: 'video', clips: scenes.map(([startTime, duration]) => ({ startTime, duration })) },
  { type: 'text', clips: scenes.map(([startTime, duration], i) => ({ startTime, duration, textStyle: { y: 60, content: `cap${i}`, words: [{ text: `cap${i}`, start: startTime, end: startTime + duration }] } })) } ] } });
/** a renderer in small: the captions of the job, and `things(t)` that do not move */
const eye = (j, things) => async (times) => times.map((t) => ({ t, models: [], flags: [], texts: [...things(t), ...j.project.tracks[1].clips.filter((c) => t >= c.startTime && t < c.startTime + c.duration).map((c) => text(c.textStyle.content, c.textStyle.y / 100 - 0.025, true))] }));

describe('captions repaired before the render', () => {
  test('a caption on a source line moves, only in its own scene, and all looks agree', async () => {
    const j = job(), r = await fixLook(j, eye(j, (t) => (t < 4 ? [text('Source: UN', 0.56, false, 0.03)] : []))), [a, b] = j.project.tracks[1].clips;
    expect(r.found).toBe(1); expect(r.left).toEqual([]); expect(r.moved.map((m) => m.scene)).toEqual([1]);
    expect(a.textStyle.y).toBeGreaterThan(60); expect(a.textStyle.y).toBeLessThan(66); expect(b.textStyle.y).toBe(60);
  });
  test('nothing in the way: nothing is changed', async () => {
    const j = job(), before = JSON.stringify(j), r = await fixLook(j, eye(j, () => [text('Title', 0.15)])); expect(r.moved).toEqual([]); expect(JSON.stringify(j)).toBe(before);
  });
  test('texts everywhere: the captions stay and the finding is listed', async () => {
    const j = job(), full = Array.from({ length: 17 }, (_, i) => text(`row ${i}`, 0.1 + i * 0.045, false, 0.04)), r = await fixLook(j, eye(j, () => full)); expect(j.project.tracks[1].clips.map((c) => c.textStyle.y)).toEqual([60, 60]); expect(r.left.length).toBeGreaterThan(0);
  });
  test('two labels on each other are no matter of the captions', () => {
    const frames = [0, 0.2, 0.4, 0.6].map((t) => ({ t, models: [], flags: [], texts: [text('India', 0.3), text('China', 0.31), text('cap', 0.6, true)] })), all = placementProblems(frames, { step: 0.2 }); expect(all.length).toBe(1); expect(captionProblems(all, frames)).toEqual([]);
  });
  test('captions never go into the title strip of YouTube Shorts', () => {
    const f = [{ t: 0, models: [], flags: [], texts: [text('low', 0.7), text('cap', 0.71, true)] }], dy = bestShift(f); expect(dy).toBeLessThan(0);
  });
  test('sound does not change the key, a caption does', () => {
    const j = job(), k = pictureKey(j, '/nowhere'); j.audio = [{ file: 'x.mp3' }]; expect(pictureKey(j, '/nowhere')).toBe(k); j.project.tracks[1].clips[0].textStyle.y = 61; expect(pictureKey(j, '/nowhere')).not.toBe(k);
  });
});

describe('small copy of the preview sheet', () => {
  test('never dearer than the limit, never larger than the picture, same shape', () => {
    for (const [w, h] of [[1746, 3090], [3090, 1746], [1080, 1080], [4000, 500]]) { const [W, H] = smallSize(w, h); expect(tokensOf(W, H)).toBeLessThanOrEqual(TOKENS); expect(Math.abs(W / H - w / h) / (w / h)).toBeLessThan(0.02); }
    expect(smallSize(400, 300)).toEqual([400, 300]);
  });
});
