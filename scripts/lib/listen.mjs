// What a piece of music is like, measured from the file itself: beats per minute, energy, the second where its strongest part starts, and a curve to draw.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { beatTrack } from './musicfit.mjs';

const RATE = 8000, HOP = 0.01;
/** beats per minute from the strength of the beat in every hundredth of a second; null when no steady beat is heard */
export function bpmOf(beat) {
  const n = beat.length, mean = beat.reduce((a, b) => a + b, 0) / (n || 1), x = beat.map((v) => v - mean); let all = 0; for (const v of x) all += v * v; if (n < 800 || all < 1e-6) return null;
  const at = (lag) => { const i = Math.floor(lag), k = lag - i; let s = 0; for (let j = 0; j + i + 1 < n; j++) s += x[j] * (x[j + i] * (1 - k) + x[j + i + 1] * k); return s / all; };
  // a beat comes back after one, two and four beats and a little after a half. Checked against 42 tracks that name their speed: 35 right, the others mostly half or double
  const score = (bpm) => { const l = 6000 / bpm; return (at(l) + 0.7 * at(2 * l) + 0.5 * at(4 * l) + 0.3 * at(l / 2)) * Math.exp(-0.5 * (Math.log2(bpm / 140) / 0.7) ** 2); };
  let best = null; for (let b = 55; b <= 200; b += 1) { const s = score(b); if (!best || s > best.s) best = { b, s }; }
  for (let b = best.b - 1, c = best.b; b <= c + 1; b += 0.1) { const s = score(b); if (s > best.s) best = { b, s }; }
  return best.s < 0.06 ? null : Math.round(best.b);
}
/** -> { bpm, energy: "low" | "medium" | "high", strongest: seconds, seconds, curve: 60 numbers 0 to 1 } */
export function measure(pcm, rate = RATE) {
  const n = pcm.length >> 1, seconds = +(n / rate).toFixed(1); if (seconds < 0.05) return null;
  const { beat, loud } = beatTrack(pcm, rate), pow = Array.from(loud, (d) => 10 ** (d / 10)), sum = [0]; for (const p of pow) sum.push(sum.at(-1) + p); const mean = (a, b) => { a = Math.max(0, a); b = Math.min(pow.length, b); return (sum[b] - sum[a]) / Math.max(1, b - a); };
  const w = pow.length / 60, raw = Array.from({ length: 60 }, (_, i) => Math.sqrt(mean(Math.floor(i * w), Math.max(Math.floor(i * w) + 1, Math.floor((i + 1) * w))))), top = Math.max(...raw, 1e-6), curve = raw.map((v) => +(v / top).toFixed(2)); if (seconds < 20) return { seconds, curve };
  // the strongest part: of all places followed by twelve seconds nearly as loud as the track ever gets, the one with the biggest step up before it
  const long = Math.min(1200, pow.length / 3 | 0), steps = []; for (let i = 0; i + long <= pow.length; i += 10) steps.push({ i, after: mean(i, i + long) }); const most = Math.max(...steps.map((x) => x.after)), rise = (x) => 10 * Math.log10((mean(x.i, x.i + 300) + 1e-9) / (mean(x.i - 400, x.i) + 1e-9));
  const best = steps.filter((x) => x.after > most * 0.84).reduce((a, b) => { const k = b.i < 100 ? 0 : rise(b); return k > a.k + 0.05 ? { ...b, k } : a; }, { i: steps.find((x) => x.after === most).i, k: 1 }), strongest = best.i * HOP;
  const db = 10 * Math.log10(mean(0, pow.length) + 1e-9), hits = beat.filter((v, i) => v > 0.45 && v >= (beat[i - 1] ?? 0) && v > (beat[i + 1] ?? 0)).length / seconds, e = (db + 16) / 6 + (hits - 3.2) / 1.5;      // loud and busy, against the middle of 65 tracks of the list
  return { bpm: bpmOf(beat), energy: e > 0.7 ? 'high' : e < -0.7 ? 'low' : 'medium', strongest: +strongest.toFixed(1), seconds, curve };
}
const decode = (file) => new Promise((done, bad) => { const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-t', '600', '-f', 's16le', '-']), out = []; p.stdout.on('data', (b) => out.push(b)); p.on('error', bad); p.on('close', () => done(Buffer.concat(out))); });
/** measures one found entry (the file is loaded once and kept in `dir`) -> the measure with `bytes`, or null when it cannot be loaded */
export async function listen(e, dir, { f = fetch } = {}) {
  const at = path.join(dir, `hear-${createHash('sha1').update(e.key).digest('hex').slice(0, 14)}.json`); if (fs.existsSync(at)) return JSON.parse(fs.readFileSync(at, 'utf8'));
  let file = e.local, tmp; try {
    if (!file) { const r = await f(e.url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) return null; file = tmp = at.replace(/json$/, 'audio'); fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer())); }
    const m = measure(await decode(file)); if (!m) return null; m.bytes = fs.statSync(file).size; if (m.seconds >= 599 && e.seconds) m.seconds = e.seconds; fs.writeFileSync(at, JSON.stringify(m)); return m;
  } catch { return null; } finally { if (tmp) fs.rmSync(tmp, { force: true }); }
}
