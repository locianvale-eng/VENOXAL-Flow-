/**
 * Viral hooks for the first seconds of a video: punch zooms and camera shake
 * (keyframes on the video clips), a popping hook title and free synthesized
 * sound effects, as one pure project change. Re-running replaces the old hook.
 */
import type { KeyframeTransform, StudioProject, TimelineClip, TimelineTrack } from '../../types/studio';
import { addStyledTitle, findTitleStyle } from '../titleStyles';
import { computeProjectDuration, createTrack, evaluateClipTransform, SPEED_CURVE_PRESETS } from '../timelineEngine';
import type { TextAnimation } from '../../types/studio';

export type Ease = 'smooth' | 'linear';

export interface ZoomPoint {
  /** Seconds after the hook starts. */
  t: number;
  zoom: number;
  /** Camera shake, % of the frame. */
  dx?: number;
  dy?: number;
  /** How to move to the next point. */
  ease?: Ease;
}

export interface HookSfx {
  sfxId: string;
  /** Seconds after the hook starts. */
  at: number;
  volume: number;
  /** Played at each punch when punchTimes are given. */
  onPunch?: boolean;
}

export interface HookStyle {
  id: string;
  name: string;
  use: string;
  zoom: ZoomPoint[];
  /** Peak zoom of a punch when punchTimes are given. */
  punchZoom: number;
  text?: { styleId: string; delay: number; y: number; animation?: TextAnimation; fontScale?: number };
  sfx: HookSfx[];
}

/** Shake points: alternating offsets that die down. */
function shake(start: number, end: number, step: number, amp: number, zoom: (t: number) => number): ZoomPoint[] {
  const pts: ZoomPoint[] = [];
  let i = 0;
  for (let t = start; t <= end + 1e-6; t += step, i++) {
    const fall = 1 - (t - start) / Math.max(step, end - start + step);
    const sx = i % 2 === 0 ? 1 : -1;
    const sy = i % 3 === 0 ? -1 : 1;
    pts.push({ t: Number(t.toFixed(3)), zoom: zoom(t), dx: sx * amp * fall, dy: sy * amp * 0.7 * fall, ease: 'linear' });
  }
  return pts;
}

