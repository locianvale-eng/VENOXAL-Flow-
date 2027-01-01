// Free models are mostly one single piece. Here rotors, propellers and wheels are cut out of it and get a clip of their own, so that they turn in every shot and on maps.
// A part is only cut when it clearly is one: blades that are equally long and stand evenly around one middle, wheels that are round and stand on the ground. Else the model stays whole.
import { meshes, slice, turnParts } from './glb.mjs';

const TAU = Math.PI * 2, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), median = (l) => { const o = [...l].sort((a, b) => a - b); return (o[l.length >> 1] + o[(l.length - 1) >> 1]) / 2; };
/** all triangles in metres, and which corner belongs to which point of space (seams of the picture do not count as gaps) */
export function shapeOf(glb) {
  const P = [], T = [], from = []; for (const [n, m] of meshes(glb).entries()) { const at0 = P.length; for (let i = 0; i < m.points.length; i++) P.push(m.points[i]); for (let i = 0; i < m.index.length; i += 3) { T.push([at0 + m.index[i], at0 + m.index[i + 1], at0 + m.index[i + 2]]); from.push([n, i / 3]); } }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of P) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } const size = sub(hi, lo), L = Math.max(...size), key = new Map(), weld = new Int32Array(P.length);
  P.forEach((p, i) => { const k = p.map((v) => Math.round((v / L) * 20000)).join(); if (!key.has(k)) key.set(k, key.size); weld[i] = key.get(k); });
  return { P, T, from, lo, hi, size, L, weld, n: key.size, mid: T.map((t) => [0, 1, 2].map((k) => (P[t[0]][k] + P[t[1]][k] + P[t[2]][k]) / 3)) };
}
/** groups of triangles that hang together, of those in `some`; largest first */
function islands(s, some) {
  const up = new Int32Array(s.n).map((_, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }; for (const t of some) { const [a, b, c] = s.T[t].map((i) => root(s.weld[i])); up[b] = a; up[root(c)] = root(a); }
  const out = new Map(); for (const t of some) { const r = root(s.weld[s.T[t][0]]); if (!out.has(r)) out.set(r, []); out.get(r).push(t); } return [...out.values()].sort((a, b) => b.length - a.length);
}
const box = (s, tris) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const i of s.T[t]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], s.P[i][k]); hi[k] = Math.max(hi[k], s.P[i][k]); } return { lo, hi, size: sub(hi, lo), mid: lo.map((v, k) => (v + hi[k]) / 2) }; };

/**
 * Blades around the point `c`, turning about axis k (0 x, 1 y, 2 z). Without the hub (radius r0) each blade is a piece of its own: long, thin, as long as the others, evenly spread.
 * `some` = the triangles that may belong to it. -> { tris, center, radius, blades, score } or null
 */
