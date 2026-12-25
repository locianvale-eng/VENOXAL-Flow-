/**
 * The ready-made satellite map under the satellite tiles: wide shots are exactly the picture `map.*` scenes show, and closer in
 * the sharp tiles fade in over it. Same camera, same colours, so a map scene can run into a satellite flight without a jump.
 */
import { poolC } from '../maskOps';
import type { View } from '../mapCamera';
import { drawGround, loadHiRelief, prepareGround, type HiRelief } from './mapGround';
import { MAP_STYLES, type MapStyle } from './mapStyles';
import { mapView, seenBox, type MapView } from './mapView';
import { countriesAt, loadHd, loadWater, waterFeatures, type AreaFeature } from './places';

const style: MapStyle = { ...MAP_STYLES.satellite, vignette: 0 };
const boxes = new WeakMap<object, [number, number, number, number]>();
export function bbox(f: { geometry: any }): [number, number, number, number] { let b = boxes.get(f); if (b) return b; b = [180, 90, -180, -90]; const walk = (c: any) => { if (typeof c[0] === 'number') { b![0] = Math.min(b![0], c[0]); b![1] = Math.min(b![1], c[1]); b![2] = Math.max(b![2], c[0]); b![3] = Math.max(b![3], c[1]); } else c.forEach(walk); }; walk(f.geometry.coordinates); boxes.set(f, b); return b; }
export function visible<T extends { geometry: any }>(fs: T[], s: [number, number, number, number]): T[] { return fs.filter((f) => { const b = bbox(f); if (b[3] < s[1] || b[1] > s[3]) return false; return [-360, 0, 360].some((o) => b[2] + o >= s[0] && b[0] + o <= s[2]); }); }
/** the outline of many areas as one path: finding the pixels of thousands of coast points is slow, so it is done once per frame */
export function shapeOf(v: MapView, seen: AreaFeature[]): Path2D { const p = new Path2D(), d = v.path(p as unknown as CanvasRenderingContext2D); for (const f of seen) d(f as never); return p; }
/** white-on-black (red channel) picture of the land seen by v; lakes are water */
export function landPicture(name: string, v: MapView, seen: AreaFeature[], u: number, /** the outline of `seen`, worked out once and used again for the borders */ shape: Path2D = shapeOf(v, seen)): CanvasRenderingContext2D {
  const m = poolC(name, v.W, v.H); m.fillStyle = '#000'; m.fillRect(0, 0, v.W, v.H); const mp = v.path(m);
  m.fillStyle = '#f00'; m.fill(shape); m.strokeStyle = '#f00'; m.lineWidth = 0.6 * u; m.stroke(shape);
  const w = waterFeatures(); if (w && v.ppd > 9) { m.beginPath(); for (const f of v.kind === 'world' ? w.lakes : visible(w.lakes, seenBox(v))) mp(f as never); m.fillStyle = '#000'; m.fill(); }
  return m;
}

const his = new WeakMap<object, HiRelief | null>();
let ready = false;
/** zoom (at 1080 px) where the tiles start to show, and where they fully cover the ready-made map */
export const BASE_ZOOM: [number, number] = [8.6, 9.8];
export async function prepareBase(owner: object, views: View[]): Promise<void> {
  await Promise.all([loadHd(), loadWater(), prepareGround(style)]); ready = true;
  let box = null as [number, number, number, number] | null;
  for (const w of views) { if (w.zoom0 > BASE_ZOOM[1] + 0.2 && w.sinP < 0.5) continue; const b = seenBox(mapView('flat', { ...w.cam, zoom: w.zoom0 }, w.W, w.H)); if (b[2] - b[0] > 200) continue; if (!box) { box = b; continue; } const sh: number = Math.round((box[0] - b[0]) / 360) * 360; box = [Math.min(box[0], b[0] + sh), Math.min(box[1], b[1]), Math.max(box[2], b[2] + sh), Math.max(box[3], b[3])]; }
  his.set(owner, box ? await loadHiRelief(box) : null);
}
export interface BaseDrawing { picture: HTMLCanvasElement; /** red = land */ land: HTMLCanvasElement }
export function drawBase(owner: object, w: View): BaseDrawing | null {
  if (!ready) return null; const v = mapView('flat', { ...w.cam, zoom: w.zoom0 }, w.W, w.H), u = Math.min(w.W, w.H) / 1080;
  const all = countriesAt(v.ppd > 30 ? 'hd' : v.ppd > 7 ? 'mid' : 'low'), m = landPicture('bm-land', v, visible(all, seenBox(v)), u);
  return { picture: drawGround(v, style, m.canvas, null, his.get(owner) ?? null, { dim: 0, stars: 0 }), land: m.canvas };
}
