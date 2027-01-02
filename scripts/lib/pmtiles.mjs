// PMTiles (one big file of map tiles on a web server, https://github.com/protomaps/PMTiles): reads single tiles with range requests, no key, no extra package.
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';

const plain = (b, how) => (how === 2 || (b[0] === 0x1f && b[1] === 0x8b) ? zlib.gunzipSync(b) : how === 3 ? zlib.brotliDecompressSync(b) : how === 4 ? zlib.zstdDecompressSync(b) : b);
/** number of a tile along the Hilbert curve, all lower zooms first */
export function tileId(z, x, y) {
  let id = (4 ** z - 1) / 3; if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) throw new Error(`no tile ${z}/${x}/${y}`);
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) { const rx = Math.floor(x / s) % 2, ry = Math.floor(y / s) % 2; id += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { x = s - 1 - (x % s); y = s - 1 - (y % s); } [x, y] = [y, x]; } }
  return id;
}
/** a directory: [{ id, run, length, offset }]; run 0 = points to another directory */
export function readDirectory(b) {
  let i = 0; const num = () => { let r = 0, m = 1, c; do { c = b[i++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; }, n = num(), out = Array.from({ length: n }, () => ({})); let last = 0;
  for (const e of out) e.id = last += num(); for (const e of out) e.run = num(); for (const e of out) e.length = num();
  out.forEach((e, k) => { const v = num(); e.offset = v === 0 && k ? out[k - 1].offset + out[k - 1].length : v - 1; }); return out;
}
const range = (url) => (from, length) => execFileSync('curl', ['-sS', '--fail', '-m', '60', '--retry', '2', '-r', `${from}-${from + length - 1}`, url], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
/** -> { maxZoom, tile(z, x, y): Buffer | null }; `get(from, length)` can be replaced in tests */
export function openPMTiles(url, get = range(url)) {
  const h = get(0, 16384); if (h.subarray(0, 7).toString() !== 'PMTiles' || h[7] !== 3) throw new Error(`${url} is not a PMTiles file (version 3)`);
  const u = (at) => Number(h.readBigUInt64LE(at)), root = { at: u(8), n: u(16) }, leaf = u(40), data = u(56), inner = h[97], outer = h[98], dirs = new Map();
  const dir = (at, n) => { const k = `${at}`; if (!dirs.has(k)) dirs.set(k, readDirectory(plain(at + n <= h.length ? h.subarray(at, at + n) : get(at, n), inner))); return dirs.get(k); };
  return { maxZoom: h[101], tile(z, x, y) {
    const id = tileId(z, x, y); let d = dir(root.at, root.n);
    for (let deep = 0; deep < 4; deep++) { let a = 0, b = d.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (d[m].id <= id) a = m; else b = m - 1; } const e = d[a]; if (!e || e.id > id) return null; if (e.run) return id < e.id + e.run ? plain(get(data + e.offset, e.length), outer) : null; d = dir(leaf + e.offset, e.length); }
    return null;
  } };
}