export const HOOK_STYLES: HookStyle[] = [
  {
    id: 'punch-zoom',
    name: 'Punch Zoom',
    use: 'Talking head, vlog, podcast clip: two hard punch-ins with whoosh and hits',
    zoom: [
      { t: 0, zoom: 1, ease: 'linear' },
      { t: 0.12, zoom: 1.28 },
      { t: 0.7, zoom: 1.18, ease: 'linear' },
      { t: 1.4, zoom: 1.18, ease: 'linear' },
      { t: 1.52, zoom: 1.38 },
      { t: 2.2, zoom: 1.26 },
    ],
    punchZoom: 1.3,
    text: { styleId: 'bold-impact', delay: 0.1, y: 22, animation: 'scale-pop' },
    sfx: [
      { sfxId: 'whoosh-fast', at: 0, volume: 0.33 },
      { sfxId: 'punch-hit', at: 0.1, volume: 0.5, onPunch: true },
      { sfxId: 'punch-hit', at: 1.5, volume: 0.44, onPunch: true },
    ],
  },
  {
    id: 'text-pop',
    name: 'Text Pop',
    use: 'Any video: big bold hook line pops in with a bubble pop over a slow push-in',
    zoom: [
      { t: 0, zoom: 1 },
      { t: 2.6, zoom: 1.1 },
    ],
    punchZoom: 1.15,
    text: { styleId: 'desi-pop', delay: 0.15, y: 22, animation: 'scale-pop' },
    sfx: [
      { sfxId: 'whip-pan', at: 0, volume: 0.25 },
      { sfxId: 'bubble-pop', at: 0.15, volume: 0.5, onPunch: true },
    ],
  },
  {
    id: 'impact',
    name: 'Impact',
    use: 'Sports, gym, gaming, reveals: slams in zoomed, camera shake, sub boom and a bold title',
    zoom: [
      { t: 0, zoom: 1.45, ease: 'linear' },
      ...shake(0.05, 0.45, 0.05, 2.2, (t) => 1.45 - (t / 0.45) * 0.28),
      { t: 0.6, zoom: 1.16 },
      { t: 2.4, zoom: 1.22 },
    ],
    punchZoom: 1.4,
    text: { styleId: 'bold-impact', delay: 0.2, y: 24, animation: 'scale-pop', fontScale: 1.1 },
    sfx: [
      { sfxId: 'cinema-boom', at: 0, volume: 0.5, onPunch: true },
      { sfxId: 'punch-hit', at: 0.2, volume: 0.39 },
    ],
  },
  {
    id: 'glitch',
    name: 'Glitch',
    use: 'Tech, gaming, edits and "wait for it" videos: stutter zooms and digital glitch zaps',
    zoom: [
      { t: 0, zoom: 1.12, dx: 3, ease: 'linear' },
      { t: 0.08, zoom: 1, dx: -2, ease: 'linear' },
      { t: 0.16, zoom: 1.2, dx: 1.5, ease: 'linear' },
      { t: 0.24, zoom: 1.05, dx: 0, ease: 'linear' },
      { t: 0.9, zoom: 1.05, ease: 'linear' },
      { t: 0.96, zoom: 1.22, dx: -2.5, ease: 'linear' },
      { t: 1.04, zoom: 1.1, dx: 1.5, ease: 'linear' },
      { t: 1.12, zoom: 1.15, dx: 0 },
    ],
    punchZoom: 1.22,
    text: { styleId: 'clean-title', delay: 0.25, y: 22, animation: 'wipe' },
    sfx: [
      { sfxId: 'glitch-zap', at: 0, volume: 0.44, onPunch: true },
      { sfxId: 'glitch-zap', at: 0.92, volume: 0.33 },
    ],
  },
  {
    id: 'story',
    name: 'Storytime',
    use: 'Calm stories, tips, tutorials: slow push-in with a typed hook line',
    zoom: [
      { t: 0, zoom: 1 },
      { t: 2.6, zoom: 1.12 },
    ],
    punchZoom: 1.1,
    text: { styleId: 'handwritten-note', delay: 0.3, y: 24, animation: 'typewriter' },
    sfx: [{ sfxId: 'typing-burst', at: 0.3, volume: 0.3 }],
  },
];

export const HOOK_STYLE_IDS = HOOK_STYLES.map((s) => s.id) as [string, ...string[]];
export const HOOK_TEXT_PREFIX = 'clip_title_hook_';
export const HOOK_SFX_PREFIX = 'clip_hooksfx_';
export const HOOK_SFX_TRACK_LABEL = 'Hook SFX';
const HOOK_KEY_PREFIX = 'hook_';

export function findHookStyle(id: string): HookStyle | undefined {
  return HOOK_STYLES.find((s) => s.id === id);
}

export interface AddHookOptions {
  styleId: string;
  /** The hook line shown on screen (keep it under ~6 words). Empty = no text. */
  text?: string;
  /** Timeline seconds where the hook starts. Default 0. */
  startTime?: number;
  /** Length of the hook, 1.5-6 s. Default 3. */
  duration?: number;
  /** 0.3-2: how strong the zoom and shake are. Default 1. */
  intensity?: number;
  /** Punch-in moments, seconds after the hook start (e.g. on key words). Replaces the style's own zoom timing. */
  punchTimes?: number[];
  sfx?: boolean;
  /** 0-1.5, multiplies every hook sound. Default 1. */
  sfxVolume?: number;
  zoom?: boolean;
  /** Overrides for the text. */
  textStyleId?: string;
  textY?: number;
  /** Only these video clips get the zoom. Default: every video clip under the hook. */
  clipIds?: string[];
  idSeed?: string;
}

export interface SfxAssetRef {
  assetId: string;
  durationSec: number;
}

