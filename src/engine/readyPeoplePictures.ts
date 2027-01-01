/**
 * Draws the ready people (see scenes/readyPeople.ts). Every file is a small moving picture (AVIF with see-through parts); single pictures are
 * taken out of it by their number, so the video is the same however it is split up for rendering. A picture that is not there yet is noted:
 * the renderer waits for it (peopleReady) and draws the frame again.
 */
import type { PersonPart, Who } from './scenes/readyPeople';
type C = CanvasRenderingContext2D;
declare const ImageDecoder: { new (o: { data: ArrayBuffer; type: string }): { completed: Promise<void>; decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }> } };
type Film = Promise<InstanceType<typeof ImageDecoder>>;
const films = new Map<string, Film>(), got = new Map<string, ImageBitmap>(), due = new Map<string, Promise<void>>(), KEEP = 90;
let missed = 0, failed: Error | null = null;

function film(url: string): Film {
  let f = films.get(url); if (!f) { if (typeof ImageDecoder === 'undefined') throw new Error('ready people need a browser with ImageDecoder (Chrome, Edge)'); films.set(url, (f = fetch(url).then(async (r) => { if (!r.ok) throw new Error(`ready person: ${url} is missing`); const d = new ImageDecoder({ data: await r.arrayBuffer(), type: 'image/avif' }); await d.completed; return d; }))); } return f;
}
/** the picture, or null (then it is being fetched) */
function picture(url: string, i: number, ahead = false): ImageBitmap | null {
  const key = `${url}#${i}`, im = got.get(key); if (im) { got.delete(key); got.set(key, im); return im; } if (!ahead) missed++;
  if (!due.has(key)) due.set(key, film(url).then((d) => d.decode({ frameIndex: i })).then(async ({ image }) => { const b = await createImageBitmap(image); image.close(); got.set(key, b); for (const [k, x] of got) { if (got.size <= KEEP) break; got.delete(k); x.close(); } }).catch((e) => { failed = e; }).finally(() => { due.delete(key); if (typeof window !== 'undefined') window.dispatchEvent(new Event('venoxal:scene-ready')); })); return null;
}
/** waits for everything that was asked for. true = the frame just drawn lacked a picture and has to be drawn again */
export async function peopleReady(): Promise<boolean> { const again = missed > 0; missed = 0; while (due.size) await Promise.all(due.values()); if (failed) { const e = failed; failed = null; throw e; } return again; }

export interface PersonSpot { /** middle between the feet */ x: number; y: number; /** pixels of a metre */ px: number; side: number; cam: number; /** 0 = none, 1 = usual */ shadow?: number; /** pixels above the ground */ lift?: number }
/** draws a person; `next` = the pictures of the frame after this one, fetched ahead. Gives back the box of the body */
export function drawPerson(ctx: C, who: Who, parts: PersonPart[], s: PersonSpot, next?: { parts: PersonPart[]; side: number; cam: number }): { x: number; y: number; w: number; h: number } | null {
  const { sheet } = who, k = s.px / sheet.ppm, a0 = ctx.globalAlpha, strong = s.shadow ?? 1, lift = s.lift ?? 0; let box: ReturnType<typeof drawPerson> = null; ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const of = (p: PersonPart) => ({ p, c: sheet.clips[`${p.move}-${s.cam}`], im: picture(who.files[`${p.move}-${s.cam}`][s.side], p.i) }), list = parts.map(of);
  list.forEach(({ p, c, im }, n) => { if (!im || !c.shadow || !strong || lift) return; const d = sheet.shadowScale * k, [w, h] = c.shadow, [fx, fy] = c.shadowFoot!, b = list[n + 1]?.c.shadow ? 1 - parts[n + 1].a : 1; ctx.globalAlpha = Math.min(1, a0 * (n ? p.a : b) * strong); ctx.drawImage(im, 0, c.h, w, h, s.x - fx * d, s.y - fy * d, w * d, h * d); });
  for (const { p, c, im } of list) { if (!im) continue; ctx.globalAlpha = a0 * p.a; const x = s.x - c.foot[0] * k, y = s.y - lift - c.foot[1] * k; ctx.drawImage(im, 0, 0, c.w, c.h, x, y, c.w * k, c.h * k); box = { x, y, w: c.w * k, h: c.h * k }; }
  ctx.restore(); if (next) for (const p of next.parts) picture(who.files[`${p.move}-${next.cam}`][next.side], p.i, true); return box;
}
