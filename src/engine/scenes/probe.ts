/**
 * What is where in one frame, for the automatic look check (scripts/look.mjs): every text and every model with its box.
 * Off (null) in normal use, so drawing costs nothing extra.
 */
export interface ProbeText { text: string; x: number; y: number; w: number; h: number; size: number; a: number; caption: boolean }
export interface ProbeModel { name: string; x: number; y: number; w: number; h: number; a: number; /** what it stands on */ on: 'sea' | 'land' | 'coast'; needs: 'sea' | 'land' | 'any' }
/** a flag on a map: on a pole, in a round badge, or filling its country; "area" = a highlighted country without a flag */
export interface ProbeFlag { name: string; kind: 'pole' | 'badge' | 'fill' | 'area'; /** it is being spoken about */ said?: boolean; x: number; y: number; w: number; h: number; a: number }
/** a sticker as it finally stands, after the app has moved it off names and other stickers */
export interface ProbeSticker { name: string; x: number; y: number; w: number; h: number; a: number }
export interface ProbeGround { zoom: number; sea: [number, number][] }
export const probe: { stickers: ProbeSticker[] | null; texts: ProbeText[] | null; models: ProbeModel[] | null; flags: ProbeFlag[] | null; /** of a map: how close the camera is, and dots that are surely open sea (shares of the picture), only over satellite pictures */ ground: ProbeGround | null; caption: boolean } = { stickers: null, texts: null, models: null, flags: null, ground: null, caption: false };

const SEA = ['ship', 'boat', 'submarine', 'tanker', 'carrier', 'whale'], AIR = ['plane', 'fighter', 'helicopter', 'rocket', 'dot', 'arrow', 'storm'];
export const needsOf = (vehicle: string): ProbeModel['needs'] => (SEA.includes(vehicle) ? 'sea' : AIR.includes(vehicle) ? 'any' : 'land');
/** ground at a place on the half-degree sea grid (1 = water): only "land" or "sea" when all neighbours agree, so coasts never count as wrong */
export function groundAt(g: Uint8Array, W: number, H: number, [lon, lat]: [number, number]): ProbeModel['on'] {
  const cx = Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * W), cy = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H))); let sea = 0, n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const y = cy + dy; if (y < 0 || y >= H) continue; n++; sea += g[y * W + ((cx + dx + W) % W)] ? 1 : 0; }
  return sea === n ? 'sea' : sea === 0 ? 'land' : 'coast';
}

/** while `run` draws, every fillText on a canvas of this size is noted */
export function watchTexts(W: number, H: number, run: () => void): { texts: ProbeText[]; models: ProbeModel[]; flags: ProbeFlag[]; ground: ProbeGround | null; stickers: ProbeSticker[] } {
  const P = CanvasRenderingContext2D.prototype, old = P.fillText, texts: ProbeText[] = (probe.texts = []), models: ProbeModel[] = (probe.models = []), flags: ProbeFlag[] = (probe.flags = []), stickers: ProbeSticker[] = (probe.stickers = []); probe.ground = null; let ground: ProbeGround | null = null;
  P.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, max?: number) {
    if (max === undefined) old.call(this, text, x, y); else old.call(this, text, x, y, max);
    if (this.canvas.width !== W || this.canvas.height !== H || !String(text).trim()) return;
    const m = this.measureText(text), k = this.getTransform(), c = /rgba\([^)]*,\s*([\d.]+)\)/.exec(String(this.fillStyle)), a = this.globalAlpha * (c ? Number(c[1]) : 1); if (a < 0.05) return;
    const pts = [[x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent], [x + m.actualBoundingBoxRight, y - m.actualBoundingBoxAscent], [x - m.actualBoundingBoxLeft, y + m.actualBoundingBoxDescent], [x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent]].map(([px, py]) => [k.a * px + k.c * py + k.e, k.b * px + k.d * py + k.f]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), size = (parseFloat(/([\d.]+)px/.exec(this.font)?.[1] ?? '20')) * Math.hypot(k.c, k.d);
    texts.push({ text: String(text), x: Math.min(...xs) / W, y: Math.min(...ys) / H, w: (Math.max(...xs) - Math.min(...xs)) / W, h: (Math.max(...ys) - Math.min(...ys)) / H, size: size / H, a: +a.toFixed(2), caption: probe.caption });
  };
  try { run(); } finally { ground = probe.ground; probe.ground = null; P.fillText = old; probe.texts = probe.models = probe.flags = probe.stickers = null; }
  const share = <T extends { x: number; y: number; w: number; h: number }>(m: T): T => ({ ...m, x: m.x / W, y: m.y / H, w: m.w / W, h: m.h / H }); return { texts, models: models.map(share), flags: flags.map(share), ground, stickers: stickers.map(share) };
}
