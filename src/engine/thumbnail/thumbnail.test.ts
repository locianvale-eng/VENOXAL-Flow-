import test from 'node:test';
import assert from 'node:assert/strict';
import { cropFor, layoutTitle, measureFrame, pickCandidates, scoreFrame, wrapTitle, type FaceBox } from './thumbnailPlan';

// Rough width: 0.55 em per character.
const measure = (text: string, size: number) => text.length * size * 0.55;

function solid(w: number, h: number, rgb: [number, number, number]) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) a.set([...rgb, 255], i * 4);
  return a;
}

function checker(w: number, h: number) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const on = (x + y) % 2 === 0;
      a.set(on ? [250, 210, 40, 255] : [20, 30, 140, 255], (y * w + x) * 4);
    }
  return a;
}

test('measureFrame: a flat grey frame is flat and blurry, a pattern is sharp and colourful', () => {
  const flat = measureFrame(solid(32, 18, [128, 128, 128]), 32, 18);
  assert.ok(flat.contrast < 0.001 && flat.sharpness < 0.001 && flat.colorfulness < 0.001);
  const busy = measureFrame(checker(32, 18), 32, 18);
  assert.ok(busy.sharpness > flat.sharpness && busy.colorfulness > 0.2 && busy.contrast > 0.1);
});

test('scoreFrame rewards a clear face and punishes dark and mid-transition frames', () => {
  const good = { brightness: 0.5, contrast: 0.22, sharpness: 3, colorfulness: 0.4 };
  const face: FaceBox = { cx: 0.6, cy: 0.4, w: 0.25, h: 0.35, score: 0.95 };
  const withFace = scoreFrame(good, [face]);
  const noFace = scoreFrame(good, []);
  assert.ok(withFace.score > noFace.score);
  assert.ok(withFace.reasons.includes('big clear face'));
  const dark = scoreFrame({ ...good, brightness: 0.05 }, [face]);
  assert.ok(dark.score < withFace.score && dark.reasons.includes('too dark'));
  assert.ok(scoreFrame(good, [face], { inTransition: true }).score < withFace.score - 20);
  const cut = scoreFrame(good, [{ ...face, cx: 0.02 }]);
  assert.ok(cut.reasons.includes('face cut off at edge'));
});

test('pickCandidates returns the best frames spread apart', () => {
  const frames = [
    { time: 1, score: 90 },
    { time: 1.2, score: 89 },
    { time: 5, score: 70 },
    { time: 9, score: 60 },
  ];
  assert.deepEqual(
    pickCandidates(frames, 3, 1).map((f) => f.time),
    [1, 5, 9]
  );
});

test('wrapTitle wraps at the width', () => {
  assert.deepEqual(wrapTitle(['I', 'tried', 'this', 'for', '30', 'days'], 60, 600, measure), ['I tried this for', '30 days']);
});

test('layoutTitle puts the text beside a face on a wide thumbnail and keeps it clear', () => {
  const face: FaceBox = { cx: 0.72, cy: 0.45, w: 0.22, h: 0.4, score: 0.9 };
  const l = layoutTitle('I tried this for 30 days', 1280, 720, face, measure);
  assert.equal(l.placement, 'left');
  assert.ok(l.faceOverlap < 0.05, `overlap ${l.faceOverlap}`);
  assert.ok(l.lines.length <= 3);
  assert.ok(l.fontSize >= 60, `font ${l.fontSize}`);
  assert.ok(l.x + l.width <= 1280 && l.y + l.height <= 720);
  for (const line of l.lines) assert.ok(measure(line, l.fontSize) <= l.width + 1);

  const left = layoutTitle('Big news', 1280, 720, { ...face, cx: 0.25 }, measure);
  assert.equal(left.placement, 'right');
});

test('layoutTitle on a vertical cover puts the text above or below the face', () => {
  const l = layoutTitle('Watch till the end', 1080, 1920, { cx: 0.5, cy: 0.35, w: 0.4, h: 0.2, score: 0.9 }, measure);
  assert.equal(l.placement, 'bottom');
  assert.ok(l.faceOverlap < 0.05);
  const noFace = layoutTitle('Hello world', 1080, 1920, null, measure);
  assert.equal(noFace.align, 'center');
});

test('cropFor crops a wide frame to vertical around the face, inside the picture', () => {
  const c = cropFor(1920, 1080, 1080, 1920, { cx: 0.8, cy: 0.4, w: 0.1, h: 0.2, score: 1 });
  assert.ok(Math.abs(c.sw - (9 / 16) / (16 / 9)) < 1e-9);
  assert.equal(c.sh, 1);
  assert.ok(c.sx >= 0 && c.sx + c.sw <= 1 + 1e-9);
  const faceInCrop = (0.8 - c.sx) / c.sw;
  assert.ok(Math.abs(faceInCrop - 0.5) < 0.01, `face at ${faceInCrop}`);
  const same = cropFor(1920, 1080, 1280, 720, null);
  assert.deepEqual(same, { sx: 0, sy: 0, sw: 1, sh: 1 });
});
