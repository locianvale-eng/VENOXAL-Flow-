import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import type { MediaAsset, StudioProject } from '../../types/studio';
import {
  coverFit,
  fillGaps,
  motionCentroid,
  offsetFor,
  pickPrimary,
  planReframe,
  projectPoint,
  simplifyKeyframes,
  smoothPath,
  type SubjectSample,
} from './reframePath';
import { applyReframe, reframeTargets, sampleTimes } from './reframeProject';

const W = 1080;
const H = 1920;

test('coverFit matches the compositor: 16:9 into 9:16 is ~3.16 frames wide', () => {
  const fit = coverFit(1920, 1080, W, H);
  assert.ok(Math.abs(fit.drawW - (16 / 9) * (16 / 9)) < 1e-9);
  assert.equal(fit.drawH, 1);
  assert.deepEqual(coverFit(1080, 1920, 1920, 1080), { drawW: 1, drawH: (16 / 9) * (16 / 9) });
});

test('offsetFor puts the subject at the target and never shows the edge', () => {
  const fit = coverFit(1920, 1080, W, H);
  const o = offsetFor(fit, 0.6, 0.5, 1);
  const p = projectPoint(fit, 0.6, 0.5, 1, o.x, o.y);
  assert.ok(Math.abs(p.X - 0.5) < 0.001);
  // A subject at the very left edge: the crop stops at the edge instead.
  const edge = offsetFor(fit, 0, 0.5, 1);
  const maxX = ((fit.drawW - 1) / 2) * 100;
  assert.ok(Math.abs(edge.x - maxX) < 0.01);
  const leftEdge = projectPoint(fit, 0, 0.5, 1, edge.x, edge.y);
  assert.ok(Math.abs(leftEdge.X) < 0.001, 'source left edge lands on the frame edge');
  // No vertical room without zoom on a 16:9 → 9:16 crop.
  assert.equal(offsetFor(fit, 0.5, 0.1, 1).y, 0);
  // With zoom the camera can tilt toward the subject.
  assert.ok(offsetFor(fit, 0.5, 0.2, 1.5).y > 0);
});

test('fillGaps holds the last subject and starts from the first one seen', () => {
  const s: SubjectSample[] = [
    { t: 0, box: null, source: 'none' },
    { t: 1, box: { cx: 0.7, cy: 0.4, w: 0.1, h: 0.2, score: 1 }, source: 'face' },
    { t: 2, box: null, source: 'none' },
  ];
  const f = fillGaps(s);
  assert.deepEqual(
    f.map((p) => [p.cx, p.found]),
    [
      [0.7, false],
      [0.7, true],
      [0.7, false],
    ]
  );
  assert.equal(fillGaps([{ t: 0, box: null, source: 'none' }])[0].cx, 0.5);
});

test('smoothPath ignores small jitter and follows big moves without overshoot', () => {
  const jitter = Array.from({ length: 40 }, (_, i) => ({ t: i * 0.25, cx: 0.5 + (i % 2 ? 0.01 : -0.01), cy: 0.5 }));
  const out = smoothPath(jitter, 0.6, 0.05);
  const spread = Math.max(...out.map((p) => p.cx)) - Math.min(...out.map((p) => p.cx));
  assert.ok(spread < 0.005, `camera should hold still, moved ${spread}`);

  const step = Array.from({ length: 40 }, (_, i) => ({ t: i * 0.25, cx: i < 20 ? 0.3 : 0.7, cy: 0.5 }));
  const s = smoothPath(step, 0.6, 0.02);
  assert.ok(s[0].cx < 0.35 && s[39].cx > 0.65);
  for (let i = 1; i < s.length; i++) assert.ok(s[i].cx >= s[i - 1].cx - 1e-9, 'monotonic: no back-and-forth');
  assert.ok(Math.max(...s.map((p) => p.cx)) <= 0.7 + 1e-9);
});

test('simplifyKeyframes keeps ends and drops points on a straight line', () => {
  const line = Array.from({ length: 21 }, (_, i) => ({ t: i * 0.25, x: i, y: 0 }));
  const k = simplifyKeyframes(line);
  assert.equal(k[0].t, 0);
  assert.equal(k[k.length - 1].t, 5);
  assert.ok(k.length <= 4, `expected few keyframes, got ${k.length}`);
});

test('planReframe follows a face moving across a wide shot and keeps it in frame', () => {
  const samples: SubjectSample[] = Array.from({ length: 41 }, (_, i) => ({
    t: i * 0.25,
    box: { cx: 0.25 + (0.5 * i) / 40, cy: 0.4, w: 0.12, h: 0.22, score: 0.9 },
    source: 'face' as const,
  }));
  const plan = planReframe(samples, 1920, 1080, W, H);
  assert.equal(plan.source, 'face');
  assert.equal(plan.found, 1);
  assert.ok(plan.inFrame >= 0.95, `inFrame ${plan.inFrame}`);
  assert.ok(plan.keyframes.length >= 2 && plan.keyframes.length < 41);
  // Subject moves right, so the picture moves left (x offset decreases).
  assert.ok(plan.keyframes[0].x > plan.keyframes[plan.keyframes.length - 1].x);
  for (const k of plan.keyframes) {
    assert.equal(k.scale, 1);
    assert.equal(k.opacity, 1);
  }
});