function bladesAt(s, some, c, k, r0, { thin = 0.16, minR, maxR = Infinity, least = 2, same: alike = 0.25 }) {
  const [a, b] = [0, 1, 2].filter((x) => x !== k), rad = (p) => Math.hypot(p[a] - c[a], p[b] - c[b]), out = some.filter((t) => s.T[t].some((i) => rad(s.P[i]) > r0)), good = [];
  for (const g of islands(s, out)) {
    if (g.length < 8) break; let near = 1e9, tip = null, far = 0, lo = 1e9, hi = -1e9; for (const t of g) for (const i of s.T[t]) { const p = s.P[i], r = rad(p); if (r < near) near = r; if (r > far) { far = r; tip = p; } lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); }
    if (far < minR || far > maxR || near > r0 * 1.6 + 0.12 * far || hi - lo > thin * far) continue; const way = Math.atan2(tip[b] - c[b], tip[a] - c[a]); let wide = 0; for (const t of g) for (const i of s.T[t]) { const p = s.P[i]; wide = Math.max(wide, Math.abs((p[a] - c[a]) * Math.sin(way) - (p[b] - c[b]) * Math.cos(way))); }
    if (wide > far * 0.3) continue; good.push({ g, far, way: (way + TAU) % TAU, tip, wide });
  }
  if (good.length < least || good.length > 8) return null; const R = median(good.map((x) => x.far)), same = good.filter((x) => Math.abs(x.far / R - 1) < alike); if (same.length < least || good.some((x) => x.far > R * (1 + alike)) || (same.length !== good.length && same.length < 3)) return null;
  same.sort((x, y) => x.way - y.way); const step = TAU / same.length, off = Math.max(...same.map((x, i) => Math.abs((((same[(i + 1) % same.length].way - x.way + TAU) % TAU) || TAU) - step))); if (off > (same.length > 2 ? 0.62 : 0.3)) return null;
  return { blades: same, radius: R, off, score: same.length * 2 - off * 4 - r0 / R * 6 - Math.max(...same.map((x) => Math.abs(x.far / R - 1))) * 8 };
}
/** best middle of the blades: first roughly, then finer */
function hunt(s, some, spots, k, o) {
  let best = null; const [a, b] = [0, 1, 2].filter((x) => x !== k), test = (c, r0) => { const r = bladesAt(s, some, c, k, r0, o); if (r && (!best || r.score > best.score + 1e-9)) best = { ...r, c, r0 }; };
  for (const c of spots) for (const r0 of o.hubs) test(c, r0);
  if (!best) return null;
  for (let turn = 0; turn < 3; turn++) {   // the middle of the tips is the middle of the rotor
    const c = [...best.c], tips = best.blades.map((q) => q.tip), o3 = tips.length > 2 && circle(tips, a, b); if (o3) { c[a] = o3.a; c[b] = o3.b; } else for (const x of [a, b]) c[x] = mean(tips.map((q) => q[x])); if (Math.hypot(c[a] - best.c[a], c[b] - best.c[b]) > best.r0) break; const was = best; best = null; for (const f of [0.7, 0.85, 1, 1.15]) test(c, was.r0 * f); if (!best) { best = was; break; }
  }
  return bladesAt(s, some, best.c, k, best.r0, { ...o, same: 0.13 }) && best;
}
/** blades with their hub: everything of the hub that lies on the outer side of `from` along the axis */
function whole(s, some, r, k, side, from) {
  const [a, b] = [0, 1, 2].filter((x) => x !== k), set = new Set(r.blades.flatMap((x) => x.g)); for (const t of some) if (!set.has(t) && s.T[t].every((i) => Math.hypot(s.P[i][a] - r.c[a], s.P[i][b] - r.c[b]) <= r.r0 * 1.25)) { const h = s.mid[t][k]; if (side > 0 ? h >= from : h <= from) set.add(t); } return [...set];
}
const all = (s) => s.T.map((_, i) => i);

