import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import { evaluateClipTransform } from '../timelineEngine';
import type { StudioProject, TimelineClip } from '../../types/studio';
import {
  applyHook,
  envelopeAt,
  HOOK_SFX_TRACK_LABEL,
  HOOK_STYLES,
  hookEnvelope,
  hookSfxPlan,
  removeHooks,
  findHookStyle,
} from './viralHooks';

const main = (p: StudioProject) => p.tracks.flatMap((t) => t.clips).find((c) => c.id === 'clip_main_shrine')!;
const clipsOf = (p: StudioProject) => p.tracks.flatMap((t) => t.clips);

function sfxAssets() {
  const ids = new Set(HOOK_STYLES.flatMap((s) => s.sfx.map((x) => x.sfxId)));
  return Object.fromEntries([...ids].map((id) => [id, { assetId: `asset_${id}`, durationSec: 0.6 }]));
}

/** A plain project: one video clip without keyframes. */
function plainProject(): StudioProject {
  const p = createInitialProject();
  return {
    ...p,
    tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === 'clip_main_shrine' ? { ...c, keyframes: [] } : c)) })),
  };
}

test('every hook style has a known title style and sounds that exist', async () => {
  const { SFX_CATALOG } = await import('../sfxLibrary');
  const { findTitleStyle } = await import('../titleStyles');
  for (const s of HOOK_STYLES) {
    if (s.text) assert.ok(findTitleStyle(s.text.styleId), `${s.id} title style`);
    for (const x of s.sfx) assert.ok(SFX_CATALOG.some((c) => c.id === x.sfxId), `${s.id} sound ${x.sfxId}`);
  }
});

test('envelope starts and ends at zoom 1 and never runs past the hook', () => {
  for (const s of HOOK_STYLES) {
    const env = hookEnvelope(s, 3);
    assert.equal(env[env.length - 1].t, 3);
    assert.equal(env[env.length - 1].zoom, 1);
    assert.ok(env.every((p, i) => i === 0 || p.t > env[i - 1].t), `${s.id} times increase`);
    assert.ok(env.every((p) => p.zoom >= 1 && p.zoom <= 2), `${s.id} zoom range`);
  }
  const punch = hookEnvelope(findHookStyle('punch-zoom')!, 3);
  assert.ok(envelopeAt(punch, 0.12).zoom > 1.25, 'punches in within the first beat');
});

test('intensity scales the zoom; punchTimes move the punches', () => {
  const style = findHookStyle('punch-zoom')!;
  const soft = hookEnvelope(style, 3, 0.5);
  const hard = hookEnvelope(style, 3, 1.5);
  assert.ok(envelopeAt(hard, 0.12).zoom - 1 > 2.5 * (envelopeAt(soft, 0.12).zoom - 1));
  const env = hookEnvelope(style, 3, 1, [0.8, 1.9]);
  assert.ok(envelopeAt(env, 0.5).zoom < 1.01, 'no zoom before the first punch');
  assert.ok(envelopeAt(env, 0.9).zoom > 1.25, 'punch at 0.8 s');
  assert.ok(envelopeAt(env, 2.0).zoom > 1.25, 'punch at 1.9 s');
});

test('applyHook zooms the video, adds a title and sounds, as one change', () => {
  const p = plainProject();
  const res = applyHook(p, { styleId: 'punch-zoom', text: 'Wait for it', idSeed: 't1' }, sfxAssets());
  assert.deepEqual(res.zoomedClipIds, ['clip_main_shrine']);
  const clip = main(res.project);
  assert.ok(evaluateClipTransform(clip, 0.12).scale > 1.25);
  assert.ok(Math.abs(evaluateClipTransform(clip, 3).scale - 1) < 1e-6, 'back to normal at 3 s');
  assert.ok(Math.abs(evaluateClipTransform(clip, 10).scale - 1) < 1e-6, 'rest of clip untouched');
  const title = clipsOf(res.project).find((c) => c.id === res.textClipId)!;
  assert.equal(title.textStyle?.content, 'Wait for it');
  assert.equal(title.textStyle?.animation, 'scale-pop');
  assert.ok(title.startTime < 0.5 && title.startTime + title.duration <= 3.01);
  const sfxTrack = res.project.tracks.find((t) => t.label === HOOK_SFX_TRACK_LABEL)!;
  assert.equal(sfxTrack.type, 'audio');
  assert.equal(sfxTrack.clips.length, 3);
  assert.deepEqual(sfxTrack.clips.map((c) => c.startTime), [0, 0.1, 1.5]);
  assert.equal(res.project.duration, p.duration, 'hook does not change the length');
});