test('planReframe with no subject centres the crop', () => {
  const samples: SubjectSample[] = [0, 1, 2].map((t) => ({ t, box: null, source: 'none' as const }));
  const plan = planReframe(samples, 1920, 1080, W, H);
  assert.equal(plan.source, 'none');
  assert.equal(plan.found, 0);
  assert.ok(plan.keyframes.every((k) => k.x === 0 && k.y === 0));
});

test('pickPrimary prefers the big face but sticks with the previous subject', () => {
  const a = { cx: 0.2, cy: 0.5, w: 0.2, h: 0.3, score: 0.9 };
  const b = { cx: 0.8, cy: 0.5, w: 0.22, h: 0.32, score: 0.9 };
  assert.equal(pickPrimary([a, b], null), b);
  assert.equal(pickPrimary([a, b], { ...a }), a);
  assert.equal(pickPrimary([], null), null);
});

test('motionCentroid finds a moving block and ignores a still picture', () => {
  const w = 40;
  const h = 20;
  const prev = new Uint8Array(w * h).fill(50);
  const cur = new Uint8Array(prev);
  for (let y = 5; y < 10; y++) for (let x = 28; x < 34; x++) cur[y * w + x] = 200;
  const c = motionCentroid(prev, cur, w, h)!;
  assert.ok(c && c.cx > 0.65 && c.cx < 0.85, `cx ${c?.cx}`);
  assert.equal(motionCentroid(prev, prev, w, h), null);
  // A full-frame change (a cut) is not a subject.
  assert.equal(motionCentroid(prev, new Uint8Array(w * h).fill(200), w, h), null);
});

test('sampleTimes spreads samples and caps the count', () => {
  assert.deepEqual(sampleTimes(1, 4), [0, 0.25, 0.5, 0.75, 0.96]);
  assert.ok(sampleTimes(600, 4, 240).length <= 241);
});

function projectWithVideo(): { project: StudioProject; assets: Record<string, MediaAsset> } {
  const project = createInitialProject();
  const track = project.tracks.find((t) => t.type === 'video')!;
  const clip = track.clips[0];
  const assets: Record<string, MediaAsset> = {
    a1: { id: 'a1', name: 'talk.mp4', kind: 'video', duration: 10, width: 1920, height: 1080 },
  };
  const withAsset = {
    ...project,
    tracks: project.tracks.map((t) => (t.id === track.id ? { ...t, clips: t.clips.map((c) => (c.id === clip.id ? { ...c, assetId: 'a1' } : c)) } : t)),
  };
  return { project: withAsset, assets };
}

test('reframeTargets picks real video clips and explains the rest', () => {
  const { project, assets } = projectWithVideo();
  const { targets, skipped } = reframeTargets(project, assets);
  assert.ok(targets.length >= 1);
  assert.ok(targets.every((t) => t.asset.kind === 'video' || t.asset.kind === 'image'));
  const narrowed = reframeTargets(project, assets, ['nope']);
  assert.equal(narrowed.targets.length, 0);
  assert.equal(narrowed.skipped[0].clipId, 'nope');
  void skipped;
});

test('applyReframe sets the aspect and writes keyframes only to the given clips', () => {
  const { project, assets } = projectWithVideo();
  const target = reframeTargets(project, assets).targets[0].clip;
  const kf = [{ id: 'k0', time: 0, x: 20, y: 0, scale: 1, rotation: 0, opacity: 1 }];
  const next = applyReframe(project, '9:16', { [target.id]: kf });
  assert.equal(next.exportSettings.aspectRatio, '9:16');
  const after = next.tracks.flatMap((t) => t.clips);
  assert.deepEqual(after.find((c) => c.id === target.id)!.keyframes, kf);
  const others = after.filter((c) => c.id !== target.id);
  const before = project.tracks.flatMap((t) => t.clips).filter((c) => c.id !== target.id);
  assert.deepEqual(
    others.map((c) => c.keyframes),
    before.map((c) => c.keyframes)
  );
});

test('splitting a reframed clip keeps the camera continuous at the cut', async () => {
  const { splitClipAtTime, evaluateClipTransform } = await import('../timelineEngine');
  const { project } = projectWithVideo();
  const clip = project.tracks.find((t) => t.type === 'video')!.clips[0];
  const kf = [
    { id: 'a', time: 0, x: 40, y: 0, scale: 1, rotation: 0, opacity: 1, ease: 'linear' as const },
    { id: 'b', time: clip.duration, x: -40, y: 0, scale: 1, rotation: 0, opacity: 1, ease: 'linear' as const },
  ];
  const c = { ...clip, keyframes: kf };
  const cut = c.startTime + c.duration / 2;
  const [l, r] = splitClipAtTime(c, cut, 'x')!;
  const before = evaluateClipTransform(c, c.duration / 2).x;
  assert.ok(Math.abs(evaluateClipTransform(l, l.duration).x - before) < 0.01);
  assert.ok(Math.abs(evaluateClipTransform(r, 0).x - before) < 0.01);
  assert.ok(Math.abs(before) < 0.5, 'linear path passes through the middle');
});