/** circle through the tips: middle and radius in the plane of a and b */
function circle(tips, a, b) {
  let xx = 0, xy = 0, yy = 0, x1 = 0, y1 = 0, xz = 0, yz = 0, z1 = 0; const n = tips.length, m = [mean(tips.map((p) => p[a])), mean(tips.map((p) => p[b]))];
  for (const p of tips) { const x = p[a] - m[0], y = p[b] - m[1], z = x * x + y * y; xx += x * x; xy += x * y; yy += y * y; x1 += x; y1 += y; xz += x * z; yz += y * z; z1 += z; } const d = xx * yy - xy * xy; if (Math.abs(d) < 1e-9 * (xx + yy) ** 2) return null;
  return { a: m[0] + (xz * yy - yz * xy) / d / 2, b: m[1] + (yz * xx - xz * xy) / d / 2, n };
}
/** the main rotor of a helicopter: above the cabin, blades longer than a quarter of the helicopter */
export function rotors(s, rest = all(s), first = true) {
  const { L } = s, top = rest.filter((t) => s.mid[t][1] > s.lo[1] + s.size[1] * 0.5), x0 = (s.lo[0] + s.hi[0]) / 2, high = []; let best = null;
  for (let z = s.lo[2] + 0.15 * s.size[2]; z < s.hi[2] - 0.05 * s.size[2]; z += L * 0.015) { let h = -1e9; for (const t of top) { const m = s.mid[t]; if (Math.hypot(m[0] - x0, m[2] - z) < 0.03 * L) h = Math.max(h, m[1]); } high.push({ z, h }); }
  const hubs = high.filter((q) => q.h > s.lo[1] + s.size[1] * 0.6 && high.every((o) => Math.abs(o.z - q.z) > 0.1 * L || o.h < q.h + 0.015 * L));   // the hub is the highest thing around
  for (const depth of [0.05, 0.08, 0.11, 0.15]) for (const q of hubs) { const some = top.filter((t) => s.mid[t][1] > q.h - depth * L && s.mid[t][1] < q.h + 0.12 * L), r = hunt(s, some, [[x0, 0, q.z]], 1, { hubs: [0.025 * L, 0.04 * L, 0.06 * L], minR: 0.25 * L, thin: 0.25 }); const worth = r && r.radius / L * 10 + r.blades.length * 0.1 - r.off * 3; if (r && (!best || worth > best.worth)) best = { ...r, some, worth }; }
  if (!best) return []; const near = best.blades.flatMap((b) => b.g.filter((t) => Math.hypot(s.mid[t][0] - best.c[0], s.mid[t][2] - best.c[2]) < best.r0 * 2.5).map((t) => s.mid[t][1])), root = median(near), tris = whole(s, best.some, best, 1, 1, root - 0.02 * L);
  const set = new Set(tris), tipY = best.blades.map((b) => b.tip[1]), low = Math.min(...tipY, root) - 0.04 * L, high1 = Math.max(...tipY, root) + 0.07 * L, far = (t) => Math.hypot(s.mid[t][0] - best.c[0], s.mid[t][2] - best.c[2]), others = rest.filter((t) => !set.has(t));
  for (const g of islands(s, others)) if (g.length < 400 && box(s, g).size[1] < 0.05 * L && g.every((t) => s.mid[t][1] > low && s.mid[t][1] < high1 && far(t) > best.radius * 0.4) && (g.every((t) => far(t) < best.radius * 1.04) || g.some((t) => best.blades.some((b) => Math.hypot(...sub(s.mid[t], b.tip)) < 0.03 * L)))) for (const t of g) set.add(t);   // tips and loose bits of blades go along
  const one = { what: 'rotor', axis: 1, center: [best.c[0], root, best.c[2]], radius: best.radius, blades: best.blades.length, tris: [...set], off: best.off }, more = first ? rotors(s, rest.filter((t) => !set.has(t)), false).filter((r) => r.radius > best.radius * 0.7) : []; return [one, ...more];
}
/** wheels that are loose pieces already */
export function looseWheels(s) {
  const out = []; for (const g of islands(s, all(s))) { if (g.length < 60) break; const b = box(s, g); if (Math.abs(b.size[1] / b.size[2] - 1) < 0.1 && b.size[1] < 0.3 * s.L && b.size[1] > 0.03 * s.L && b.size[0] < b.size[1] * 0.8 && b.lo[1] - s.lo[1] < 0.03 * s.L) out.push({ what: 'wheel', axis: 0, center: b.mid, radius: (b.size[1] + b.size[2]) / 4, tris: g }); }
  return out;
}
/** how the parts turn: axis, and whole turns in one clip of 0.7 s (never so fast that a picture 1/30 s later looks as if it went backwards) */
export const turning = (s, parts) => parts.map((p, i) => ({ name: `${p.what} ${i + 1}`, center: p.center, radius: p.radius, axis: p.way ?? [0, 1, 2].map((k) => +(k === p.axis)), turns: p.what === 'wheel' ? 1 : p.blades === 2 ? 4 : p.blades === 3 ? 3 : 2, tris: p.tris.map((t) => s.from[t]), ...(p.stay ? { stay: p.stay.map((t) => s.from[t]) } : {}) }));
/** small blades around a tip that sticks out along axis k to `side`: propellers. Each tip in `where` is tried */
function small(s, k, side, where, what, [minR, maxR], taken = new Set()) {
  const { L } = s, [a, b] = [0, 1, 2].filter((x) => x !== k), cell = 0.03 * L, front = new Map(), everything = all(s), out = [], used = new Set(taken), h = (t) => s.mid[t][k] * side;
  s.mid.forEach((m, t) => { const q = `${Math.round(m[a] / cell)},${Math.round(m[b] / cell)}`; if (where(m) && (!front.has(q) || h(front.get(q)) < h(t))) front.set(q, t); });
  const list = [...front.values()], tips = list.filter((t) => !list.some((o) => h(o) > h(t) && Math.hypot(s.mid[o][a] - s.mid[t][a], s.mid[o][b] - s.mid[t][b]) < 0.045 * L && h(o) - h(t) < 0.2 * L)).map((t) => s.mid[t]);
  const look = (m, loose) => {
    let best = null; const close = everything.filter((t) => !used.has(t) && Math.hypot(s.mid[t][a] - m[a], s.mid[t][b] - m[b]) < maxR * 1.1 * L && h(t) > m[k] * side - 0.12 * L && h(t) < m[k] * side + 0.03 * L); if (close.length < 60) return null; const spots = loose ? [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => { const c = [...m]; c[a] += i * 0.006 * L; c[b] += j * 0.006 * L; return c; })) : [m];
    for (const depth of [0.025, 0.04, 0.055, 0.075, 0.1]) { const some = close.filter((t) => h(t) > m[k] * side - depth * L), r = hunt(s, some, spots, k, { hubs: [0.008 * L, 0.014 * L, 0.02 * L, 0.03 * L], minR: minR * L, maxR: maxR * L, thin: 0.45 }), worth = r && r.radius / L * 20 + r.blades.length * 0.1 - r.off * 3; if (r && (!best || worth > best.worth)) best = { ...r, some, worth }; }
    if (!best || Math.hypot(best.c[a] - m[a], best.c[b] - m[b]) > 0.03 * L) return null; const near = best.blades.flatMap((x) => x.g.filter((t) => Math.hypot(s.mid[t][a] - best.c[a], s.mid[t][b] - best.c[b]) < best.r0 * 2.2).map((t) => s.mid[t][k])), root = median(near), tris = whole(s, best.some, best, k, side, root - side * 0.008 * L), center = [...best.c]; center[k] = root;
    for (const t of tris) used.add(t); return { what, axis: k, center, radius: best.radius, blades: best.blades.length, tris, off: best.off };
  };
  for (const m of tips) { const r = look(m, tips.length < 40); if (r) out.push(r); }
  if (k === 2) for (const r of [...out]) { const x = (s.lo[0] + s.hi[0]) - r.center[0]; if (Math.abs(x - r.center[0]) < 0.06 * L || out.some((o) => o !== r && Math.hypot(o.center[0] - x, o.center[1] - r.center[1]) < 0.05 * L)) continue; const t = tips.filter((m) => Math.hypot(m[0] - x, m[1] - r.center[1]) < 0.05 * L).sort((p, q) => q[2] - p[2])[0], o = look([x, r.center[1], t?.[2] ?? r.center[2] + 0.03 * L], true); if (!o) return []; out.push(o); }   // an engine on the left has one on the right: both turn, or none
  return out;
}
export const propellers = (s) => small(s, 2, 1, (m) => m[2] > s.lo[2] + 0.45 * s.size[2], 'propeller', [0.045, 0.19]);
/**
 * Wheels that are one piece with the car. What stands on the ground and is round below is a wheel; its outer face inside the tyre is cut out as a disc (the black ring around it may stay, nobody sees whether it turns).
 * -> { c: middle, r, side, from, to } or [] when one wheel is missing: three turning wheels and a stiff one look worse than four stiff ones
 */
