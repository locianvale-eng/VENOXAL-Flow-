// Source-time maps for imported clips: speed ramp, freeze frame, reverse  ->  [{t, src}] (piecewise linear, clip-relative seconds)
// Reverse starts one frame before the end: the moment `dur` itself is already behind the last frame.
export function buildRemap({ dur, offset = 0, speedRamp, freeze, reverse, hold = 0, step = 1 / 30 }) {
  const ks = speedRamp?.length ? [...speedRamp].sort((a, b) => a.t - b.t) : null;
  const speedAt = (t) => { if (!ks) return 1; if (t <= ks[0].t) return ks[0].speed; if (t >= ks.at(-1).t) return ks.at(-1).speed; for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) { const a = ks[i - 1], b = ks[i]; return a.speed + (b.speed - a.speed) * ((t - a.t) / (b.t - a.t)); } return 1; };
  const total = dur + hold, base = [];   // unfrozen source position as a function of time
  let src = 0; for (let t = 0; t <= total + 1e-9; t += step) { base.push(src); src += speedAt(t + step / 2) * step; }
  const baseAt = (t) => { const f = t / step, i = Math.min(base.length - 2, Math.max(0, Math.floor(f))); return base[i] + (base[i + 1] - base[i]) * (f - i); };
  const fz = freeze && { at: freeze.at, dur: freeze.dur ?? 1 };
  const pos = (t) => { let tt = t; if (fz) { if (t >= fz.at + fz.dur) tt = t - fz.dur; else if (t > fz.at) tt = fz.at; } return baseAt(Math.max(0, tt)); };
  const maxSrc = pos(dur), pts = [];
  for (let t = 0; t <= total + 1e-9; t += step) { const p = pos(Math.min(t, dur)); pts.push({ t: +t.toFixed(6), src: +(offset + (reverse ? Math.max(0, maxSrc - step - p) : p)).toFixed(6) }); }
  return pts;
}
