/**
 * Scene transitions. `A` = everything drawn below the incoming clip (the outgoing picture), `B` = the incoming clip on its own.
 * composeTransition draws the blend for progress p (0..1) onto ctx. All deterministic (no Math.random).
 *   dissolve | whip | zoom | flash | dip | glitch | luma | punch(match-cut on beat) | dive (through the middle of the picture into the next one; dir out = back again) | ink (the next picture comes through growing spots of ink)
 */
export type TransType = 'dissolve' | 'whip' | 'zoom' | 'flash' | 'dip' | 'glitch' | 'luma' | 'punch' | 'dive' | 'ink';
export interface Trans { type: string; dur?: number; dir?: 'left' | 'right' | 'up' | 'down' | /* dive only */ 'in' | 'out'; color?: string; softness?: number }
export const TRANS_TYPES = ['dissolve', 'whip', 'zoom', 'flash', 'dip', 'glitch', 'luma', 'punch', 'dive', 'ink'];
export const TRANS_DEFAULT_DUR: Record<string, number> = { dissolve: 0.5, whip: 0.45, zoom: 0.5, flash: 0.35, dip: 0.7, glitch: 0.4, luma: 0.6, punch: 0.3, dive: 0.8, ink: 1 };

const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const inOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const outC = (x: number) => 1 - (1 - x) ** 3;
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

const pool: Record<string, HTMLCanvasElement> = {};
function scratch(name: string, w: number, h: number) {
  let c = pool[name];
  if (!c) c = pool[name] = document.createElement('canvas');
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d')!; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; x.clearRect(0, 0, w, h);
  return { c, x };
}

/** draw src with a scale about the centre + translation, averaged over n sub-positions (directional / radial motion blur) */
function smear(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, o: { dx?: number; dy?: number; scale?: number; sx?: number; sy?: number; ss?: number; alpha?: number; n?: number }) {
  const W = src.width, H = src.height, n = Math.max(1, o.n ?? 1);
  if (n === 1 || (!o.sx && !o.sy && !o.ss)) {
    ctx.save(); ctx.globalAlpha *= o.alpha ?? 1; ctx.translate(W / 2 + (o.dx ?? 0), H / 2 + (o.dy ?? 0)); const s = o.scale ?? 1; ctx.scale(s, s); ctx.drawImage(src, -W / 2, -H / 2); ctx.restore(); return;
  }
  const t = scratch('smear', W, H);
  for (let k = 0; k < n; k++) {
    const f = k / (n - 1) - 0.5;
    t.x.globalAlpha = 1 / (k + 1); t.x.save();
    t.x.translate(W / 2 + (o.dx ?? 0) + f * (o.sx ?? 0), H / 2 + (o.dy ?? 0) + f * (o.sy ?? 0)); const s = (o.scale ?? 1) * (1 + f * (o.ss ?? 0)); t.x.scale(s, s);
    t.x.drawImage(src, -W / 2, -H / 2); t.x.restore();
  }
  ctx.save(); ctx.globalAlpha *= o.alpha ?? 1; ctx.drawImage(t.c, 0, 0); ctx.restore();
}