export function fusedWheels(s) {
  const { L } = s, x0 = (s.lo[0] + s.hi[0]) / 2, found = [], step = 0.004 * L;
  for (const side of [1, -1]) {
    const pts = []; for (const t of all(s)) for (const i of s.T[t]) { const p = s.P[i]; if ((p[0] - x0) * side > 0.12 * s.size[0] && p[1] < s.lo[1] + 0.3 * s.size[1]) pts.push(p); } const mine = [];
    for (const height of [0.004, 0.008, 0.013, 0.02]) {
      const patches = []; for (const p of pts.filter((q) => q[1] - s.lo[1] < height * L).sort((p, q) => p[2] - q[2])) { const g = patches.at(-1); if (g && p[2] - g.at(-1)[2] < 0.014 * L) g.push(p); else patches.push([p]); }
      for (const g of patches) {
        const z0 = (g[0][2] + g.at(-1)[2]) / 2; if (g.length < 8 || mine.some((w) => Math.abs(w.c[2] - z0) < w.r)) continue; const ground = Math.min(...g.map((p) => p[1])), xs = g.map((p) => p[0] * side).sort((a, b) => a - b), from = xs[Math.floor(xs.length * 0.04)], to = xs[Math.floor(xs.length * 0.96)]; if (to - from < 0.006 * L) continue;
        const edge = new Map(); for (const p of pts) { const x = p[0] * side; if (x < from || x > to + step) continue; const k = Math.round((p[2] - z0) / step); if (!edge.has(k) || edge.get(k)[1] > p[1]) edge.set(k, p); } const at = (z) => { const k = Math.round((z - z0) / step); return edge.get(k) ?? edge.get(k + 1) ?? edge.get(k - 1); };
        let best = null; for (let r = 0.018 * L; r < 0.13 * L; r *= 1.02) for (let dz = -0.01; dz <= 0.0101; dz += 0.002) { const y = ground + r, z = z0 + dz * L; let n = 0, e = 0, want = 0; for (let a = -1.15; a <= 1.151; a += 0.1) { want++; const p = at(z + Math.sin(a) * r), d = p ? Math.abs(Math.hypot(p[1] - y, p[2] - z) / r - 1) : 1; if (d < 0.05) { n++; e += d; } } const fit = n / want - (e / Math.max(1, n)) * 15 + r / L; if (n / want > 0.8 && (!best || fit > best.fit)) best = { fit, r, c: [0, y, z] }; }
        if (best && !mine.some((w) => Math.abs(w.c[2] - best.c[2]) < w.r)) mine.push({ ...best, side, from, to });
      }
    }
    found.push(mine);
  }
  const [a, b] = found, pairs = a.length >= 2 && a.length === b.length && a.every((w) => b.some((o) => Math.abs(o.c[2] - w.c[2]) < 0.02 * L && Math.abs(o.r / w.r - 1) < 0.2)); if (!pairs) return [];
  // left and right are the same: the rounder one counts for both
  for (const w of a) { const o = b.find((x) => Math.abs(x.c[2] - w.c[2]) < 0.02 * L); const good = w.fit >= o.fit ? w : o; w.r = o.r = good.r; w.c = [0, good.c[1], good.c[2]]; o.c = [...w.c]; }
  return [...a, ...b];
}
/** the outer face of wheel w inside a circle of `share` of its radius */
const face = (w, share) => { const far = (p) => Math.hypot(p[1] - w.c[1], p[2] - w.c[2]); return { near: (p) => p[0] * w.side > w.from - w.r * 0.5 && far(p) < w.r * 1.3, d: (p) => far(p) - w.r * share }; };

