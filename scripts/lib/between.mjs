// Is a made-up frame good enough? Compares pictures in small tiles, because a smear is small: a hull edge, a flag, a coast.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TILE = 16;
/** SSIM of the worst tiles (the 4 % lowest) of two gray pictures: 1 = the same */
export function worstTiles(a, b, w, h, tile = TILE) {
  const out = []; for (let y = 0; y + tile <= h; y += tile) for (let x = 0; x + tile <= w; x += tile) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; for (let j = y; j < y + tile; j++) for (let i = x; i < x + tile; i++) { const p = a[j * w + i], q = b[j * w + i]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
    const n = tile * tile, ma = sa / n, mb = sb / n, va = aa / n - ma * ma, vb = bb / n - mb * mb, c = ab / n - ma * mb; out.push(((2 * ma * mb + 6.5) * (2 * c + 58.5)) / ((ma * ma + mb * mb + 6.5) * (va + vb + 58.5)));
  }
  out.sort((x, y) => x - y); const k = Math.max(1, Math.round(out.length * 0.04)); return out.slice(0, k).reduce((s, x) => s + x, 0) / k;
}
export function grays(pattern, w, h, start = 1) { const r = spawnSync('ffmpeg', ['-v', 'error', '-start_number', String(start), '-i', pattern, '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 }), n = w * h; return Array.from({ length: Math.floor((r.stdout?.length ?? 0) / n) }, (_, i) => r.stdout.subarray(i * n, (i + 1) * n)); }
/** frames made from the movement between pictures k0001.png ...: `times` new ones per step, written as f0001.png ... */
export function make(dir, times, fpsIn, outName, total) { const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-framerate', String(fpsIn), '-i', path.join(dir, 'k%04d.png'), '-vf', `tpad=stop_mode=clone:stop=6,minterpolate=fps=${fpsIn * times}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:me=epzs:vsbmc=1:scd=none`, '-frames:v', String(total), path.join(dir, outName)], { encoding: 'utf8' }); if (r.status) throw new Error('ffmpeg failed: ' + r.stderr); }
/** below this a made-up frame shows smears (measured on rendered shots: over it the made-up frames looked like the rendered ones) */
export const GOOD = 0.5;
/**
 * Which frames between the rendered ones have to be rendered after all? Every rendered picture is made up once from its two rendered
 * neighbours, twice as far away as in the real case. Where that already looks right, the frame between them will too.
 * `dir` holds f0001.png ..., `picked` = the rendered frames, evenly spaced
 */
export function smearing(dir, picked, { w = 270, h = 480, good = GOOD } = {}) {
  if (picked.length < 4) return []; const name = (n) => path.join(path.resolve(dir), `f${String(n).padStart(4, '0')}.png`), score = new Map(), tmp = path.join(dir, 'check'), link = (list, d) => { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d); list.forEach((n, i) => fs.symlinkSync(name(n), path.join(d, `k${String(i + 1).padStart(4, '0')}.png`))); };
  link(picked, tmp); const real = grays(path.join(tmp, 'k%04d.png'), w, h);
  for (const off of [0, 1]) { const half = picked.filter((_, i) => i % 2 === off); if (half.length < 2) continue; link(half, tmp); make(tmp, 2, 15, 'm%04d.png', half.length * 2 - 1); const made = grays(path.join(tmp, 'm%04d.png'), w, h); for (let i = 1; i < made.length; i += 2) { const k = off + i; if (real[k]) score.set(picked[k], worstTiles(real[k], made[i], w, h)); } }
  fs.rmSync(tmp, { recursive: true, force: true }); const out = [];
  for (let i = 1; i < picked.length; i++) { const s = Math.min(score.get(picked[i - 1]) ?? 1, score.get(picked[i]) ?? 1); if (s < good) for (let n = picked[i - 1] + 1; n < picked[i]; n++) if (!fs.existsSync(name(n))) out.push(n); }
  return out;
}
