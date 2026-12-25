/** Browser side of Claude's ready-made scene tools: put a scene or overlay on the timeline as one undo step. */
import type { StudioProject } from '../types/studio';
import { getCanvasDimensions } from './exportEstimator';
import { addSceneToProject, prepareProjectScenes } from './scenes/sceneClips';
import { loadLines, type Order } from './scenes/presets';

export interface SceneCommandDeps { project: StudioProject; commitProject: (updater: (prev: StudioProject) => StudioProject) => void; notify: (message: string) => void }
export const isSceneCommand = (command: string) => command === 'add_scene';

export async function runSceneCommand(_command: string, args: Record<string, unknown>, d: SceneCommandDeps): Promise<unknown> {
  const order = args.order as Order, dur = Number(args.duration) || 5, end = Math.max(0, ...d.project.tracks.flatMap((t) => t.clips.filter((c) => t.type === 'video' && c.kind === 'video').map((c) => c.startTime + c.duration)));
  const start = typeof args.startTime === 'number' ? args.startTime : order.use === 'overlay' ? 0 : end, seed = Date.now().toString(36);
  await loadLines([order]);
  const next = addSceneToProject(d.project, order, start, dur, seed);
  // unknown places or missing pictures fail here, before anything changes
  const { width, height } = getCanvasDimensions('720p', d.project.exportSettings.aspectRatio); await prepareProjectScenes({ ...next.project, tracks: next.project.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => next.clipIds.includes(c.id)) })) }, Math.round(width), Math.round(height));
  d.commitProject((prev) => addSceneToProject(prev, order, start, dur, seed).project); d.notify(`Claude added a ready-made scene (${order.use})`);
  return { clipIds: next.clipIds, track: next.track, startTime: start, duration: dur, projectDurationSec: next.project.duration, tip: `Look at it with capture_frame at ${(start + dur * 0.8).toFixed(1)} s.` };
}
