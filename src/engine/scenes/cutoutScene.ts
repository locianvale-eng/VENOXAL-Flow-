/** Scene "cutout" (order shot.cutout without a place): a ready person on a ready ground picture, an own photo or a moving background */
import { drawBackground, type BackgroundInput } from './backgrounds';
import { puff } from './alive';
import { blob } from './mapElements';
import { cover, imageOf, type Look } from './kit';
import { drawPerson } from '../readyPeoplePictures';
import { camOf, FALL, landed, partsAt, sideOf, standAt, walkedOn, type GroundShot, type Who } from './readyPeople';
export interface CutoutSpec extends GroundShot { scene: 'cutout'; who?: Who; /** a ready ground (the story tools add `picture`) */ ground?: string; picture?: { image: string; u: number; top: number; bottom: number; high: number }; /** an own photo behind the person */ image?: string; background?: BackgroundInput; shadow?: number | boolean }

export function drawCutoutScene(ctx: CanvasRenderingContext2D, W: number, H: number, look: Look, given: CutoutSpec, t: number, dur: number): void {
  const s: CutoutSpec = { ...given, acts: landed(given.acts), plate: given.picture ?? null }, { who, picture: p } = s, aspect = W / H, at = standAt(s, t, dur, aspect), im = imageOf(p?.image ?? s.image ?? '');
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (p && im) { const k = im.width / (2 * p.u), h = at.win.h, w = h * aspect; ctx.drawImage(im, (at.win.u - w / 2 + p.u) * k, (at.win.v - h / 2 - p.top) * k, w * k, h * k, 0, 0, W, H); } else if (s.image && im) cover(ctx, im, { x: 0, y: 0, w: W, h: H }); else drawBackground(ctx, W, H, look, s.background, t);
  ctx.restore(); if (!who) return;
  const x = W / 2 + ((at.u - at.win.u) / at.win.h) * H, y = H / 2 + ((at.v - at.win.v) / at.win.h) * H, px = at.k * H, lift = at.lift * H, way = walkedOn(s, dur, aspect), cam = camOf(who.sheet, at.cam), size = s.size ?? 1;
  const pose = (b: number) => ({ parts: partsAt(who.sheet, s.acts, b, (c, d) => way(c, d) / size), side: sideOf(who.sheet, standAt(s, b, dur, aspect).deg), cam }), now = pose(t), fall = s.acts.find((a) => a.do === 'fall');
  if (lift && fall) { const k = (t - fall.t) / FALL; blob(ctx, x, y, px * 0.42, px * 0.42 * Math.sin((cam * Math.PI) / 180), 0.5 * k * k); }
  drawPerson(ctx, who, now.parts, { x, y, px, side: now.side, cam, lift, shadow: s.shadow === false ? 0 : typeof s.shadow === 'number' ? s.shadow : 1 }, pose(t + 1 / 30));
  if (fall && t > fall.t + FALL) puff(ctx, x, y, px * 0.9, t - fall.t - FALL, false, 3);
}
