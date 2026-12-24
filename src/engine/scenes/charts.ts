/**
 * Ready-made charts that animate on their own. Give labels and numbers; sizes, colours, axis and motion are worked out.
 * One series = one colour (the key item in the accent); several series = fixed, colour-blind-safe order plus direct labels.
 */
import { flagImage } from '../flags';
import { alpha, c01, card, decimalsOf, drawLines, enter, fitText, font, imageOf, cover, inkOn, lerp, mix, niceMax, num, oneLine, outBack, outCubic, rr, smooth, type Box, type Frame, type Look } from './kit';
import { findCountry } from '../geoData';

export interface ChartItem { label: string; value: number; color?: string; /** country for a flag */ flag?: string; image?: string; note?: string }
export interface Series { name: string; values: number[]; color?: string; flag?: string }
interface Base { title?: string; subtitle?: string; source?: string; unit?: string; prefix?: string; decimals?: number; short?: boolean; /** seconds until the numbers start */ t?: number; dur?: number; highlight?: string }
export type ChartSpec =
  | (Base & { scene: 'chart.bars' | 'chart.columns'; items: ChartItem[]; sort?: boolean; max?: number })
  | (Base & { scene: 'chart.line'; labels: string[]; series: Series[]; min?: number; area?: boolean })
  | (Base & { scene: 'chart.race'; /** one entry per moment, in order */ frames: string[]; series: Series[]; top?: number })
  | (Base & { scene: 'chart.donut'; items: ChartItem[]; center?: string })
  | (Base & { scene: 'chart.counter'; value: number; from?: number; label?: string; note?: string; icon?: string; change?: number })
  | (Base & { scene: 'chart.stats'; items: ChartItem[] })
  | (Base & { scene: 'chart.ranking'; items: ChartItem[] })
  | (Base & { scene: 'chart.progress'; items: ChartItem[] })
  | (Base & { scene: 'chart.people'; /** e.g. 7 of 10 */ value: number; of?: number; label?: string });
type Ctx = CanvasRenderingContext2D;
export const flagCode = (name?: string) => (name ? findCountry(name)?.alpha2 : undefined);

/** title (and subtitle) above, source below; returns what is left for the picture */
export function heading(ctx: Ctx, fr: Frame, look: Look, s: { title?: string; subtitle?: string; source?: string }, t: number): Box {
  const b = { ...fr.box }, { u } = fr;
  if (s.source) { ctx.save(); ctx.globalAlpha = 0.9 * smooth((t - 1) / 0.5); ctx.font = font(22 * u, 500, look.body); ctx.fillStyle = look.muted; ctx.fillText(`Source: ${s.source}`, b.x, b.y + b.h - 4 * u); ctx.restore(); b.h -= 44 * u; }
  if (!s.title) return b;
  const f = fitText(ctx, s.title, { w: b.w, h: 170 * u, max: 62 * u, min: 34 * u, family: look.display, maxLines: 2, lh: 1.12 });
  ctx.save(); ctx.fillStyle = look.accent; const bh = f.h - f.size * 0.2; rr(ctx, b.x, b.y + f.size * 0.1, 8 * u, bh * outCubic(t / 0.5), 4 * u); ctx.fill(); ctx.restore();
  drawLines(ctx, { ...f }, b.x + 30 * u, b.y, { color: look.text, family: look.display, reveal: t / 0.55 }); let h = f.h;
  if (s.subtitle) { ctx.save(); ctx.globalAlpha = smooth((t - 0.25) / 0.4); const z = oneLine(ctx, s.subtitle, 30 * u, b.w - 30 * u, 500, look.body); ctx.font = font(z, 500, look.body); ctx.fillStyle = look.muted; ctx.fillText(s.subtitle, b.x + 30 * u, b.y + h + 34 * u); ctx.restore(); h += 50 * u; }
  h += 36 * u; return { x: b.x, y: b.y + h, w: b.w, h: b.h - h };
}
function pic(it: { flag?: string; image?: string }): HTMLImageElement | null { return imageOf(it.image) ?? flagImage(flagCode(it.flag)); }
function badge(ctx: Ctx, im: HTMLImageElement, x: number, y: number, w: number, h: number, look: Look, u: number) { ctx.save(); rr(ctx, x, y, w, h, Math.min(8 * u, h * 0.18)); ctx.clip(); cover(ctx, im, { x, y, w, h }); ctx.restore(); rr(ctx, x, y, w, h, Math.min(8 * u, h * 0.18)); ctx.strokeStyle = look.line; ctx.lineWidth = 1.5 * u; ctx.stroke(); }
function fmtOf(s: Base, vals: number[]) { const short = s.short ?? Math.max(...vals.map(Math.abs)) >= 1e5, d = s.decimals ?? (short ? undefined : decimalsOf(vals)); return (v: number) => num(v, { unit: s.unit, prefix: s.prefix, decimals: d, short }); }

