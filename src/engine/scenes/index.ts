/**
 * Ready-made scenes (asset kind "procedural-scene"): maps, charts, explainers, overlays and backgrounds.
 * prepareScene() loads what a scene needs (map data, flags, photos); renderScene() is then a pure function of time.
 */
import { flagReady, flagImage } from '../flags';
import { drawBackground, type BackgroundInput } from './backgrounds';
import { drawChart, flagCode, type ChartSpec } from './charts';
import { drawExplainer, type ExplainerSpec } from './explainers';
import { frameOf, loadImage, lookOf } from './kit';
import { loadHeightTiles } from '../mapTerrain';
import { mapHeightKeys, mapTileKeys, prepareMap, renderMap, type MapSpec } from './mapScene';
import { preloadTiles } from '../tileRenderer';
import { drawOverlays, type OverlaySpec } from './overlays';
import { loadSticker, setOf } from './stickers';
import { drawCutoutScene, type CutoutSpec } from './cutoutScene';
import { needsWho } from './readyPeople';

type Common = { look?: string; background?: BackgroundInput; captions?: boolean };
export type SceneSpec = MapSpec | (ChartSpec & Common) | (ExplainerSpec & Common) | OverlaySpec | (CutoutSpec & Common) | ({ scene: 'background' } & Common);
export type { MapSpec, ChartSpec, ExplainerSpec, OverlaySpec };

/** every flag name and picture inside a spec */
function wants(x: unknown, flags: Set<string>, images: Set<string>): void {
  if (Array.isArray(x)) return x.forEach((y) => wants(y, flags, images));
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) { if (k === 'flag' && typeof v === 'string') { const c = flagCode(v); if (!c) throw new Error(`No flag for "${v}": use a country name.`); flags.add(c); } else if (k === 'image' && typeof v === 'string') images.add(v); else wants(v, flags, images); }
}
export async function prepareScene(spec: SceneSpec, W: number, H: number, duration = 8): Promise<void> {
  await (await import('./sceneFonts')).loadSceneFonts();
  if (spec.scene === 'map') return prepareMap(spec, W, H, duration);
  if (spec.scene === 'cutout') needsWho(spec);
  const flags = new Set<string>(), images = new Set<string>(); wants(spec, flags, images);
  if (spec.scene === 'overlay') await Promise.all(spec.items.map((o) => o.type === 'sticker' && loadSticker(o, setOf(lookOf(spec.look), o.set))));
  await Promise.all([...[...flags].map((f) => (flagImage(f), flagReady(f))), ...[...images].map((u) => loadImage(u))]);
}
/** the sharp satellite pictures of a close-up map, in the editor (needs prepareScene first). Without them the scene shows the ready-made map: it works, but soft */
export async function sharpenScene(spec: SceneSpec, W: number, H: number, duration = 8): Promise<void> {
  const keys = spec.scene === 'map' ? mapTileKeys(spec, W, H, duration) : [], high = spec.scene === 'map' ? mapHeightKeys(spec, W, H, duration) : []; if (!keys.length && !high.length) return;
  await fetch('/__tiles/need', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys: [...keys, ...high] }) }).catch(() => null); await preloadTiles(keys); await loadHeightTiles(high);
}
/** the paused editor preview draws again once a scene has its data */
const redraw = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('venoxal:scene-ready')); };
const loading = new WeakMap<object, Set<string>>();
export function renderScene(ctx: CanvasRenderingContext2D, W: number, H: number, spec: SceneSpec, t: number, dur: number): void {
  const look = lookOf(spec.look);
  if (spec.scene === 'map') {
    if (renderMap(ctx, W, H, spec, t)) return;
    // live editor: not loaded yet at this size, so load in the background and show the look's colour until then
    let s = loading.get(spec); if (!s) loading.set(spec, (s = new Set())); if (!s.has(`${W}x${H}`)) { s.add(`${W}x${H}`); prepareScene(spec, W, H, dur).then(redraw).then(() => sharpenScene(spec, W, H, dur)).then(redraw).catch((e) => console.error('map scene:', e)); }
    drawBackground(ctx, W, H, look, 'plain', t); return;
  }
  if (!loading.has(spec)) { loading.set(spec, new Set()); prepareScene(spec, W, H, dur).then(redraw).catch((e) => console.error('scene:', e)); }
  if (spec.scene === 'overlay') return drawOverlays(ctx, W, H, look, spec.items, t, dur);
  if (spec.scene === 'cutout') return drawCutoutScene(ctx, W, H, look, spec, t, dur);
  drawBackground(ctx, W, H, look, spec.background, t);
  if (spec.scene === 'background') return;
  ctx.save(); const fr = frameOf(W, H, spec.captions !== false);
  if (spec.scene.startsWith('chart.')) drawChart(ctx, fr, look, spec as ChartSpec, t, dur); else drawExplainer(ctx, fr, look, spec as ExplainerSpec, t, dur);
  ctx.restore();
}