test('the hook zoom keeps an auto-reframe path centred (offsets grow with zoom)', () => {
  const p = plainProject();
  const path = [
    { id: 'r0', time: 0, x: 20, y: 0, scale: 1, rotation: 0, opacity: 1, ease: 'linear' as const },
    { id: 'r1', time: 1, x: 10, y: 0, scale: 1, rotation: 0, opacity: 1, ease: 'linear' as const },
    { id: 'r2', time: 6, x: -10, y: 0, scale: 1, rotation: 0, opacity: 1, ease: 'linear' as const },
  ];
  const withPath = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === 'clip_main_shrine' ? { ...c, keyframes: path } : c)) })) };
  const res = applyHook(withPath, { styleId: 'text-pop', idSeed: 'r', sfx: false }, {});
  const clip = main(res.project);
  const before = evaluateClipTransform({ ...main(withPath), opacity: 1 }, 2);
  const after = evaluateClipTransform({ ...clip, opacity: 1 }, 2);
  const zoom = after.scale / before.scale;
  assert.ok(zoom > 1.03);
  assert.ok(Math.abs(after.x - before.x * zoom) < 0.6, 'offset scaled with zoom');
  // Outside the hook the path is unchanged.
  for (const t of [3.2, 4, 5.5]) {
    const a = evaluateClipTransform(clip, t);
    const b = evaluateClipTransform(main(withPath), t);
    assert.ok(Math.abs(a.x - b.x) < 0.01 && Math.abs(a.scale - b.scale) < 1e-6, `t=${t}`);
  }
});

test('running a hook again replaces it, and removeHooks restores the clip', () => {
  const p = createInitialProject();
  const original = main(p).keyframes;
  const once = applyHook(p, { styleId: 'impact', text: 'One', idSeed: 'a' }, sfxAssets()).project;
  const twice = applyHook(once, { styleId: 'glitch', text: 'Two', idSeed: 'b' }, sfxAssets()).project;
  const titles = clipsOf(twice).filter((c) => c.id.startsWith('clip_title_hook_'));
  assert.deepEqual(titles.map((c) => c.textStyle?.content), ['Two']);
  assert.ok(clipsOf(twice).filter((c) => c.id.startsWith('clip_hooksfx_')).every((c) => c.id.includes('_b_')));
  assert.ok(main(twice).keyframes.every((k) => !k.id.startsWith('hook_a')), 'old hook keyframes gone');
  const cleared = removeHooks(twice).project;
  assert.deepEqual(main(cleared).keyframes, original);
  assert.equal(main(cleared).hookBase, undefined);
  assert.ok(!cleared.tracks.some((t) => t.label === HOOK_SFX_TRACK_LABEL));
  assert.ok(!clipsOf(cleared).some((c) => c.id.startsWith('clip_title_hook_')));
});

test('a hook across a cut zooms both clips with one continuous envelope', () => {
  const p = plainProject();
  const a = main(p);
  const b: TimelineClip = { ...a, id: 'clip_b', startTime: 1.5, duration: 5, mediaOffset: 1.5 };
  const cut = { ...p, tracks: p.tracks.map((t) => (t.id === a.trackId ? { ...t, clips: [{ ...a, duration: 1.5 }, b] } : t)) };
  const res = applyHook(cut, { styleId: 'punch-zoom', idSeed: 'c', sfx: false }, {});
  assert.deepEqual(res.zoomedClipIds.sort(), ['clip_b', 'clip_main_shrine']);
  const second = clipsOf(res.project).find((c) => c.id === 'clip_b')!;
  assert.ok(evaluateClipTransform(second, 0.05).scale > 1.2, 'second punch lands on the next clip');
  assert.ok(Math.abs(evaluateClipTransform(second, 2).scale - 1) < 1e-6);
});

test('sound plan follows punch times and can be switched off', () => {
  const plan = hookSfxPlan({ styleId: 'punch-zoom', punchTimes: [0.5, 1.2] });
  assert.deepEqual(plan.map((s) => [s.sfxId, s.at]), [['whoosh-fast', 0], ['punch-hit', 0.5], ['punch-hit', 1.2]]);
  assert.deepEqual(hookSfxPlan({ styleId: 'impact', sfx: false }), []);
  const quiet = hookSfxPlan({ styleId: 'text-pop', sfxVolume: 0.5 });
  assert.ok(quiet.every((s) => s.volume <= 0.3));
});

test('locked tracks and missing text are reported, not changed', () => {
  const p = plainProject();
  const locked = { ...p, tracks: p.tracks.map((t) => (t.type === 'video' ? { ...t, locked: true } : t)) };
  const res = applyHook(locked, { styleId: 'story', idSeed: 'l', sfx: false }, {});
  assert.deepEqual(res.zoomedClipIds, []);
  assert.ok(res.notes.some((n) => n.includes('No unlocked video clip')));
  assert.ok(res.notes.some((n) => n.includes('No hook text')));
  assert.throws(() => applyHook(p, { styleId: 'nope' }), /Unknown hook style/);
});