export function composeTransition(ctx: CanvasRenderingContext2D, A: HTMLCanvasElement, B: HTMLCanvasElement, tr: Trans, pIn: number): void {
  const W = A.width, H = A.height, p = Math.max(0, Math.min(1, pIn)), type = tr.type, dir = tr.dir ?? 'left';
  const vx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0, vy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const overlayColor = (color: string, a: number) => { if (a <= 0.002) return; ctx.save(); ctx.globalAlpha = Math.min(1, a); ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); ctx.restore(); };
  if (type === 'dissolve') {
    ctx.drawImage(A, 0, 0); ctx.globalAlpha = inOut(p); ctx.drawImage(B, 0, 0);
  } else if (type === 'whip') {
    const e = inOut(p), blur = Math.sin(Math.PI * p) ** 0.8, bx = Math.abs(vx) * W * 0.16 * blur, by = Math.abs(vy) * H * 0.16 * blur;
    // outgoing slides off in the travel direction, incoming slides in from the opposite side
    smear(ctx, A, { dx: vx * e * W, dy: vy * e * H, sx: bx, sy: by, n: 9 });
    smear(ctx, B, { dx: -vx * (1 - e) * W, dy: -vy * (1 - e) * H, sx: bx, sy: by, n: 9 });
  } else if (type === 'zoom') {
    const e = inOut(p), blur = Math.sin(Math.PI * p);
    smear(ctx, A, { scale: 1 + 2.2 * e * e, ss: 0.9 * blur, n: 9, alpha: 1 - sm(0.35, 0.7, p) });
    smear(ctx, B, { scale: 1.9 - 0.9 * e, ss: -0.9 * blur, n: 9, alpha: sm(0.3, 0.7, p) });
  } else if (type === 'flash' || type === 'dip') {
    const col = tr.color ?? (type === 'flash' ? '#ffffff' : '#000000'), peak = type === 'flash' ? 0.3 : 0.5;
    const a = p < peak ? sm(0, peak, p) : 1 - sm(peak, 1, p) ** 0.7;
    ctx.drawImage(p < peak ? A : B, 0, 0); overlayColor(col, type === 'flash' ? a ** 0.7 : a);
  } else if (type === 'glitch') {
    const frame = Math.floor(p * 12), src = p < 0.5 ? A : B, amt = Math.sin(Math.PI * p);
    const t = scratch('glitch', W, H), bands = 10;
    for (let i = 0; i < bands; i++) {   // horizontal slices with seeded offsets
      const y0 = Math.floor((i / bands) * H), y1 = Math.floor(((i + 1) / bands) * H), off = (hash(frame * 17 + i) - 0.5) * W * 0.18 * amt * (hash(frame * 3 + i * 7) > 0.45 ? 1 : 0.15);
      t.x.drawImage(src, 0, y0, W, y1 - y0, off, y0, W, y1 - y0);
    }
    const split = amt * W * 0.022, ch = scratch('glitch-ch', W, H);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'lighter';
    ([['#ff0000', -split], ['#00ff00', 0], ['#0000ff', split]] as const).forEach(([col, dx]) => {
      ch.x.globalCompositeOperation = 'source-over'; ch.x.clearRect(0, 0, W, H); ch.x.drawImage(t.c, dx, 0);
      ch.x.globalCompositeOperation = 'multiply'; ch.x.fillStyle = col; ch.x.fillRect(0, 0, W, H);
      ctx.drawImage(ch.c, 0, 0);
    });
    ctx.globalCompositeOperation = 'source-over';
  } else if (type === 'luma') {
    // soft wipe: B is revealed behind a moving gradient edge
    const soft = Math.max(0.05, tr.softness ?? 0.35), e = inOut(p), t = scratch('luma', W, H);
    const dx = vx || (vy ? 0 : -1), dy = vy, len = Math.abs(dx) * W + Math.abs(dy) * H;   // edge travels along (dx,dy)
    const sx = W / 2 - (dx * len) / 2, sy = H / 2 - (dy * len) / 2, q = e * (1 + soft) * len;
    t.x.drawImage(B, 0, 0); t.x.globalCompositeOperation = 'destination-in';
    const g = t.x.createLinearGradient(sx + dx * (q - soft * len), sy + dy * (q - soft * len), sx + dx * q, sy + dy * q);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    t.x.fillStyle = g; t.x.fillRect(0, 0, W, H);
    ctx.drawImage(A, 0, 0); ctx.drawImage(t.c, 0, 0);
  } else if (type === 'punch') {
    const e = outC(p);
    ctx.drawImage(p < 0.02 ? A : B, 0, 0);
    if (p >= 0.02) { ctx.clearRect(0, 0, W, H); smear(ctx, B, { scale: 1.16 - 0.16 * e, ss: 0.12 * (1 - e), n: 5 }); }
    overlayColor(tr.color ?? '#ffffff', 0.45 * (1 - e) ** 2);
  } else if (type === 'dive') {
    // one camera move: what is near passes by at the edges, what is far opens in the middle. Backwards for the way out
    const out = tr.dir === 'out', e = inOut(out ? 1 - p : p), near = out ? B : A, far = out ? A : B, blur = Math.sin(Math.PI * p), open = 1.7 * e, t = scratch('dive', W, H);
    smear(ctx, near, { scale: 1 + 2.4 * e * e, ss: 0.5 * blur, n: blur > 0.05 ? 9 : 1 });
    if (e > 0.001) { const s = 0.72 + 0.28 * Math.min(1, open); smear(t.x, far, { scale: s, ss: 0.12 * blur, n: blur > 0.05 ? 5 : 1 }); if (open < 1.69) { t.x.save(); t.x.globalCompositeOperation = 'destination-in'; t.x.translate(W / 2, H / 2); t.x.scale(W / 2, H / 2); const r = Math.min(open, open < 1 ? s * 0.98 : 9), g = t.x.createRadialGradient(0, 0, Math.max(0, r * 0.45), 0, 0, Math.max(0.01, r)); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); t.x.fillStyle = g; t.x.fillRect(-1, -1, 2, 2); t.x.restore(); } ctx.drawImage(t.c, 0, 0); }
  } else if (type === 'ink') {
    // spots of ink with frayed edges run into each other; the edge itself is dark and wet for a moment
    const e = 1 - (1 - p) ** 1.7, w = Math.ceil(W / 2), h = Math.ceil(H / 2), L = Math.hypot(w, h), t = scratch('ink', w, h), spots = [[0.5, 0.46, 0, 1], [0.24, 0.24, 0.1, 0.62], [0.78, 0.72, 0.14, 0.66], [0.8, 0.2, 0.22, 0.55], [0.2, 0.8, 0.26, 0.58]];
    const blot = (grow: number) => { t.x.beginPath(); spots.forEach(([x, y, late, size], i) => { const k = Math.max(0, (e - late) / (1 - late)); if (k <= 0) return; const R = L * 0.86 * size * k * grow + (grow > 1 ? 3 : 0), n = 150, at = (f: number, q: number) => { const v = q * f, j = Math.floor(v), u = v - j, s = u * u * (3 - 2 * u); return hash(i * 97 + f * 13 + (j % f)) * (1 - s) + hash(i * 97 + f * 13 + ((j + 1) % f)) * s - 0.5; }; for (let a = 0; a <= n; a++) { const q = (a % n) / n, r = R * (1 + 0.3 * at(7, q) + 0.2 * at(19, q) + 0.12 * at(47, q)), X = x * w + Math.cos(q * 6.28318) * r, Y = y * h + Math.sin(q * 6.28318) * r; if (a) t.x.lineTo(X, Y); else t.x.moveTo(X, Y); } t.x.closePath(); }); t.x.fill('nonzero'); };
    ctx.drawImage(A, 0, 0); if (p >= 1) ctx.drawImage(B, 0, 0); else { t.x.filter = `blur(${(W / 540).toFixed(2)}px)`; t.x.fillStyle = tr.color ?? '#0b0d12'; blot(1.05); ctx.globalAlpha = 0.85 * (1 - sm(0.75, 1, p)); ctx.drawImage(t.c, 0, 0, W, H); ctx.globalAlpha = 1; t.x.clearRect(0, 0, w, h); t.x.fillStyle = '#000'; blot(1); t.x.filter = 'none'; const b = scratch('ink-b', W, H); b.x.drawImage(t.c, 0, 0, W, H); b.x.globalCompositeOperation = 'source-in'; b.x.drawImage(B, 0, 0); ctx.drawImage(b.c, 0, 0); const last = sm(0.85, 1, p); if (last > 0) { ctx.globalAlpha = last; ctx.drawImage(B, 0, 0); } }
  } else { ctx.drawImage(B, 0, 0); }
  ctx.restore();
}
