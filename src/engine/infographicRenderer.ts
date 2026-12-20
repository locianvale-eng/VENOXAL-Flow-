/**
 * Infographic scenes: title cards, counters, animated bar charts, timelines, comparisons, bullet lists.
 * Items are positioned with `rect: [x, y, w, h]` in 0..1 of the frame. All times are seconds from clip start.
 */
export interface InfoTheme { bg: string; bg2?: string; text: string; muted: string; accent: string; accent2: string; card: string }
export const INFO_THEMES: Record<string, InfoTheme> = {
  dark: { bg: '#0d1b2a', bg2: '#1b263b', text: '#f1f5f9', muted: '#8da2b8', accent: '#ffb300', accent2: '#4cc9f0', card: 'rgba(255,255,255,0.07)' },
  paper: { bg: '#f6efe0', bg2: '#efe5cd', text: '#23262b', muted: '#7b7466', accent: '#e8554e', accent2: '#2a6fdb', card: 'rgba(0,0,0,0.05)' },
  clean: { bg: '#ffffff', bg2: '#eef3f9', text: '#14202b', muted: '#6a7a8a', accent: '#1d6ef2', accent2: '#10b981', card: 'rgba(20,32,43,0.05)' },
};
type Rect = [number, number, number, number];
export type InfoItem =
  | { kind: 'title'; text: string; sub?: string; rect?: Rect; t?: number; size?: number; align?: 'left' | 'center' }
  | { kind: 'counter'; from?: number; to: number; label?: string; prefix?: string; suffix?: string; decimals?: number; t?: number; dur?: number; rect?: Rect; color?: string }
  | { kind: 'bars'; bars: { label: string; value: number; color?: string }[]; title?: string; unit?: string; t?: number; dur?: number; rect?: Rect; max?: number }
  | { kind: 'timeline'; events: { at: string; text: string }[]; t?: number; dur?: number; rect?: Rect }
  | { kind: 'compare'; left: { title: string; points: string[]; color?: string }; right: { title: string; points: string[]; color?: string }; t?: number; rect?: Rect }
  | { kind: 'bullets'; items: string[]; title?: string; t?: number; step?: number; rect?: Rect };
export interface InfoSpec { theme?: keyof typeof INFO_THEMES | InfoTheme; items: InfoItem[] }

const FONT = "'Noto Sans','Noto Sans Devanagari','Segoe UI',Arial,sans-serif";
const c01 = (x: number) => Math.max(0, Math.min(1, x));
const eo = (x: number) => 1 - (1 - c01(x)) ** 3;
const eio = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); };
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

function fitText(ctx: CanvasRenderingContext2D, text: string, size: number, maxW: number, weight = 700): number {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(text).width;
  return w > maxW ? size * (maxW / w) : size;
}
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []; let cur = '';
  for (const word of text.split(/\s+/)) { const next = cur ? `${cur} ${word}` : word; if (ctx.measureText(next).width > maxW && cur) { out.push(cur); cur = word; } else cur = next; }
  if (cur) out.push(cur); return out;
}

