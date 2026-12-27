// "guide": true in a story: goes through the finished job once, scene by scene, and writes spec.guided (src/engine/guidePlan.ts) into every map scene.
// Also keeps the way of the eye (job.eyePath: number, second, place on the picture) for the preview sheet.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
let engine;
export async function planEngine() {
  if (!engine) { engine = process.versions.bun ? await import('../../src/engine/robotPlan.ts') : await (await import('tsx/esm/api')).tsImport('../../src/engine/robotPlan.ts', import.meta.url); engine.readMapsWith(async (rel) => JSON.parse(fs.readFileSync(path.join(root, 'public/maps', rel), 'utf8'))); }
  return engine;
}
export const sizeOfJob = (job) => { const shape = job.project?.exportSettings?.aspectRatio; return [shape === '16:9' ? 1920 : 1080, shape === '16:9' || shape === '1:1' ? 1080 : 1920]; };
export const mapClips = (job) => (job.project?.tracks ?? []).flatMap((t) => (t.id === 'track_video_main' ? t.clips : [])).map((c, i) => ({ n: i + 1, clip: c, spec: job.assets?.[c.assetId]?.spec }));

/** plans all scenes with "guide"; gives { notes, scenes }: how many scenes, and what is left for a person */
export async function guideJob(job, words = []) {
  const list = mapClips(job), notes = [], eye = []; if (!list.some((x) => x.spec?.scene === 'map' && x.spec.guide)) return { notes, scenes: 0, slowed: 0 };
  const { guideScene, planMap } = await planEngine(), [W, H] = sizeOfJob(job); let before = {}, scenes = 0, slowed = 0;
  for (const { n, clip, spec } of list) {
    if (spec?.scene !== 'map') { before = { a2: before.a2, at: before.at }; continue; }
    if (!spec.guide) { const p = await planMap(spec, W, H, clip.duration, spec.after && before.cam ? { cam: before.cam } : null); before = { a2: before.a2, at: before.at, cam: p.cam(clip.duration) }; continue; }
    const r = await guideScene(spec, W, H, clip.duration, before, words.filter((w) => /[.!?]["')]*$/.test(w.text) && w.end > clip.startTime).map((w) => +(w.end - clip.startTime + 0.15).toFixed(3))); scenes++; if (r.guided.warp) slowed++; if (Object.keys(r.guided).length) spec.guided = r.guided; else delete spec.guided;
    for (const x of r.notes) notes.push({ scene: n, ...x, t: +(clip.startTime + x.t).toFixed(2) }); for (const x of r.path) eye.push({ n: eye.length + 1, t: +(clip.startTime + x.t).toFixed(2), scene: n, name: x.name, x: x.x, y: x.y }); before = r.end;
  }
  if (eye.length) job.eyePath = eye; else delete job.eyePath; return { notes, scenes, slowed };
}
/** second of the scene in which the camera reaches what it would have shown at `t` without the guide (sounds of camera moves) */
export function unwarped(w, t) { if (!w?.length || t <= 0 || t >= w.at(-1)[1]) return t; for (let i = 1; i < w.length; i++) if (w[i][1] >= t) { const [x0, y0] = w[i - 1], [x1, y1] = w[i]; return y1 > y0 ? x0 + ((x1 - x0) * (t - y0)) / (y1 - y0) : x1; } return t; }