const r3 = (n: number) => Number(n.toFixed(3));
const r2 = (n: number) => Number(n.toFixed(2));
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** The zoom envelope of a hook: points from the style or from punch times, scaled by intensity, back to 1 at the end. */
export function hookEnvelope(style: HookStyle, duration: number, intensity = 1, punchTimes?: number[]): ZoomPoint[] {
  const k = clamp(intensity, 0.3, 2);
  const settle = Math.max(0.25, Math.min(0.4, duration * 0.12));
  const endHold = duration - settle;
  let pts: ZoomPoint[];
  if (punchTimes && punchTimes.length > 0) {
    const times = [...new Set(punchTimes.map((t) => r3(t)))].filter((t) => t >= 0 && t < endHold - 0.1).sort((a, b) => a - b);
    pts = [{ t: 0, zoom: 1, ease: 'linear' }];
    let level = 1;
    for (const t of times) {
      pts.push({ t: Math.max(0, t - 0.01), zoom: level, ease: 'linear' });
      pts.push({ t: t + 0.1, zoom: style.punchZoom });
      level = 1 + (style.punchZoom - 1) * 0.65;
      pts.push({ t: t + 0.45, zoom: level, ease: 'linear' });
    }
  } else {
    pts = style.zoom.map((p) => ({ ...p }));
  }
  pts = pts.filter((p) => p.t < endHold - 1e-6).sort((a, b) => a.t - b.t);
  // Drop points that land on the same time (later wins).
  const dedup: ZoomPoint[] = [];
  for (const p of pts) {
    if (dedup.length && Math.abs(dedup[dedup.length - 1].t - p.t) < 0.005) dedup[dedup.length - 1] = p;
    else dedup.push(p);
  }
  if (dedup.length === 0 || dedup[0].t > 0) dedup.unshift({ t: 0, zoom: 1 });
  const last = dedup[dedup.length - 1];
  const scaled = dedup.map((p) => ({
    t: r3(p.t),
    zoom: r3(1 + (p.zoom - 1) * k),
    dx: r3((p.dx ?? 0) * k),
    dy: r3((p.dy ?? 0) * k),
    ease: p.ease ?? 'smooth',
  }));
  scaled.push({ t: r3(Math.max(last.t + 0.05, endHold)), zoom: scaled[scaled.length - 1].zoom, dx: 0, dy: 0, ease: 'smooth' });
  scaled.push({ t: r3(duration), zoom: 1, dx: 0, dy: 0, ease: 'smooth' });
  return scaled;
}

/** Envelope value at a time after the hook start. */
export function envelopeAt(points: ZoomPoint[], t: number): { zoom: number; dx: number; dy: number; ease: Ease } {
  if (t <= points[0].t) return { zoom: points[0].zoom, dx: points[0].dx ?? 0, dy: points[0].dy ?? 0, ease: points[0].ease ?? 'smooth' };
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (t >= a.t && t <= b.t) {
      const raw = (t - a.t) / Math.max(1e-5, b.t - a.t);
      const f = a.ease === 'linear' ? raw : raw * raw * (3 - 2 * raw);
      const mix = (x = 0, y = 0) => x + (y - x) * f;
      return { zoom: mix(a.zoom, b.zoom), dx: mix(a.dx, b.dx), dy: mix(a.dy, b.dy), ease: a.ease ?? 'smooth' };
    }
  }
  const l = points[points.length - 1];
  return { zoom: l.zoom, dx: l.dx ?? 0, dy: l.dy ?? 0, ease: l.ease ?? 'smooth' };
}

function keyframesKey(kfs: KeyframeTransform[]): string {
  return JSON.stringify(kfs.map((k) => [k.time, k.x, k.y, k.scale, k.rotation, k.opacity, k.ease ?? '']));
}

/** The keyframes a clip had before any hook (or its current ones if they were edited since). */
export function baseKeyframes(clip: TimelineClip): KeyframeTransform[] {
  if (clip.hookBase && clip.hookBase.applied === keyframesKey(clip.keyframes)) return clip.hookBase.keyframes;
  return clip.keyframes.filter((k) => !k.id.startsWith(HOOK_KEY_PREFIX));
}

