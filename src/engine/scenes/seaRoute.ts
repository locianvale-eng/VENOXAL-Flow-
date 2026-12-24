/** Ship routes that stay on water: shortest way over a half-degree sea grid, kept a little off the coast, then smoothed. */
export type LL = [number, number];
export const GRID_W = 720, GRID_H = 360;
const cellOf = (p: LL): [number, number] => [(((Math.floor((p[0] + 180) * 2) % GRID_W) + GRID_W) % GRID_W), Math.max(0, Math.min(GRID_H - 1, Math.floor((90 - p[1]) * 2)))];
/** narrow water the grid would close */
const STRAITS: LL[][] = [[[-7, 35.9], [-4, 36]], [[24, 39.2], [26.2, 40], [28, 40.7], [29.2, 41.1], [30, 42]], [[42.2, 14.5], [43.4, 12.4], [45, 12]], [[9.5, 58], [11.2, 57], [10.9, 55.5], [12.2, 54.5], [15, 55]], [[97, 5.7], [100.3, 3.2], [103.2, 1.2], [104.6, 1.6], [106, 3]], [[55, 26], [56.5, 26.5], [58, 25.2]], [[0, 50], [1.5, 51], [3, 52.3]]];
const CANALS: LL[][] = [[[32.3, 32], [32.4, 30], [33.4, 28.2]], [[-80, 10.2], [-79.6, 9.1], [-79.4, 8]]];
/** water = 1. `land` is one byte per cell, row by row from the north. */
export function seaGrid(land: Uint8Array, canals = true): Uint8Array {
  const g = new Uint8Array(land.length); for (let i = 0; i < g.length; i++) g[i] = land[i] ? 0 : 1;
  for (const l of [...STRAITS, ...(canals ? CANALS : [])]) for (let i = 1; i < l.length; i++) for (let k = 0; k <= 40; k++) { const [x, y] = cellOf([l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * k) / 40, l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * k) / 40]); g[y * GRID_W + x] = 1; }
  return g;
}
const at = (x: number, y: number) => y * GRID_W + ((x + GRID_W) % GRID_W);
/** the closest sea cell that belongs to an ocean-sized piece of water */
function snap(g: Uint8Array, p: LL, far = 6): [number, number] | null {
  const [cx, cy] = cellOf(p); let best: [number, number] | null = null, bd = 1e9;
  for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx++) { const y = cy + dy; if (y < 0 || y >= GRID_H || !g[at(cx + dx, y)]) continue; let open = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) open += g[at(cx + dx + a, Math.max(0, Math.min(GRID_H - 1, y + b)))]; const d = Math.hypot(dx * Math.cos((p[1] * Math.PI) / 180), dy) + (9 - open) * 0.25; if (d < bd) { bd = d; best = [(cx + dx + GRID_W) % GRID_W, y]; } }
  return best;
}
/** points from a to b over water, or null when one end is far from the sea or no way exists */
export function seaRoute(g: Uint8Array, a: LL, b: LL): LL[] | null {
  const s = snap(g, a), e = snap(g, b); if (!s || !e) return null; const n = GRID_W * GRID_H, cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), S = at(...s), E = at(...e);
  const heap: [number, number][] = [], push = (k: number, v: number) => { let i = heap.push([k, v]) - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } }, pop = () => { const r = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; for (let i = 0; ; ) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return r; };
  const est = (x: number, y: number) => { const dx = Math.min(Math.abs(x - e[0]), GRID_W - Math.abs(x - e[0])); return Math.hypot(dx * 0.35, y - e[1]) * 0.95; };
  cost[S] = 0; push(est(...s), S); let found = false;
  while (heap.length) { const [, c] = pop(); if (c === E) { found = true; break; } const y = Math.floor(c / GRID_W), x = c % GRID_W, cos = Math.max(0.35, Math.cos(((90 - (y + 0.5) / 2) * Math.PI) / 180));
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const ny = y + dy; if (ny < 0 || ny >= GRID_H - 20) continue; const m = at(x + dx, ny); if (!g[m]) continue; let shore = 0; for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) if (!g[at(x + dx + p, Math.max(0, Math.min(GRID_H - 1, ny + q)))]) shore++; const k = cost[c] + Math.hypot(dx * cos, dy) * (1 + shore * 0.09); if (k < cost[m]) { cost[m] = k; prev[m] = c; push(k + est((x + dx + GRID_W) % GRID_W, ny), m); } } }
  if (!found) return null;
  const cells: LL[] = []; for (let c = E; c !== -1; c = prev[c]) cells.push([((c % GRID_W) + 0.5) / 2 - 180, 90 - (Math.floor(c / GRID_W) + 0.5) / 2]); cells.reverse();
  for (let i = 1; i < cells.length; i++) while (cells[i][0] - cells[i - 1][0] > 180) cells[i][0] -= 360; for (let i = 1; i < cells.length; i++) while (cells[i][0] - cells[i - 1][0] < -180) cells[i][0] += 360;
  // pull the line tight where only water lies between
  const clear = (p: LL, q: LL) => { const k = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) * 5); for (let i = 0; i <= k; i++) { const [x, y] = cellOf([p[0] + ((q[0] - p[0]) * i) / k, p[1] + ((q[1] - p[1]) * i) / k]); for (const [ex, ey] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) if (!g[at(x + ex, Math.max(0, Math.min(GRID_H - 1, y + ey)))]) return false; } return true; };
  const pull: LL[] = [cells[0]]; for (let i = 0; i < cells.length - 1; ) { let j = Math.min(cells.length - 1, i + 60); while (j > i + 1 && !clear(cells[i], cells[j])) j--; pull.push(cells[j]); i = j; }
  let out: LL[] = pull.length > 2 ? pull : cells.length > 1 ? [cells[0], cells[cells.length - 1]] : [cells[0], cells[0]];
  for (let r = 0; r < 3; r++) { const q: LL[] = [out[0]]; for (let i = 0; i < out.length - 1; i++) { const [p, z] = [out[i], out[i + 1]]; q.push([p[0] * 0.75 + z[0] * 0.25, p[1] * 0.75 + z[1] * 0.25], [p[0] * 0.25 + z[0] * 0.75, p[1] * 0.25 + z[1] * 0.75]); } q.push(out[out.length - 1]); out = q; }
  const sh = Math.round((out[0][0] - a[0]) / 360) * 360, sh2 = Math.round((out[out.length - 1][0] - b[0]) / 360) * 360; return [[a[0] + sh, a[1]], ...out, [b[0] + sh2, b[1]]];
}
/** n + 1 points evenly spread along a line */
export function spread(line: LL[], n: number): LL[] {
  const d = [0]; for (let i = 1; i < line.length; i++) d.push(d[i - 1] + Math.hypot((line[i][0] - line[i - 1][0]) * Math.cos((line[i][1] * Math.PI) / 180), line[i][1] - line[i - 1][1])); const L = d[d.length - 1] || 1; let k = 1;
  return Array.from({ length: n + 1 }, (_, j) => { const x = (L * j) / n; while (k < d.length - 1 && d[k] < x) k++; const f = (x - d[k - 1]) / Math.max(1e-9, d[k] - d[k - 1]); return [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * f, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * f] as LL; });
}