export function drawChart(ctx: Ctx, fr: Frame, look: Look, s: ChartSpec, t: number, dur: number): void {
  const { u } = fr, t0 = s.t ?? 0.45;
  if (s.scene === 'chart.counter') return counter(ctx, fr, look, s, t);
  const box = heading(ctx, fr, look, s, t);
  const main = look.series[0], hiColor = (it: ChartItem, any: boolean) => it.color ?? (any ? (it.label === s.highlight ? look.accent : alpha(mix(main, look.bg, 0.25), 1)) : main);
  if (s.scene === 'chart.bars' || s.scene === 'chart.ranking') {
    const rank = s.scene === 'chart.ranking', items = s.scene === 'chart.bars' && s.sort === false ? s.items : [...s.items].sort((a, b) => b.value - a.value), n = items.length, any = items.some((i) => i.label === s.highlight), vals = items.map((i) => i.value), f = fmtOf(s, vals), max = (s.scene === 'chart.bars' ? s.max : 0) || Math.max(...vals.map(Math.abs), 1e-9);
    const row = Math.min(box.h / n, 150 * u), y0 = box.y + Math.max(0, (box.h - row * n) / 2) * 0.35, lab = Math.min(30 * u, row * 0.27), bh = Math.min(30 * u, row * 0.26), pics = items.some((i) => pic(i)), lx = box.x + (rank ? 76 * u : 0) + (pics ? 78 * u : 0), w = box.x + box.w - lx;
    items.forEach((it, i) => {
      // a ranking counts down from the last place to the first
      const p = c01((t - t0 - (rank ? (n - 1 - i) * 0.32 : i * 0.13)) / (s.dur ?? 1)), e = outCubic(p), y = y0 + i * row, c = hiColor(it, any || (rank && !it.color && i === 0));
      enter(ctx, smooth(p * 3), -40 * u, 0, () => {
        if (rank) { ctx.beginPath(); ctx.arc(box.x + 28 * u, y + row * 0.45, 27 * u, 0, 7); ctx.fillStyle = i === 0 ? look.accent : look.card; ctx.fill(); ctx.font = font(30 * u, 800, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = i === 0 ? inkOn(look.accent) : look.text; ctx.fillText(String(i + 1), box.x + 28 * u, y + row * 0.46); ctx.textBaseline = 'alphabetic'; }
        const im = pic(it); if (im) badge(ctx, im, lx - 78 * u, y + row * 0.45 - 22 * u, 60 * u, 44 * u, look, u);
        const vt = f(it.value * e); ctx.font = font(lab * 1.12, 800, look.display); const vw = ctx.measureText(f(it.value)).width; ctx.textAlign = 'right'; ctx.fillStyle = look.text; ctx.fillText(vt, lx + w, y + row * 0.36);
        const z = oneLine(ctx, it.label, lab, w - vw - 24 * u, 700, look.body); ctx.font = font(z, 700, look.body); ctx.textAlign = 'left'; ctx.fillText(it.label, lx, y + row * 0.36);
        const by = y + row * 0.48; rr(ctx, lx, by, w, bh, [0, 6 * u, 6 * u, 0]); ctx.fillStyle = look.card; ctx.fill(); rr(ctx, lx, by, Math.max(4 * u, w * (Math.abs(it.value) / max) * e), bh, [0, 6 * u, 6 * u, 0]); ctx.fillStyle = c; ctx.fill();
        if (it.note) { ctx.font = font(lab * 0.74, 500, look.body); ctx.fillStyle = look.muted; ctx.fillText(it.note, lx, by + bh + lab * 0.95); }
      });
    });
  } else if (s.scene === 'chart.columns') {
    const n = s.items.length, any = s.items.some((i) => i.label === s.highlight), vals = s.items.map((i) => i.value), f = fmtOf(s, vals), max = s.max ?? Math.max(...vals, 1e-9), pics = s.items.some((i) => pic(i)), foot = (pics ? 128 : 76) * u, base = box.y + box.h - foot, h = box.h - foot - 60 * u, cw = box.w / n, bw = Math.min(cw * 0.62, 130 * u);
    ctx.strokeStyle = look.line; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.moveTo(box.x, base); ctx.lineTo(box.x + box.w, base); ctx.stroke();
    const ls = Math.min(...s.items.map((i) => oneLine(ctx, i.label, 28 * u, cw - 10 * u, 700, look.body))), vs = Math.min(...vals.map((v) => oneLine(ctx, f(v), 36 * u, cw - 8 * u, 800, look.display)));
    s.items.forEach((it, i) => { const p = c01((t - t0 - i * 0.12) / (s.dur ?? 0.9)), e = outCubic(p), x = box.x + cw * i + cw / 2, bh = (Math.max(0, it.value) / max) * h * outBack(p, 0.7); if (p <= 0) return;
      rr(ctx, x - bw / 2, base - bh, bw, bh, [8 * u, 8 * u, 0, 0]); ctx.fillStyle = hiColor(it, any); ctx.fill(); ctx.textAlign = 'center'; ctx.font = font(vs, 800, look.display); ctx.fillStyle = look.text; ctx.fillText(f(it.value * e), x, base - bh - 16 * u);
      ctx.save(); ctx.globalAlpha *= smooth(p * 2); const im = pic(it); if (im) badge(ctx, im, x - 32 * u, base + 16 * u, 64 * u, 46 * u, look, u); ctx.font = font(ls, 700, look.body); ctx.fillStyle = look.muted; ctx.fillText(it.label, x, base + (pics ? 100 : 44) * u); ctx.restore(); });
  } else if (s.scene === 'chart.line') {
    const all = s.series.flatMap((x) => x.values), f = fmtOf(s, all), lo = s.min ?? (Math.min(...all) > 0.55 * Math.max(...all) ? Math.min(...all) - (Math.max(...all) - Math.min(...all)) * 0.25 : Math.min(0, ...all)), hi = lo + niceMax(Math.max(...all) - lo), n = s.labels.length, many = s.series.length > 1;
    ctx.font = font(24 * u, 600, look.body); const ax = Math.max(...[0, 1, 2, 3, 4].map((i) => ctx.measureText(f(lerp(lo, hi, i / 4))).width)) + 18 * u, legend = many ? 56 * u : 0, x0 = box.x + ax, y1 = box.y + box.h - 52 * u, ends = many ? 0 : 30 * u, w = box.x + box.w - ends - x0, y0 = box.y + legend + 46 * u, h = y1 - y0;
    const X = (i: number) => x0 + (w * i) / Math.max(1, n - 1), Y = (v: number) => y1 - ((v - lo) / (hi - lo)) * h, a = smooth(t / 0.5);
    ctx.save(); ctx.globalAlpha *= a; ctx.textAlign = 'right'; ctx.fillStyle = look.muted; ctx.strokeStyle = look.line; ctx.lineWidth = 1.5 * u; for (let i = 0; i <= 4; i++) { const v = lerp(lo, hi, i / 4), y = Y(v); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + w, y); ctx.stroke(); ctx.fillText(num(v, { unit: s.unit, prefix: s.prefix, short: s.short ?? Math.max(...all) >= 1e5, decimals: s.decimals ?? decimalsOf([lo, (hi - lo) / 4]) }), x0 - 14 * u, y + 8 * u); }
    const wl = Math.max(...s.labels.map((l) => ctx.measureText(l).width)) + 26 * u, step = Math.max(1, Math.ceil(wl / (w / Math.max(1, n - 1)))); ctx.textAlign = 'center'; for (let i = 0; i < n; i += 1) if ((n - 1 - i) % step === 0) ctx.fillText(s.labels[i], X(i), y1 + 38 * u); ctx.restore();
    let lxp = box.x; const p = smooth((t - t0) / (s.dur ?? Math.min(3.2, Math.max(1.6, dur * 0.5)))), q = p * (n - 1);
    const tips: { x: number; y: number; txt: string; c: string }[] = [];
    s.series.forEach((se, k) => { const c = se.color ?? (many ? look.series[k % look.series.length] : look.accent);
      if (many) { ctx.save(); ctx.globalAlpha *= a; ctx.font = font(28 * u, 700, look.body); rr(ctx, lxp, box.y + 10 * u, 26 * u, 26 * u, 6 * u); ctx.fillStyle = c; ctx.fill(); ctx.textAlign = 'left'; ctx.fillStyle = look.text; ctx.fillText(se.name, lxp + 38 * u, box.y + 33 * u); lxp += ctx.measureText(se.name).width + 74 * u; ctx.restore(); }
      if (p <= 0) return; const i0 = Math.floor(q), pts: [number, number][] = se.values.slice(0, i0 + 1).map((v, i) => [X(i), Y(v)]); let v = se.values[Math.min(n - 1, i0)]; if (i0 < n - 1) { v = lerp(se.values[i0], se.values[i0 + 1], q - i0); pts.push([X(q), Y(v)]); }
      const line = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); }, e = pts[pts.length - 1];
      if (!many && s.area !== false) { line(); ctx.lineTo(e[0], y1); ctx.lineTo(X(0), y1); ctx.closePath(); const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, alpha(c, 0.38)); g.addColorStop(1, alpha(c, 0.02)); ctx.fillStyle = g; ctx.fill(); }
      line(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.lineWidth = 7 * u; ctx.strokeStyle = c; ctx.stroke(); ctx.beginPath(); ctx.arc(e[0], e[1], 12 * u, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 4 * u; ctx.strokeStyle = look.bg; ctx.stroke(); tips.push({ x: e[0], y: e[1], txt: f(v), c }); });
    tips.sort((m, o) => m.y - o.y); let last = -1e9; tips.forEach((tp) => { ctx.font = font((many ? 30 : 40) * u, 800, look.display); const tw = ctx.measureText(tp.txt).width, y = Math.max(last + 46 * u, tp.y - 26 * u); last = y; const x = Math.max(x0 + tw / 2, Math.min(box.x + box.w - tw / 2 - 12 * u, tp.x - (many ? tw / 2 + 24 * u : 0))); rr(ctx, x - tw / 2 - 12 * u, y - 36 * u, tw + 24 * u, 48 * u, 10 * u); ctx.fillStyle = alpha(look.bg, 0.82); ctx.fill(); ctx.textAlign = 'center'; ctx.fillStyle = look.text; ctx.fillText(tp.txt, x, y); });
  } else if (s.scene === 'chart.race') race(ctx, fr, look, s, t, dur, box);
  else if (s.scene === 'chart.donut') {
    const tot = s.items.reduce((a, b) => a + b.value, 0) || 1, n = s.items.length, rows = n * 62 * u, side = !fr.tall, R = Math.min(side ? box.w * 0.24 : box.w * 0.4, (side ? box.h : box.h - rows - 30 * u) / 2), cx = side ? box.x + R + 20 * u : box.x + box.w / 2, cy = box.y + (side ? box.h / 2 : R), p = smooth((t - t0) / (s.dur ?? 1.5)), f = fmtOf(s, s.items.map((i) => i.value)); let a = -Math.PI / 2;
    s.items.forEach((it, i) => { const c = it.color ?? look.series[i % look.series.length], w = (it.value / tot) * Math.PI * 2 * p, big = it.label === s.highlight ? 10 * u * smooth((t - t0 - 1.4) / 0.4) : 0; ctx.beginPath(); ctx.arc(cx, cy, R * 0.8 + big, a, Math.max(a, a + w - 0.02)); ctx.lineWidth = R * 0.38 + big; ctx.lineCap = 'butt'; ctx.strokeStyle = c; ctx.stroke(); a += w;
      const ry = side ? cy - rows / 2 + i * 62 * u + 40 * u : box.y + 2 * R + 40 * u + i * 62 * u + 34 * u, rx = side ? cx + R + 70 * u : box.x + 10 * u, rw = side ? box.x + box.w - rx : box.w - 20 * u; enter(ctx, smooth((t - t0 - i * 0.15) / 0.4), 30 * u, 0, () => { rr(ctx, rx, ry - 26 * u, 30 * u, 30 * u, 7 * u); ctx.fillStyle = c; ctx.fill(); ctx.textAlign = 'left'; ctx.font = font(33 * u, 700, look.body); ctx.fillStyle = look.text; ctx.fillText(it.label, rx + 50 * u, ry); ctx.textAlign = 'right'; ctx.font = font(35 * u, 800, look.display); ctx.fillText(f(it.value * p), rx + rw, ry); }); });
    if (s.center) { const fi = fitText(ctx, s.center, { w: R * 1.05, h: R * 0.8, max: 64 * u, family: look.display }); drawLines(ctx, fi, cx, cy - fi.h / 2, { align: 'center', color: look.text, family: look.display, reveal: (t - 0.5) / 0.6 }); }
  } else if (s.scene === 'chart.stats') {
    const n = s.items.length, cols = fr.tall ? (n <= 3 ? 1 : 2) : Math.min(n, n === 4 ? 2 : 3), rows = Math.ceil(n / cols), g = 26 * u, w = (box.w - g * (cols - 1)) / cols, h = Math.min((box.h - g * (rows - 1)) / rows, 300 * u);
    s.items.forEach((it, i) => { const p = c01((t - t0 - i * 0.22) / 0.55), b = { x: box.x + (i % cols) * (w + g), y: box.y + Math.floor(i / cols) * (h + g), w, h }; enter(ctx, p, 0, 50 * u * (1 - outBack(p)), () => { card(ctx, look, b, 26 * u, u); rr(ctx, b.x + 26 * u, b.y + 26 * u, 64 * u * outCubic(p), 7 * u, 4 * u); ctx.fillStyle = it.color ?? look.accent; ctx.fill(); const im = pic(it); if (im) badge(ctx, im, b.x + b.w - 100 * u, b.y + 24 * u, 72 * u, 52 * u, look, u); const f = fmtOf(s, [it.value]), z = oneLine(ctx, f(it.value), Math.min(92 * u, h * 0.4), w - 52 * u, 800, look.display); ctx.font = font(z, 800, look.display); ctx.fillStyle = look.text; ctx.textAlign = 'left'; ctx.fillText(f(it.value * smooth((t - t0 - i * 0.22) / 1.3)), b.x + 26 * u, b.y + h * 0.62); const lf = fitText(ctx, it.label, { w: w - 52 * u, h: h * 0.3, max: 31 * u, weight: 600, family: look.body, maxLines: 2 }); drawLines(ctx, lf, b.x + 26 * u, b.y + h * 0.68, { color: look.muted, weight: 600, family: look.body }); }); });
  } else if (s.scene === 'chart.progress') {
    const n = s.items.length, cols = n === 1 ? 1 : fr.tall ? 2 : Math.min(n, 4), rows = Math.ceil(n / cols), w = box.w / cols, h = box.h / rows, R = Math.min(w * 0.36, (h - 80 * u) / 2);
    s.items.forEach((it, i) => { const p = c01((t - t0 - i * 0.2) / (s.dur ?? 1.4)), v = it.value * smooth(p), cx = box.x + w * (i % cols) + w / 2, cy = box.y + h * Math.floor(i / cols) + R + 10 * u; if (p <= 0) return; ctx.lineCap = 'round'; ctx.lineWidth = R * 0.2; ctx.beginPath(); ctx.arc(cx, cy, R * 0.88, 0, 7); ctx.strokeStyle = look.dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'; ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, R * 0.88, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c01(v / 100)); ctx.strokeStyle = it.color ?? look.accent; ctx.stroke(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const txt = num(v, { unit: '%', decimals: decimalsOf([it.value]) }), z = oneLine(ctx, txt, R * 0.5, R * 1.35, 800, look.display); ctx.font = font(z, 800, look.display); ctx.fillStyle = look.text; ctx.fillText(txt, cx, cy + z * 0.04); ctx.textBaseline = 'alphabetic'; const lf = fitText(ctx, it.label, { w: w * 0.9, h: 76 * u, max: 32 * u, weight: 700, family: look.body, maxLines: 2 }); drawLines(ctx, lf, cx, cy + R + 14 * u, { align: 'center', color: look.text, weight: 700, family: look.body }); });
  } else if (s.scene === 'chart.people') {
    const of = Math.min(100, s.of ?? 10), cols = of <= 10 ? (fr.tall ? 5 : of) : of <= 50 ? 10 : 20, rows = Math.ceil(of / cols), lh = 150 * u, w = box.w / cols, h = Math.min((box.h - lh) / rows, w * 2.1), sz = Math.min(w * 0.8, h * 0.42);
    for (let i = 0; i < of; i++) { const on = i < s.value, p = outBack((t - t0 - i * (1.4 / of)) / 0.4), c = on ? look.accent : mix(look.bg2, look.text, 0.2), x = box.x + w * (i % cols) + w / 2, y = box.y + h * Math.floor(i / cols) + h / 2; if (p <= 0) continue; ctx.save(); ctx.translate(x, y); ctx.scale((p * sz) / 100, (p * sz) / 100); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, -78, 26, 0, 7); ctx.fill(); ctx.beginPath(); ctx.roundRect(-38, -46, 76, 92, [34, 34, 12, 12]); ctx.fill(); ctx.beginPath(); ctx.roundRect(-26, 40, 23, 62, 10); ctx.roundRect(3, 40, 23, 62, 10); ctx.fill(); ctx.restore(); }
    const f = fitText(ctx, s.label ?? `${s.value} out of ${of}`, { w: box.w, h: lh - 20 * u, max: 54 * u, family: look.display }); drawLines(ctx, f, box.x + box.w / 2, box.y + rows * h + 20 * u, { align: 'center', color: look.text, family: look.display, reveal: (t - t0 - 0.9) / 0.6 });
  }
}

