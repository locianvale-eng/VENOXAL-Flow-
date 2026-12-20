// Small alpha-mask helpers shared by the map layers (country outlines, areas): pooled scratch canvases + mask edge.
const pool = new Map<string, HTMLCanvasElement>();
export function poolC(name: string, w: number, h: number): CanvasRenderingContext2D {
  let c = pool.get(name); if (!c) { c = document.createElement('canvas'); pool.set(name, c); }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d')!; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.shadowBlur = 0; x.clearRect(0, 0, w, h);
  return x;
}
/** Outline of an alpha mask (e.g. country fill already clipped to the real coast): a band ~w px wide centred on the mask edge.
 *  edge = dilate(M) ∩ dilate(not M); "not M" is limited to the canvas so the screen border never becomes an edge. */
export function maskEdge(mask: HTMLCanvasElement, w: number, name = 'edge'): HTMLCanvasElement {
  const W = mask.width, H = mask.height, r = Math.max(0.75, w / 2), n = r < 2 ? 8 : 12;
  const offs: [number, number][] = [[0, 0]]; for (let i = 0; i < n; i++) offs.push([Math.cos((i / n) * 2 * Math.PI) * r, Math.sin((i / n) * 2 * Math.PI) * r]);
  if (r > 2.5) for (let i = 0; i < n; i++) offs.push([Math.cos(((i + 0.5) / n) * 2 * Math.PI) * r * 0.5, Math.sin(((i + 0.5) / n) * 2 * Math.PI) * r * 0.5]);
  const inv = poolC(name + 'i', W, H); inv.fillStyle = '#000'; inv.fillRect(0, 0, W, H); inv.globalCompositeOperation = 'destination-out'; inv.drawImage(mask, 0, 0);
  const di = poolC(name + 'd', W, H); for (const [x, y] of offs) di.drawImage(inv.canvas, x, y);
  const e = poolC(name, W, H); for (const [x, y] of offs) e.drawImage(mask, x, y);
  e.globalCompositeOperation = 'destination-in'; e.drawImage(di.canvas, 0, 0); e.globalCompositeOperation = 'source-over';
  return e.canvas;
}
