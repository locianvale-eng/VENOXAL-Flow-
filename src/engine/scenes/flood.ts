/**
 * Water on real heights, worked out once per scene: where a higher sea reaches, what a swollen river covers, how the water of a
 * broken dam runs down the valley, how long a tsunami is under way. Square grids of heights in metres, row 0 = north.
 * Simulations, simplified on purpose: no dikes, pumps, tides, rain or houses. The picture always says so.
 */
const G = 9.81, DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];

/** smallest value first; each cell may be pushed several times, the caller skips the old ones */
class Heap {
  n = 0; private v: Float64Array; private c: Int32Array;
  constructor(size: number) { this.v = new Float64Array(size); this.c = new Int32Array(size); }
  push(v: number, c: number) {
    if (this.n === this.v.length) { const a = new Float64Array(this.n * 2), b = new Int32Array(this.n * 2); a.set(this.v); b.set(this.c); this.v = a; this.c = b; }
    let i = this.n++; while (i > 0) { const p = (i - 1) >> 1; if (this.v[p] <= v) break; this.v[i] = this.v[p]; this.c[i] = this.c[p]; i = p; } this.v[i] = v; this.c[i] = c;
  }
  top = 0;
  pop(): number {
    const out = this.c[0]; this.top = this.v[0]; const v = this.v[--this.n], c = this.c[this.n]; let i = 0;
    for (;;) { let k = 2 * i + 1; if (k >= this.n) break; if (k + 1 < this.n && this.v[k + 1] < this.v[k]) k++; if (this.v[k] >= v) break; this.v[i] = this.v[k]; this.c[i] = this.c[k]; i = k; }
    this.v[i] = v; this.c[i] = c; return out;
  }
}

/** for every cell the level the sea must reach before its water gets there (the lowest pass on the way counts); 1e6 = never */
export function seaReach(h: Float32Array, w: number, sea: Uint8Array): Float32Array {
  const F = new Float32Array(h.length).fill(1e6), q = new Heap(h.length); for (let i = 0; i < h.length; i++) if (sea[i]) { F[i] = Math.min(0, h[i]); q.push(F[i], i); }
  while (q.n) { const i = q.pop(); if (q.top > F[i]) continue; const x = i % w, y = (i / w) | 0;
    for (let d = 0; d < 8; d++) { const X = x + DX[d], Y = y + DY[d]; if (X < 0 || Y < 0 || X >= w || Y >= w) continue; const j = Y * w + X, f = Math.max(F[i], h[j]); if (f < F[j]) { F[j] = f; q.push(f, j); } } }
  return F;
}

/** where the water of every cell runs to (-1 = out of the picture), hollows are left over their lowest rim; and how many cells drain through each */
export function drainage(h: Float32Array, w: number): { to: Int32Array; many: Int32Array } {
  const n = h.length, to = new Int32Array(n).fill(-2), many = new Int32Array(n).fill(1), order = new Int32Array(n), q = new Heap(w * 16); let k = 0;
  for (let i = 0; i < w; i++) for (const j of [i, (w - 1) * w + i, i * w, i * w + w - 1]) if (to[j] === -2) { to[j] = -1; q.push(h[j], j); }
  while (q.n) { const i = q.pop(), lv = q.top; order[k++] = i; const x = i % w, y = (i / w) | 0; for (let d = 0; d < 8; d++) { const X = x + DX[d], Y = y + DY[d]; if (X < 0 || Y < 0 || X >= w || Y >= w) continue; const j = Y * w + X; if (to[j] === -2) { to[j] = i; q.push(Math.max(lv, h[j]) + 1e-7 * k, j); } } }
  for (let m = k - 1; m >= 0; m--) if (to[order[m]] >= 0) many[to[order[m]]] += many[order[m]]; return { to, many };
}
/** the cell of the river nearest to a point: the one that most of the land around drains through */
function snap(many: Int32Array, w: number, at: number, r: number): number { let best = at; const x = at % w, y = (at / w) | 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= w || i * i + j * j > r * r) continue; if (many[Y * w + X] > many[best]) best = Y * w + X; } return best; }

/** the height of the river that each cell drains into: the land is under water when that height + rise is above it; -1e6 = another valley */
export function riverReach(h: Float32Array, w: number, at: number | null): Float32Array {
  const { to, many } = drainage(h, w), river = new Uint8Array(h.length), least = h.length * 0.0012;
  if (at === null) { for (let i = 0; i < h.length; i++) if (many[i] > h.length * 0.012) river[i] = 1; }
  else { const s = snap(many, w, at, Math.max(2, Math.round(w / 90))); for (let i = s; i >= 0; i = to[i]) river[i] = 1;
    // up the valley: of the streams that come in, the one that lies lowest is the river itself
    for (let i = s; ;) { let up = -1; const x = i % w, y = (i / w) | 0; for (let d = 0; d < 8; d++) { const X = x + DX[d], Y = y + DY[d], j = Y * w + X; if (X < 0 || Y < 0 || X >= w || Y >= w || to[j] !== i || many[j] < least) continue; if (up < 0 || h[j] < h[up] - 0.5 || (Math.abs(h[j] - h[up]) <= 0.5 && many[j] > many[up])) up = j; } if (up < 0) break; river[up] = 1; i = up; } }
  const ref = new Float32Array(h.length).fill(NaN), way: number[] = [];
  for (let i = 0; i < h.length; i++) { let j = i; way.length = 0; while (j >= 0 && Number.isNaN(ref[j]) && !river[j]) { way.push(j); j = to[j]; } const v = j < 0 ? -1e6 : river[j] ? (ref[j] = h[j]) : ref[j]; for (const c of way) ref[c] = v; }
  return ref;
}