/** how much of the edge that is seen from outside is not on the circle (0 = a clean round cut) */
function ragged(s, part, w, share) {
  const open = new Map(); for (const t of part.tris) for (let c = 0; c < 3; c++) { const i = s.T[t][c], j = s.T[t][(c + 1) % 3], k = s.weld[i] < s.weld[j] ? `${s.weld[i]},${s.weld[j]}` : `${s.weld[j]},${s.weld[i]}`; open.set(k, open.has(k) ? null : [i, j]); }
  let bad = 0; for (const e of open.values()) { if (!e) continue; const [a, b] = e.map((i) => s.P[i]), far = Math.hypot((a[1] + b[1]) / 2 - w.c[1], (a[2] + b[2]) / 2 - w.c[2]); if (Math.min(a[0] * w.side, b[0] * w.side) > w.from && Math.abs(far / (w.r * share) - 1) > 0.03) bad += Math.hypot(...sub(a, b)); } return bad / (TAU * w.r * share);
}

/** finds everything that can turn in this model and lets it turn. -> { glb, parts: ['rotor', ...], why } ; parts is empty when it stays whole */
export function letTurn(glb, { kind = '', name = '' } = {}) {
  const list = meshes(glb); if (!list || glb.json.animations?.length) return { glb, parts: [], why: glb.json.animations?.length ? 'it moves already' : 'its shape cannot be cut' };
  let s = shapeOf(glb), parts = [];
  if (kind === 'helicopter') { parts = rotors(s); if (/tandem|coaxial|intermesh|quad|drone/i.test(name) && parts.length < 2) parts = []; if (!parts.length) return { glb, parts: [], why: 'its rotor is grown together with the body' }; }
  else if (/plane|fighter/.test(kind)) { parts = propellers(s); if (!parts.length) return { glb, parts: [], why: /propell|biplane|turboprop|cessna|prop\b|bush|seaplane/i.test(name) ? 'its propeller is grown together with the engine' : '' }; }
  else if (/car|truck|bus|van|tractor|motor/.test(kind)) {
    parts = looseWheels(s); if (parts.length < 4) { const w = fusedWheels(s); if (!w.length) return { glb, parts: [], why: 'its wheels are grown together with the body' };
      const outer = w.map((x) => face(x, 0.9)), inner = w.map((x) => face(x, 0.84)); glb = slice(glb, [...outer, ...inner]); s = shapeOf(glb);   // a ring of both lies over the edge, so that no crack shows
      parts = w.map((x, i) => { const tris = all(s).filter((t) => outer[i].near(s.mid[t]) && outer[i].d(s.mid[t]) < 0); return { what: 'wheel', axis: 0, center: [((x.from + x.to) / 2) * x.side, x.c[1], x.c[2]], radius: x.r, tris, stay: tris.filter((t) => inner[i].d(s.mid[t]) > 0) }; }).filter((p) => p.tris.length > 20); if (parts.length !== w.length || parts.some((p, i) => ragged(s, p, w[i], 0.9) > 0.4)) return { glb, parts: [], why: 'its wheels are grown together with the body' }; } }
  else return { glb, parts: [], why: '' };
  return { glb: turnParts(glb, turning(s, parts)), parts: parts.map((p) => p.what), detail: parts };
}
