// Finished sound track of a job as one WAV, made while the pictures are drawn and kept until a sound changes.
//   node scripts/lib/mixdown.mjs request.json out.wav        request = { entries, duration, loop }
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAudioTwoPass, dipGain, loopAudioFile } from './audio.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const RATE = 48000, BLOCK = RATE * 30;
const runFF = (a) => spawnSync('ffmpeg', a, { encoding: 'utf8', maxBuffer: 1 << 26 }).stderr;

export const decode = (file) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-'], { maxBuffer: 1 << 30 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~7))); };
function wavHeader(bytes) {   // 32-bit float stereo; RIFF sizes stop at 4 GB (about 3 hours), ffmpeg reads on to the end of the file
  const h = Buffer.alloc(44), size = Math.min(bytes, 0xffffffff - 36);
  h.write('RIFF', 0); h.writeUInt32LE(size + 36, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 8, 28); h.writeUInt16LE(8, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(size, 40);
  return h;
}
const spots = (v) => (v === undefined || v === 0 ? null : Array.isArray(v) ? v : [[0, v]]);
/** value of a line of [second, value] points */
export function onLine(l, t) { if (t <= l[0][0]) return l[0][1]; for (let i = 1; i < l.length; i++) if (t < l[i][0]) { const [a, x] = l[i - 1], [b, y] = l[i]; return x + ((y - x) * (t - a)) / Math.max(1e-6, b - a); } return l[l.length - 1][1]; }
/** a sound from the side (pan -1 to 1) and from far away (0 to 1: up to 9 dB quieter, high tones taken by the air). What one speaker gets more the other gets less,
 *  so on a phone with a single speaker it is as loud as before. */
function placedInSpace(p, b0, n, mix) {
  const from = Math.max(p.start, b0), to = Math.min(p.start + p.len, b0 + n); let gl = 1, gr = 1, k1 = 1, low = p.low ?? [0, 0];
  for (let i = from; i < to; i++) {
    const k = i - p.start; if (i === from || k % 256 === 0) { const t = k / RATE, side = p.pan ? onLine(p.pan, t) : 0, far = p.far ? onLine(p.far, t) : 0, q = 10 ** ((-9 * far) / 20); gl = q * (1 - side); gr = q * (1 + side); k1 = far > 0.01 ? 1 - Math.exp((-2 * Math.PI * 14000 * (1500 / 14000) ** far) / RATE) : 1; }
    let g = p.vol; if (p.fi && k < p.fi) g *= k / p.fi; if (p.fo && p.len - k < p.fo) g *= (p.len - k) / p.fo; if (p.dips) g *= dipGain(p.dips, i / RATE); if (p.curve) g *= onLine(p.curve, i / RATE);
    const s = (k + p.off) * 2, d = (i - b0) * 2; low[0] += k1 * (p.pcm[s] - low[0]); low[1] += k1 * (p.pcm[s + 1] - low[1]); const w = p.pan ? 0.6 : 0, mm = (low[0] + low[1]) / 2;   // a wide recording gets narrower before it is moved
    mix[d] += (low[0] * (1 - w) + mm * w) * g * gl; mix[d + 1] += (low[1] * (1 - w) + mm * w) * g * gr;
  }
  p.low = low;
}
/**
 * All sound effects in one file. A long video has hundreds; as ffmpeg inputs that is one open decoder each, and past about a
 * thousand it fails. Here each different sound is decoded once and added in at its times, 30 seconds of track at a time.
 */
export function mergeSfx(entries, duration, out) {
  const sounds = new Map(), total = Math.ceil(duration * RATE);
  const placed = entries.map((e) => {
    let pcm = sounds.get(e.file); if (!pcm) sounds.set(e.file, (pcm = decode(e.file)));
    const start = Math.round((e.start ?? 0) * RATE), off = Math.round((e.offset ?? 0) * RATE);
    const len = Math.max(0, Math.min(pcm.length / 2 - off, Math.round((e.duration ?? Infinity) * RATE), total - start));
    return { pcm, start, off, len, vol: e.volume ?? 1, fi: (e.fadeIn ?? 0) * RATE, fo: (e.fadeOut ?? 0) * RATE, dips: e.dips?.length ? e.dips : null, curve: e.curve ?? null, pan: spots(e.pan), far: spots(e.far) };
  }).sort((a, b) => a.start - b.start);
  const fd = fs.openSync(out, 'w'); fs.writeSync(fd, wavHeader(total * 8));
  for (let b0 = 0; b0 < total; b0 += BLOCK) {
    const n = Math.min(BLOCK, total - b0), mix = new Float32Array(n * 2);
    for (const p of placed) {
      if (p.start >= b0 + n) break; if (p.pan || p.far) { placedInSpace(p, b0, n, mix); continue; }
      const from = Math.max(p.start, b0), to = Math.min(p.start + p.len, b0 + n);
      for (let i = from; i < to; i++) {
        const k = i - p.start; let g = p.vol; if (p.fi && k < p.fi) g *= k / p.fi; if (p.fo && p.len - k < p.fo) g *= (p.len - k) / p.fo; if (p.dips) g *= dipGain(p.dips, i / RATE); if (p.curve) g *= onLine(p.curve, i / RATE);
        const s = (k + p.off) * 2, d = (i - b0) * 2; mix[d] += p.pcm[s] * g; mix[d + 1] += p.pcm[s + 1] * g;
      }
    }
    fs.writeSync(fd, Buffer.from(mix.buffer));
  }
  fs.closeSync(fd);
}

/** mixes everything to `out` (length: duration - loop) */
export function mixdown({ entries, duration, loop = 0 }, out) {
  const sfx = entries.filter((e) => e.role === 'sfx' && !e.loop), own = `${out}.${process.pid}`, tmp = `${own}.sfx.wav`, full = `${own}.full.wav`, done = `${own}.part.wav`;   // own names: a stopped render can still have a mix running
  let list = entries;
  try {
    if (sfx.length > 1 || sfx.some((e) => e.pan || e.far || e.curve)) { mergeSfx(sfx, duration, tmp); list = [...entries.filter((e) => !sfx.includes(e)), { role: 'sfx', file: tmp }]; }
    const a = buildAudioTwoPass(list, duration, runFF, { loop: !!loop }), target = loop ? full : done;
    const err = runFF(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${duration}`, ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, '-c:a', 'pcm_s16le', '-rf64', 'auto', target]);
    if (!fs.existsSync(target) || fs.statSync(target).size < 100) throw new Error(`sound mix failed: ${err}`);
    if (loop) loopAudioFile(full, done, duration, loop, runFF);
    fs.renameSync(done, out);
  } finally { for (const f of [tmp, full, done]) fs.rmSync(f, { force: true }); }
}

const sig = (f) => { try { const s = fs.statSync(f); return `${f}:${s.size}:${Math.round(s.mtimeMs)}`; } catch { return f; } };
/** starts the mix in its own process; resolves to the WAV, or to null when the job has no sound */
export function startMixdown(request, dir) {
  if (!request.entries.length) return Promise.resolve(null);
  const code = ['audio.mjs', 'mixdown.mjs'].map((f) => fs.readFileSync(path.join(here, f), 'utf8')).join('');
  const key = crypto.createHash('sha1').update(JSON.stringify([request, request.entries.map((e) => sig(e.file)), code])).digest('hex').slice(0, 16);
  fs.mkdirSync(dir, { recursive: true }); const out = path.join(dir, `sound_${key}.wav`);
  for (const f of fs.readdirSync(dir)) if (f.startsWith('sound_') && !f.startsWith(`sound_${key}.wav`)) fs.rmSync(path.join(dir, f), { force: true });
  if (fs.existsSync(out)) return Promise.resolve(out);
  const req = `${out}.json`; fs.writeFileSync(req, JSON.stringify(request));
  return new Promise((res, rej) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), req, out], { stdio: ['ignore', 'inherit', 'pipe'] }); let err = '';
    const stop = () => p.kill(); process.once('exit', stop);
    p.stderr.on('data', (d) => (err += d)); p.on('error', rej);
    p.on('close', (c) => { process.off('exit', stop); fs.rmSync(req, { force: true }); c === 0 ? res(out) : rej(new Error(err.trim() || `sound mix stopped (${c})`)); });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) mixdown(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), path.resolve(process.argv[3]));
