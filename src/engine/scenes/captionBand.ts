/**
 * Keeps what a map shows out of the strip where the captions stand. While a place is spoken about the camera moves a little so
 * that the place stays above the strip; what crosses the strip when the camera leaves fades there and comes back behind it.
 */
import { frameOf, smooth, type Box } from './kit';

/** the strip of the captions in pixels; null without captions. It begins just under the area for content (frameOf). */
export function captionBand(W: number, H: number, captions = true): Box | null {
  if (!captions) return null; const f = frameOf(W, H), y = f.box.y + f.box.h - 14 * f.u; return { x: 0, y, w: W, h: H * (f.tall ? 0.75 : W > H * 1.2 ? 0.93 : 0.9) - y };
}
/** share of a box that lies in the strip, 0 to 1 */
export const inBand = (b: Box, band: Box | null) => (band ? Math.max(0, Math.min(b.y + b.h, band.y + band.h) - Math.max(b.y, band.y)) / Math.max(1e-6, b.h) : 0);
/** how strongly a flag is drawn: fully outside the strip, not at all once a third of it lies in it */
export const bandFade = (b: Box, band: Box | null) => 1 - smooth((inBand(b, band) - 0.03) / 0.3);

export interface Spoken { from: number; to: number; /** height in the picture at this second: top and bottom of the thing and its middle; null = not in the picture */ at: (t: number) => { top: number; bottom: number; mid: number } | null }
/** what is spoken about ends when the next thing is said (several things said together go on together) */
export function spokenUntil(starts: number[], end: number): number[] { return starts.map((s) => Math.min(end, ...starts.filter((x) => x > s + 0.5))); }

/** by how many pixels the picture has to move up at each second: soft, never a jump. `area` = where things may stand (its lower edge is the strip) */
export function bandLift(items: Spoken[], area: Box, H: number, dur: number, o: { /** 0 at the first second, because the camera goes on from the scene before */ start?: boolean; /** 0 at the last second, because another scene goes on from the planned camera */ end?: boolean } = {}): (t: number) => number {
  const STEP = 0.1, n = Math.max(2, Math.ceil(dur / STEP) + 1), raw = new Float64Array(n), low = area.y + area.h - H * 0.012;
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur, i * STEP); let need = 0, room = Infinity;
    for (const x of items) { if (t < x.from - 0.1 || t > x.to) continue; const q = x.at(t); if (!q) continue;
      const fits = q.bottom - q.top <= area.h, foot = fits ? q.bottom : q.mid + H * 0.035, near = 1 - smooth((q.mid / H - 0.86) / 0.2);   // far below the picture: the camera is on its way, nothing to hold
      need = Math.max(need, (foot - low) * near); room = Math.min(room, Math.max(0, (fits ? q.top : q.mid - H * 0.05) - area.y * 0.75)); }
    raw[i] = Math.max(0, Math.min(need, room));
  }
  if (!raw.some((x) => x > 1)) return () => 0;
  const wide = raw.map((_, i) => { let m = 0; for (let k = -4; k <= 4; k++) m = Math.max(m, raw[Math.max(0, Math.min(n - 1, i + k))]); return m; }), soft = wide.map((_, i) => { let s = 0, w = 0; for (let k = -6; k <= 6; k++) { const g = Math.exp(-(k * k) / 14); s += g * wide[Math.max(0, Math.min(n - 1, i + k))]; w += g; } return s / w; });
  return (t) => { const p = Math.max(0, Math.min(n - 1, t / STEP)), i = Math.min(n - 2, Math.floor(p)); return (soft[i] + (soft[i + 1] - soft[i]) * (p - i)) * (o.start ? smooth(t / 0.9) : 1) * (o.end ? smooth((dur - t) / 0.9) : 1); };
}