function counter(ctx: Ctx, fr: Frame, look: Look, s: Extract<ChartSpec, { scene: 'chart.counter' }>, t: number) {
  const { u, box } = fr, t0 = s.t ?? 0.3, d = s.dur ?? 2, e = 1 - (1 - c01((t - t0) / d)) ** 4, f = fmtOf({ ...s, short: s.short ?? s.value >= 1e10 }, [s.value, s.from ?? 0]), cx = box.x + box.w / 2, cy = box.y + box.h * 0.46, z = oneLine(ctx, f(s.value), 230 * u, box.w, 900, look.display);
  if (s.title) { const tf = fitText(ctx, s.title, { w: box.w, h: 150 * u, max: 50 * u, weight: 700, family: look.body, maxLines: 2 }); drawLines(ctx, tf, cx, cy - z * 0.62 - tf.h - 20 * u, { align: 'center', color: look.muted, weight: 700, family: look.body, reveal: t / 0.5 }); }
  const pop = 1 + 0.06 * Math.exp(-Math.max(0, t - t0 - d * 0.8) * 7) * (t > t0 + d * 0.8 ? 1 : 0);
  ctx.save(); ctx.globalAlpha *= smooth(t / 0.3); ctx.translate(cx, cy); ctx.scale(pop, pop); ctx.font = font(z, 900, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; if (look.dark) { ctx.shadowColor = alpha(look.accent, 0.5); ctx.shadowBlur = 50 * u; } ctx.fillStyle = look.accent; ctx.fillText(f(lerp(s.from ?? 0, s.value, e)), 0, 0); ctx.restore();
  let y = cy + z * 0.6; if (s.label) { const lf = fitText(ctx, s.label, { w: box.w * 0.94, h: 170 * u, max: 58 * u, family: look.display, maxLines: 3 }); drawLines(ctx, lf, cx, y, { align: 'center', color: look.text, family: look.display, reveal: (t - 0.4) / 0.6 }); y += lf.h + 18 * u; }
  if (s.change !== undefined) { const up = s.change >= 0, txt = `${up ? '▲' : '▼'} ${num(Math.abs(s.change), { unit: '%', decimals: decimalsOf([s.change]) })}`; ctx.save(); ctx.globalAlpha *= smooth((t - t0 - d) / 0.4); ctx.font = font(40 * u, 800, look.display); const w = ctx.measureText(txt).width + 56 * u; rr(ctx, cx - w / 2, y, w, 70 * u, 35 * u); const c = up ? look.good : look.bad; ctx.fillStyle = c; ctx.fill(); ctx.fillStyle = inkOn(c); ctx.textAlign = 'center'; ctx.fillText(txt, cx, y + 49 * u); ctx.restore(); y += 90 * u; }
  if (s.note) { ctx.save(); ctx.globalAlpha *= smooth((t - 1.2) / 0.5); ctx.font = font(oneLine(ctx, s.note, 30 * u, box.w, 500, look.body), 500, look.body); ctx.textAlign = 'center'; ctx.fillStyle = look.muted; ctx.fillText(s.note, cx, y + 34 * u); ctx.restore(); }
}

/** ranks at a moment, softened over neighbouring moments so bars glide past each other */
export function raceState(s: { series: Series[]; frames: string[] }, q: number): { v: number[]; rank: number[] } {
  const n = s.frames.length, at = (x: number) => { x = Math.max(0, Math.min(n - 1, x)); const i = Math.min(n - 2, Math.floor(x)); return s.series.map((k) => (n < 2 ? k.values[0] : lerp(k.values[i], k.values[i + 1], x - i))); };
  const ranks = (v: number[]) => { const o = v.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]), r: number[] = []; o.forEach(([, i], k) => (r[i] = k)); return r; }, rank = s.series.map(() => 0), S = 9, W = 0.42;
  for (let i = 0; i < S; i++) ranks(at(q + (i / (S - 1) - 0.5) * W)).forEach((r, k) => (rank[k] += r / S)); return { v: at(q), rank };
}
function race(ctx: Ctx, fr: Frame, look: Look, s: Extract<ChartSpec, { scene: 'chart.race' }>, t: number, dur: number, box: Box) {
  const { u } = fr, t0 = s.t ?? 0.6, hold = 1, d = s.dur ?? Math.max(2, dur - t0 - hold), q = c01((t - t0) / d) * (s.frames.length - 1), { v, rank } = raceState(s, q), top = Math.min(s.top ?? (fr.tall ? 8 : 7), s.series.length), row = Math.min(box.h / top, (top <= 4 ? 185 : 120) * u), max = Math.max(...v, 1e-9), pics = s.series.some((x) => x.flag), f = fmtOf(s, s.series.flatMap((x) => x.values)), a = smooth(t / 0.5);
  ctx.save(); ctx.beginPath(); ctx.rect(0, box.y - 10 * u, fr.W, row * top + 14 * u); ctx.clip(); ctx.globalAlpha *= a; ctx.font = font(row * 0.3, 800, look.display); const vw = Math.max(...s.series.map((x) => ctx.measureText(f(Math.max(...x.values))).width)) + 24 * u, w = box.w - vw;
  s.series.forEach((x, i) => { if (rank[i] > top + 0.2) return; const y = box.y + rank[i] * row, bh = row * 0.76, c = x.color ?? (s.highlight === x.name ? look.accent : look.series[i % look.series.length]), bw = Math.max(8 * u, (v[i] / max) * w); ctx.save(); ctx.globalAlpha *= c01(top + 0.2 - rank[i]); rr(ctx, box.x, y, bw, bh, [0, 8 * u, 8 * u, 0]); ctx.fillStyle = c; ctx.fill();
    const im = pic(x), iw = im ? bh * 0.86 : 0, z = Math.min(34 * u, bh * 0.44); ctx.font = font(z, 700, look.body); const nw = ctx.measureText(x.name).width, inside = bw > nw + iw + 50 * u; ctx.textBaseline = 'middle'; let tx = box.x + bw + 16 * u;
    if (inside) { ctx.textAlign = 'right'; ctx.fillStyle = inkOn(c); ctx.fillText(x.name, box.x + bw - iw - (im ? 30 : 16) * u, y + bh / 2); } if (im && bw > iw + 26 * u) badge(ctx, im, box.x + bw - iw - 14 * u, y + bh / 2 - iw * 0.36, iw, iw * 0.72, look, u);
    ctx.textAlign = 'left'; ctx.fillStyle = look.text; if (!inside) { ctx.fillText(x.name, tx, y + bh / 2); tx += nw + 14 * u; } ctx.font = font(z, 800, look.display); ctx.fillText(f(v[i]), tx, y + bh / 2); ctx.restore(); }); ctx.restore();
  // the moment, big, in the free corner at the bottom right
  const lab = s.frames[Math.min(s.frames.length - 1, Math.round(q))]; ctx.save(); ctx.globalAlpha *= a * 0.9; ctx.textAlign = 'right'; ctx.font = font(oneLine(ctx, lab, 120 * u, box.w * 0.5, 900, look.display), 900, look.display); ctx.fillStyle = alpha(look.text, 0.32); ctx.fillText(lab, box.x + box.w, box.y + Math.max(row * top, box.h) - 8 * u); ctx.restore(); void pics;
}