/** hours until the long wave of a tsunami arrives: its speed is the root of g times the depth. `cell(row)` = metres per cell; round = the grid goes around the Earth */
export function waveTime(h: Float32Array, w: number, cell: (row: number) => number, at: number, round = false): Float32Array {
  const T = new Float32Array(h.length).fill(1e6), done = new Uint8Array(h.length), q = new Heap(h.length >> 2), cost = (j: number, y: number) => cell(y) / Math.sqrt(G * Math.max(12, -h[j])) / 3600;
  let s = at; if (h[s] > -20) { let far = Infinity; for (let j = 0; j < h.length; j++) if (h[j] < -20) { let dx = Math.abs((j % w) - (at % w)); if (round) dx = Math.min(dx, w - dx); const d = dx ** 2 + (((j / w) | 0) - ((at / w) | 0)) ** 2; if (d < far) { far = d; s = j; } } } T[s] = 0; q.push(0, s);
  const side = (x: number) => (round ? (x + w) % w : x), near = (x: number, y: number) => { x = side(x); return x < 0 || y < 0 || x >= w || y >= w ? 1e6 : T[y * w + x]; };
  while (q.n) { const i = q.pop(); if (done[i]) continue; done[i] = 1; const x = i % w, y = (i / w) | 0;
    for (let d = 0; d < 4; d++) { const X = side(x + DX[d]), Y = y + DY[d]; if (X < 0 || Y < 0 || X >= w || Y >= w) continue; const j = Y * w + X; if (done[j] || h[j] >= 0) continue; const a = Math.min(near(X - 1, Y), near(X + 1, Y)), b = Math.min(near(X, Y - 1), near(X, Y + 1)), c = cost(j, Y), v = Math.abs(a - b) >= c ? Math.min(a, b) + c : (a + b + Math.sqrt(2 * c * c - (a - b) ** 2)) / 2; if (v < T[j]) { T[j] = v; q.push(v, j); } } }
  return T;
}