function stripHook(clip: TimelineClip): TimelineClip {
  if (!clip.hookBase && !clip.keyframes.some((k) => k.id.startsWith(HOOK_KEY_PREFIX))) return clip;
  const { hookBase: _drop, ...rest } = clip;
  return { ...rest, keyframes: baseKeyframes(clip) };
}

/**
 * Composes the hook zoom onto a clip's own motion (e.g. an auto-reframe path):
 * zoom about the frame centre, so x/y offsets grow with the zoom, plus shake.
 */
export function zoomClip(clip: TimelineClip, envelope: ZoomPoint[], hookStart: number, seed: string): TimelineClip {
  const base = baseKeyframes(clip);
  const plain = { ...clip, keyframes: base, opacity: 1 };
  const winA = hookStart - clip.startTime;
  const hookLen = envelope[envelope.length - 1].t;
  const winB = winA + hookLen;
  const lo = Math.max(0, winA);
  const hi = Math.min(clip.duration, winB);
  if (hi - lo < 0.02) return stripHook(clip);

  const times = new Set<number>();
  for (const p of envelope) {
    const t = p.t + winA;
    if (t >= lo - 1e-6 && t <= hi + 1e-6) times.add(r3(t));
  }
  times.add(r3(lo));
  times.add(r3(hi));
  for (const k of base) if (k.time > lo && k.time < hi) times.add(r3(k.time));
  const sorted = [...times].sort((a, b) => a - b);

  const hookKfs: KeyframeTransform[] = sorted.map((t, i) => {
    const b = evaluateClipTransform(plain, t);
    const e = envelopeAt(envelope, t - winA);
    return {
      id: `${HOOK_KEY_PREFIX}${seed}_${i}`,
      time: t,
      x: r3(b.x * e.zoom + e.dx),
      y: r3(b.y * e.zoom + e.dy),
      scale: r3(clamp(b.scale * e.zoom, 0.2, 3)),
      rotation: b.rotation,
      opacity: b.opacity,
      ease: e.ease,
    };
  });
  // The last hook keyframe hands over to the clip's own motion with the clip's own easing.
  const prevBase = [...base].filter((k) => k.time <= hi + 1e-6).sort((a, b) => b.time - a.time)[0];
  if (prevBase && hookKfs.length > 0) hookKfs[hookKfs.length - 1].ease = prevBase.ease ?? 'smooth';
  // Outside the window the clip keeps its own keyframes. If it had none, the hook's
  // first/last keyframes (zoom 1) hold the plain framing before and after.
  const outside = base.filter((k) => k.time < lo - 1e-6 || k.time > hi + 1e-6);
  if (base.length > 0) {
    const atLo = evaluateClipTransform(plain, lo);
    const atHi = evaluateClipTransform(plain, hi);
    // Keep the clip's own framing at the window edges when its keyframes sit outside it.
    if (lo > 0 && !outside.some((k) => k.time < lo)) outside.push({ id: `${HOOK_KEY_PREFIX}${seed}_pre`, time: 0, ...atLo, opacity: atLo.opacity, ease: 'smooth' });
    if (hi < clip.duration && !outside.some((k) => k.time > hi)) outside.push({ id: `${HOOK_KEY_PREFIX}${seed}_post`, time: r3(clip.duration), ...atHi, ease: 'smooth' });
  }
  const keyframes = [...outside, ...hookKfs].sort((a, b) => a.time - b.time);
  return { ...clip, keyframes, hookBase: { keyframes: base, applied: keyframesKey(keyframes) } };
}

