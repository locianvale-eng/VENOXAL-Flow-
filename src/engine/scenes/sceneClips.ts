/** Ready-made scenes in the editor: load what a project's scenes need, and put a scene or overlay on the timeline. */
import type { StudioProject, TimelineClip, TimelineTrack } from '../../types/studio';
import { createTrack, SPEED_CURVE_PRESETS } from '../timelineEngine';
import { expandScene, type Order } from './presets';
import { createInitialProject } from '../initialProject';

/** every scene of the project loaded for this picture size (before capture, review and export). waitSharpMs: how long to wait for the satellite pictures of close-ups; they go on loading after that */
export async function prepareProjectScenes(project: StudioProject, W: number, H: number, only?: number, waitSharpMs = 0): Promise<void> {
  const at = (c: TimelineClip) => only === undefined || (only >= c.startTime - 0.01 && only <= c.startTime + c.duration + 0.01);
  const live3d = project.tracks.filter((t) => t.visible).flatMap((t) => t.clips).filter((c) => c.scene3d && at(c));
  if (live3d.length) { const { prepareScene3D } = await import('../scene3dRenderer'); for (const c of live3d) await prepareScene3D(c.scene3d as never); }
  const clips = project.tracks.filter((t) => t.visible).flatMap((t) => t.clips).filter((c) => c.scene && (only === undefined || (only >= c.startTime - 0.01 && only <= c.startTime + c.duration + 0.01)));
  if (!clips.length) return; const { prepareScene, sharpenScene } = await import('./index');
  await Promise.all(clips.map(async (c) => { const spec = c.scene!.spec as never; await prepareScene(spec, W, H, c.scene!.dur); const more = sharpenScene(spec, W, H, c.scene!.dur); if (waitSharpMs) await Promise.race([more, new Promise((r) => setTimeout(r, waitSharpMs))]); else more.catch(() => {}); }));
}
const r3 = (n: number) => Number(n.toFixed(3));
export function sceneClip(trackId: string, id: string, name: string, start: number, dur: number, spec: unknown, kind: 'video' | 'overlay' = 'video', transition: TimelineClip['transitionIn'] = 'none', transitionDuration = 0): TimelineClip {
  return { id, trackId, scene: { dur: r3(dur), spec }, name, kind, startTime: r3(start), duration: r3(dur), mediaOffset: 0, sourceDuration: 3600, speed: 1, speedCurvePreset: 'Linear', speedCurve: [...SPEED_CURVE_PRESETS.Linear], opacity: 1, blendMode: 'source-over', ...(kind === 'video' ? { maskShape: 'none' as const, pipX: 50, pipY: 50, pipScale: 1, pipRotation: 0 } : {}), volume: 0, muted: true, fadeIn: 0, fadeOut: 0, transitionIn: transition, transitionOut: 'none', transitionDuration: transition === 'none' ? 0 : transitionDuration, keyframes: [] };
}
/** the overlays of an order as one transparent scene */
export const overlaySpec = (order: Order, look?: string) => (order.overlay?.length ? { scene: 'overlay', look: order.look ?? look, items: order.overlay } : null);

/**
 * Adds a scene at a time. A full scene replaces nothing: it goes on the first unlocked video track with room there,
 * else on a new track above the others. An order with only `overlay` goes on the overlay track.
 */
export function addSceneToProject(project: StudioProject, order: Order, start: number, dur: number, seed: string): { project: StudioProject; clipIds: string[]; track: string } {
  const only = order.use === 'overlay', ids: string[] = []; let tracks = project.tracks, label = '';
  const room = (t: TimelineTrack) => !t.clips.some((c) => c.startTime < start + dur - 0.01 && c.startTime + c.duration > start + 0.01);
  const put = (type: 'video' | 'overlay', name: string, spec: unknown) => {
    let t = tracks.find((x) => x.type === type && !x.locked && x.visible && room(x)); if (!t) { const n = createTrack(type, tracks.length + 1); t = { ...n, id: `${n.id}_${seed}`, label: type === 'video' ? 'Scenes' : 'Overlays', clips: [] }; const last = tracks.reduce((k, x, i) => (x.type === 'video' || x.type === 'overlay' ? i : k), -1); tracks = [...tracks.slice(0, last + 1), t, ...tracks.slice(last + 1)]; }
    const id = `clip_scene_${seed}_${ids.length}`; ids.push(id); label ||= t.label; const clip = sceneClip(t.id, id, name, start, dur, spec, type); tracks = tracks.map((x) => (x.id === t!.id ? { ...x, clips: [...x.clips, clip].sort((a, b) => a.startTime - b.startTime) } : x));
  };
  if (!only) put('video', order.use, expandScene(order, dur)); const ov = overlaySpec(order); if (ov) put('overlay', 'overlay', ov); if (!ids.length) throw new Error('Nothing to add: give "use" (a scene) or "overlay" (a list).');
  return { project: { ...project, tracks, duration: Math.max(project.duration, r3(start + dur)) }, clipIds: ids, track: label };
}
/** where the next full-screen scene goes: after the last picture */
export const scenesEnd = (project: StudioProject) => r3(Math.max(0, ...project.tracks.filter((t) => t.type === 'video').flatMap((t) => t.clips.map((c) => c.startTime + c.duration))));
let demoIds: Set<string> | null = null;
/** a project that still shows the demo video, without the demo's clips (own clips stay) */
export function withoutDemo(project: StudioProject): StudioProject {
  if (!project.tracks.some((t) => t.clips.some((c) => c.assetId === 'asset_shrine_main'))) return project;
  demoIds ??= new Set(createInitialProject().tracks.flatMap((t) => t.clips.map((c) => c.id)));
  const tracks = project.tracks.map((t) => (t.locked ? t : { ...t, subtitle: '', ...(t.cameraNodes ? { cameraNodes: [] } : {}), clips: t.clips.filter((c) => !demoIds!.has(c.id) && c.assetId !== 'asset_shrine_main') }));
  return { ...project, tracks, duration: r3(Math.max(0, ...tracks.flatMap((t) => t.clips.map((c) => c.startTime + c.duration)))) };
}