export function renderInfographic(ctx: CanvasRenderingContext2D, W: number, H: number, spec: InfoSpec, t: number): void {
  const th = typeof spec.theme === 'object' ? spec.theme : INFO_THEMES[spec.theme ?? 'dark'];
  const px = W / 1920;
  const g = ctx.createLinearGradient(0, 0, W * 0.3, H); g.addColorStop(0, th.bg); g.addColorStop(1, th.bg2 ?? th.bg);
  ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (const it of spec.items) {
    const t0 = it.t ?? 0, a = eo((t - t0) / 0.5); if (a <= 0) continue;
    const [rx, ry, rw, rh] = it.rect ?? [0.08, 0.1, 0.84, 0.8];
    const x = rx * W, y = ry * H, w = rw * W, h = rh * H;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 24 * px);
    ctx.textBaseline = 'alphabetic';
    if (it.kind === 'title') {
      const center = (it.align ?? 'center') === 'center'; ctx.textAlign = center ? 'center' : 'left';
      const size = fitText(ctx, it.text, (it.size ?? 96) * px, w, 800);
      ctx.font = `800 ${size}px ${FONT}`; ctx.fillStyle = th.text;
      const tx = center ? x + w / 2 : x, ty = y + h / 2 - (it.sub ? size * 0.1 : -size * 0.3);
      ctx.fillText(it.text, tx, ty);
      ctx.fillStyle = th.accent; ctx.fillRect(center ? tx - size * 0.6 : tx, ty + size * 0.25, size * 1.2, 6 * px);
      if (it.sub) { ctx.font = `500 ${size * 0.4}px ${FONT}`; ctx.fillStyle = th.muted; ctx.fillText(it.sub, tx, ty + size * 0.9); }
    } else if (it.kind === 'counter') {
      const p = eio((t - t0) / (it.dur ?? 2)), v = (it.from ?? 0) + (it.to - (it.from ?? 0)) * p;
      ctx.textAlign = 'center';
      const txt = `${it.prefix ?? ''}${fmt(v, it.decimals ?? 0)}${it.suffix ?? ''}`;
      const size = fitText(ctx, `${it.prefix ?? ''}${fmt(it.to, it.decimals ?? 0)}${it.suffix ?? ''}`, Math.min(h * 0.55, 220 * px), w, 800);
      ctx.font = `800 ${size}px ${FONT}`; ctx.fillStyle = it.color ?? th.accent; ctx.fillText(txt, x + w / 2, y + h * 0.58);
      if (it.label) { ctx.font = `600 ${size * 0.26}px ${FONT}`; ctx.fillStyle = th.muted; ctx.fillText(it.label, x + w / 2, y + h * 0.58 + size * 0.38); }
    } else if (it.kind === 'bars') {
      const max = it.max ?? Math.max(...it.bars.map((b) => b.value));
      let top = y;
      if (it.title) { ctx.textAlign = 'left'; ctx.font = `800 ${44 * px}px ${FONT}`; ctx.fillStyle = th.text; ctx.fillText(it.title, x, y + 40 * px); top += 70 * px; }
      const n = it.bars.length, rowH = (h - (top - y)) / n, bh = Math.min(rowH * 0.62, 70 * px), labW = w * 0.24;
      it.bars.forEach((b, i) => {
        const p = eo((t - t0 - i * 0.15) / (it.dur ?? 1.2)), cy = top + rowH * i + rowH / 2;
        ctx.textAlign = 'right'; ctx.font = `600 ${Math.min(34 * px, bh * 0.6)}px ${FONT}`; ctx.fillStyle = th.text; ctx.fillText(b.label, x + labW - 16 * px, cy + bh * 0.2);
        const bw = (w - labW - 160 * px) * (b.value / max) * p;
        ctx.fillStyle = th.card; ctx.beginPath(); ctx.roundRect(x + labW, cy - bh / 2, w - labW - 160 * px, bh, bh / 2); ctx.fill();
        ctx.fillStyle = b.color ?? (i % 2 ? th.accent2 : th.accent); ctx.beginPath(); ctx.roundRect(x + labW, cy - bh / 2, Math.max(bh, bw), bh, bh / 2); ctx.fill();
        ctx.textAlign = 'left'; ctx.fillStyle = th.text; ctx.font = `800 ${Math.min(34 * px, bh * 0.6)}px ${FONT}`; ctx.fillText(`${fmt(b.value * p, b.value % 1 ? 1 : 0)}${it.unit ?? ''}`, x + labW + Math.max(bh, bw) + 14 * px, cy + bh * 0.2);
      });
    } else if (it.kind === 'timeline') {
      const n = it.events.length, ly = y + h / 2, prog = eio((t - t0) / (it.dur ?? 2.5));
      ctx.strokeStyle = th.muted; ctx.lineWidth = 6 * px; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, ly); ctx.lineTo(x + w * prog, ly); ctx.stroke();
      it.events.forEach((e, i) => {
        const ex = x + (n === 1 ? w / 2 : (w * i) / (n - 1)), ea = c01((prog * (n - 1) - (i - 0.2)) * 2); if (ea <= 0) return;
        ctx.globalAlpha = a * ea; ctx.fillStyle = th.accent; ctx.beginPath(); ctx.arc(ex, ly, 16 * px, 0, 7); ctx.fill();
        ctx.textAlign = 'center'; const up = i % 2 === 0;
        ctx.font = `800 ${46 * px}px ${FONT}`; ctx.fillStyle = th.accent; ctx.fillText(e.at, ex, ly + (up ? -50 * px : 80 * px));
        ctx.font = `600 ${30 * px}px ${FONT}`; ctx.fillStyle = th.text;
        wrap(ctx, e.text, (w / n) * 1.5).forEach((ln, k) => ctx.fillText(ln, ex, ly + (up ? -100 * px - (wrap(ctx, e.text, (w / n) * 1.5).length - 1 - k) * 38 * px : 125 * px + k * 38 * px)));
      });
    } else if (it.kind === 'compare') {
      [it.left, it.right].forEach((side, i) => {
        const cx = x + (w / 2) * i + 16 * px, cw = w / 2 - 32 * px, ea = eo((t - t0 - i * 0.3) / 0.5);
        ctx.globalAlpha = a * ea; ctx.fillStyle = th.card; ctx.beginPath(); ctx.roundRect(cx, y, cw, h, 28 * px); ctx.fill();
        ctx.fillStyle = side.color ?? (i ? th.accent2 : th.accent); ctx.beginPath(); ctx.roundRect(cx, y, cw, 14 * px, 7 * px); ctx.fill();
        ctx.textAlign = 'left'; ctx.font = `800 ${56 * px}px ${FONT}`; ctx.fillStyle = th.text; ctx.fillText(side.title, cx + 36 * px, y + 100 * px);
        ctx.font = `500 ${36 * px}px ${FONT}`;
        side.points.forEach((p, k) => { ctx.fillStyle = side.color ?? (i ? th.accent2 : th.accent); ctx.fillText('●', cx + 36 * px, y + 190 * px + k * 80 * px); ctx.fillStyle = th.text; ctx.fillText(p, cx + 90 * px, y + 190 * px + k * 80 * px); });
      });
    } else if (it.kind === 'bullets') {
      let ty = y + 10 * px; ctx.textAlign = 'left';
      if (it.title) { ctx.font = `800 ${58 * px}px ${FONT}`; ctx.fillStyle = th.text; ctx.fillText(it.title, x, ty + 50 * px); ty += 110 * px; }
      it.items.forEach((s, i) => {
        const ea = eo((t - t0 - i * (it.step ?? 0.6)) / 0.45); ctx.globalAlpha = a * ea;
        ctx.fillStyle = th.accent; ctx.beginPath(); ctx.arc(x + 14 * px, ty + i * 90 * px - 12 * px, 11 * px, 0, 7); ctx.fill();
        ctx.font = `600 ${44 * px}px ${FONT}`; ctx.fillStyle = th.text; ctx.fillText(s, x + 48 * px + (1 - ea) * 30 * px, ty + i * 90 * px);
      });
    }
    ctx.restore();
  }
  ctx.restore();
}