/** Removes every hook (zoom keyframes, hook titles, hook sounds) from the project. */
export function removeHooks(project: StudioProject): { project: StudioProject; removed: number } {
  let removed = 0;
  const tracks = project.tracks
    .map((t) => ({
      ...t,
      clips: t.clips
        .filter((c) => {
          const hook = c.id.startsWith(HOOK_TEXT_PREFIX) || c.id.startsWith(HOOK_SFX_PREFIX);
          if (hook && !t.locked) removed++;
          return !(hook && !t.locked);
        })
        .map((c) => {
          const s = stripHook(c);
          if (s !== c) removed++;
          return s;
        }),
    }))
    .filter((t) => !(t.label === HOOK_SFX_TRACK_LABEL && t.clips.length === 0));
  return { project: { ...project, tracks, duration: computeProjectDuration(tracks, project.duration) }, removed };
}

/** Which sounds the hook needs (so the browser can make them before applyHook). */
export function hookSfxPlan(opts: AddHookOptions): { sfxId: string; at: number; volume: number }[] {
  const style = findHookStyle(opts.styleId);
  if (!style || opts.sfx === false) return [];
  const duration = clamp(opts.duration ?? 3, 1.5, 6);
  const vol = clamp(opts.sfxVolume ?? 1, 0, 1.5);
  const out: { sfxId: string; at: number; volume: number }[] = [];
  const punches = (opts.punchTimes ?? []).filter((t) => t >= 0 && t < duration - 0.2);
  if (punches.length > 0) {
    // Openers stay; the style's hit sounds move to the punch times (one of each kind).
    const seen = new Set<string>();
    for (const s of style.sfx) {
      if (s.onPunch) {
        if (seen.has(s.sfxId)) continue;
        seen.add(s.sfxId);
        for (const t of punches) out.push({ sfxId: s.sfxId, at: r2(t), volume: r2(s.volume * vol) });
      } else if (s.at === 0) {
        out.push({ sfxId: s.sfxId, at: 0, volume: r2(s.volume * vol) });
      }
    }
  } else {
    for (const s of style.sfx) if (s.at < duration) out.push({ sfxId: s.sfxId, at: s.at, volume: r2(s.volume * vol) });
  }
  return out.sort((a, b) => a.at - b.at);
}

export interface AddHookResult {
  project: StudioProject;
  zoomedClipIds: string[];
  textClipId?: string;
  sfxClipIds: string[];
  envelope: ZoomPoint[];
  notes: string[];
}

function sfxClip(id: string, trackId: string, assetId: string, name: string, start: number, duration: number, volume: number): TimelineClip {
  return {
    id,
    trackId,
    assetId,
    name,
    kind: 'audio',
    startTime: r2(start),
    duration: r2(duration),
    mediaOffset: 0,
    sourceDuration: r2(duration),
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume: clamp(volume, 0, 2),
    muted: false,
    fadeIn: 0,
    fadeOut: 0.05,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
  };
}