export interface DamRun { /** highest level of the water, metres above the sea; dry cells lie under their ground */ level: Float32Array; /** hours after the break, 1e6 = never */ come: Float32Array; /** cells that ever got wet */ wet: number }
/** a dam of `rise` metres breaks at a point: the lake behind it runs out (long waves with friction, Bates and others 2010) */
export function damBreak(h: Float32Array, w: number, cell: number, at: number, rise: number, hours: number): DamRun {
  const { to, many } = drainage(h, w), s = snap(many, w, at, Math.max(2, Math.min(12, Math.round(1500 / cell)))), bed = Float32Array.from(h), d = new Float32Array(h.length), mine = new Uint8Array(h.length), know = new Int8Array(h.length).fill(-1), way: number[] = [];
  for (let i = 0; i < h.length; i++) { let j = i; way.length = 0; while (j >= 0 && know[j] < 0 && j !== s) { way.push(j); j = to[j]; } const v = j < 0 ? 0 : j === s ? 1 : know[j]; for (const c of way) know[c] = v; if (know[i] === 1 || i === s) mine[i] = 1; }
  let down = s; for (let k = 0; k < Math.max(4, Math.round(1200 / cell)) && to[down] >= 0; k++) down = to[down]; const foot = Math.min(h[s], h[down]);
  // a lake that is already in the heights: only its surface is known, so its bottom is estimated: deepest at the dam, flat at the far end
  const reach = (lv: number, flat: boolean) => { const far = new Map<number, number>(), l: number[] = []; const R = Math.max(3, Math.round(1500 / cell)); let from = -1; for (let j = -R; j <= R && from < 0; j++) for (let i = -R; i <= R; i++) { const c = s + j * w + i; if (c >= 0 && c < h.length && mine[c] && (flat ? Math.abs(h[c] - lv) < 1.5 : h[c] < lv)) { from = c; break; } } if (from < 0) return far; far.set(from, 0); l.push(from); for (let k = 0; k < l.length; k++) for (let q = 0; q < 8; q++) { const x = (l[k] % w) + DX[q], y = ((l[k] / w) | 0) + DY[q], c = y * w + x; if (x < 0 || y < 0 || x >= w || y >= w || far.has(c) || !mine[c] || (flat ? Math.abs(h[c] - lv) >= 1.5 : h[c] >= lv)) continue; far.set(c, far.get(l[k])! + 1); l.push(c); } return far; };
  const near: number[] = []; { const R = Math.max(3, Math.round(1500 / cell)), x = s % w, y = (s / w) | 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (x + i >= 0 && x + i < w && y + j >= 0 && y + j < w && mine[(y + j) * w + x + i]) near.push(h[(y + j) * w + x + i]); }
  const bins = new Map<number, number>(); for (const v of near) if (v > foot + 3) bins.set(Math.round(v), (bins.get(Math.round(v)) ?? 0) + 1); const top = [...bins].sort((a, b) => b[1] - a[1])[0], lake = top && top[1] >= Math.max(8, near.length * 0.12) ? reach(top[0], true) : null;
  if (lake && lake.size > 40) { const most = Math.max(...lake.values()) || 1; for (const [c, far] of lake) { const deep = rise * (1 - far / most) ** 0.6 + 1; bed[c] = h[c] - deep; d[c] = deep; } }
  else for (const c of reach(foot + rise, false).keys()) d[c] = foot + rise - h[c];
  // the gap: from the lake through the dam down to its foot
  { let i = s; const low = foot; for (let k = 0; k < 400 && i >= 0; k++) { const x = i % w, y = (i / w) | 0; for (let j = -1; j <= 1; j++) for (let m = -1; m <= 1; m++) if (x + m >= 0 && x + m < w && y + j >= 0 && y + j < w) { const c = (y + j) * w + x + m; if (d[c] === 0) bed[c] = Math.min(bed[c], Math.max(low, bed[c] - rise * 1.3)); } if (i === down) break; i = to[i]; } }
  const come = new Float32Array(h.length).fill(1e6), level = new Float32Array(h.length), qx = new Float32Array(h.length), qy = new Float32Array(h.length), n2 = 0.045 ** 2, end = hours * 3600; let x0 = w, x1 = 0, y0 = w, y1 = 0;
  for (let i = 0; i < h.length; i++) { level[i] = h[i] + (d[i] > 0 ? h[i] - bed[i] > 0 ? 0.5 : d[i] : -4); if (d[i] > 0) { come[i] = 0; const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  for (let t = 0, step = 0; t < end && step < 6000 && x1 > x0; step++) {
    x0 = Math.max(1, x0 - 1); y0 = Math.max(1, y0 - 1); x1 = Math.min(w - 2, x1 + 1); y1 = Math.min(w - 2, y1 + 1); let most = 0.5; for (let y = y0; y <= y1; y++) for (let i = y * w + x0; i <= y * w + x1; i++) if (d[i] > most) most = d[i]; const dt = Math.min(20, (0.45 * cell) / Math.sqrt(G * most)); t += dt;
    const flow = (q: Float32Array, i: number, j: number) => { const a = bed[i] + d[i], b = bed[j] + d[j], deep = Math.max(a, b) - Math.max(bed[i], bed[j]); if (deep <= 0.02) { q[i] = 0; return; } let v = (q[i] - (G * deep * dt * (b - a)) / cell) / (1 + (G * dt * n2 * Math.abs(q[i])) / deep ** (7 / 3)); const room = ((v > 0 ? d[i] : d[j]) * cell) / dt / 4; v = v > room ? room : v < -room ? -room : v; q[i] = v; };
    for (let y = y0; y <= y1; y++) for (let i = y * w + x0; i <= y * w + x1; i++) { if (d[i] > 0 || d[i + 1] > 0) flow(qx, i, i + 1); else qx[i] = 0; if (d[i] > 0 || d[i + w] > 0) flow(qy, i, i + w); else qy[i] = 0; }
    let X0 = w, X1 = 0, Y0 = w, Y1 = 0; const f = dt / cell;
    for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) { const v = d[i] + f * (qx[i - 1] - qx[i] + qy[i - w] - qy[i]); d[i] = v > 0 ? v : 0; if (v > 0.001) { if (x < X0) X0 = x; if (x > X1) X1 = x; if (y < Y0) Y0 = y; if (y > Y1) Y1 = y; } if (v > 0.25) { if (come[i] === 1e6) come[i] = t / 3600; const top = bed[i] + v; if (top > level[i]) level[i] = top; } }
    for (let y = y0; y <= y1; y++) for (const x of [0, w - 1]) d[y * w + x] = 0; [x0, x1, y0, y1] = [X0, X1, Y0, Y1];
  }
  let wet = 0; for (let i = 0; i < h.length; i++) if (come[i] < 1e6) wet++;
  // the shore is read between two cells: the dry one beside the water gets a time too
  const time = Float32Array.from(come); for (let i = w; i < h.length - w; i++) if (come[i] === 1e6) { const m = Math.min(come[i - 1], come[i + 1], come[i - w], come[i + w]); if (m < 1e6) time[i] = m; }
  return { level, come: time, wet };
}
/** a smaller grid: the middle or the lowest value of each block (valleys stay open) */
export function shrink(h: Float32Array, w: number, n: number, low: boolean): Float32Array { const k = Math.round(w / n); if (k <= 1) return h; const out = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, m = Infinity; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const v = h[(y * k + j) * w + x * k + i]; s += v; if (v < m) m = v; } out[y * n + x] = low ? m : s / (k * k); } return out; }