/** Adds a hook to the project (pure). `sfxAssets` maps sfx ids to ready audio assets. */
export function applyHook(project: StudioProject, opts: AddHookOptions, sfxAssets: Record<string, SfxAssetRef> = {}): AddHookResult {
  const style = findHookStyle(opts.styleId);
  if (!style) throw new Error(`Unknown hook style "${opts.styleId}". Use one of: ${HOOK_STYLE_IDS.join(', ')}.`);
  const seed = opts.idSeed ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const notes: string[] = [];
  const start = r2(Math.max(0, opts.startTime ?? 0));
  const duration = r2(clamp(opts.duration ?? 3, 1.5, 6));
  const end = start + duration;
  const envelope = hookEnvelope(style, duration, opts.intensity ?? 1, opts.punchTimes);

  // Replace an earlier hook: its titles and sounds inside this window, and the zoom on these clips.
  let p: StudioProject = {
    ...project,
    tracks: project.tracks.map((t) => ({
      ...t,
      clips: t.locked
        ? t.clips
        : t.clips.filter(
            (c) => !((c.id.startsWith(HOOK_TEXT_PREFIX) || c.id.startsWith(HOOK_SFX_PREFIX)) && c.startTime >= start - 0.05 && c.startTime < end)
          ),
    })),
  };

  // 1. Zoom on the video clips under the hook.
  const zoomed: string[] = [];
  if (opts.zoom !== false) {
    const wanted = opts.clipIds && opts.clipIds.length > 0 ? new Set(opts.clipIds) : null;
    p = {
      ...p,
      tracks: p.tracks.map((t) => {
        if (t.type !== 'video' || t.locked) return t;
        return {
          ...t,
          clips: t.clips.map((c) => {
            if (c.kind !== 'video') return c;
            if (wanted && !wanted.has(c.id)) return c;
            if (c.startTime >= end || c.startTime + c.duration <= start) return c;
            zoomed.push(c.id);
            return zoomClip(c, envelope, start, `${seed}_${zoomed.length}`);
          }),
        };
      }),
    };
    if (zoomed.length === 0) notes.push('No unlocked video clip under the hook, so there is no zoom. Add footage first or pass clipIds.');
  }

  // 2. Hook title.
  let textClipId: string | undefined;
  const text = (opts.text ?? '').trim();
  if (text && style.text) {
    const styleId = opts.textStyleId && findTitleStyle(opts.textStyleId) ? opts.textStyleId : style.text.styleId;
    if (opts.textStyleId && styleId !== opts.textStyleId) notes.push(`Unknown title style "${opts.textStyleId}"; used ${styleId}.`);
    const preset = findTitleStyle(styleId)!;
    const words = text.split(/\s+/).length;
    if (words > 8) notes.push(`The hook text has ${words} words; 3-6 words read faster in the first seconds.`);
    const tStart = start + style.text.delay;
    const added = addStyledTitle(p, {
      text,
      styleId,
      startTime: tStart,
      duration: Math.max(1, end - tStart),
      y: opts.textY ?? style.text.y,
      animation: opts.textStyleId ? undefined : style.text.animation,
      fontSize: style.text.fontScale ? Math.round(preset.fontSize * style.text.fontScale) : undefined,
      idSeed: `hook_${seed}`,
    });
    p = added.project;
    textClipId = added.clip.id;
  } else if (!text && style.text) {
    notes.push('No hook text given, so no title. A short line ("Wait for the end...", "3 mistakes you make") makes viewers stay.');
  }

  // 3. Sound effects on their own track.
  const sfxIds: string[] = [];
  const plan = hookSfxPlan({ ...opts, duration });
  if (plan.length > 0) {
    const missing = plan.filter((s) => !sfxAssets[s.sfxId]);
    if (missing.length) notes.push(`Sound effects not made: ${[...new Set(missing.map((m) => m.sfxId))].join(', ')}.`);
    const ready = plan.filter((s) => sfxAssets[s.sfxId]);
    if (ready.length > 0) {
      let track: TimelineTrack | undefined = p.tracks.find((t) => t.type === 'audio' && t.label === HOOK_SFX_TRACK_LABEL && !t.locked);
      let tracks = p.tracks;
      if (!track) {
        track = { ...createTrack('audio', tracks.length + 1), id: `track_hooksfx_${seed}`, label: HOOK_SFX_TRACK_LABEL, subtitle: 'Hook sound effects' };
        tracks = [...tracks, track];
      }
      const trackId = track.id;
      const clips = ready.map((s, i) => {
        const a = sfxAssets[s.sfxId];
        const id = `${HOOK_SFX_PREFIX}${seed}_${i}`;
        sfxIds.push(id);
        return sfxClip(id, trackId, a.assetId, `Hook · ${s.sfxId}`, start + s.at, a.durationSec, s.volume);
      });
      tracks = tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, ...clips] } : t));
      p = { ...p, tracks };
    }
  }

  p = { ...p, duration: computeProjectDuration(p.tracks, p.duration) };
  return { project: p, zoomedClipIds: zoomed, textClipId, sfxClipIds: sfxIds, envelope, notes };
}

export function describeHookStyles() {
  return HOOK_STYLES.map((s) => ({
    id: s.id,
    name: s.name,
    use: s.use,
    peakZoom: Math.max(...s.zoom.map((z) => z.zoom)),
    titleStyle: s.text?.styleId,
    sounds: [...new Set(s.sfx.map((x) => x.sfxId))],
  }));
}
