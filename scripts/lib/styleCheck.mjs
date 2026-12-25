// Compares how two finished videos are made: cuts, effects, camera moves, caption size, music level. Both go through the same ruler.
// It only measures. Nothing of the reference (picture, sound, words) is stored or used anywhere.
import { execFileSync } from 'node:child_process';
import { FrameMeter, findCaptionBand, findCuts, readFrames, readSound, vocabulary } from './videoAnalysis.mjs';

const { med, r } = vocabulary, W = 96;
/** how the picture b lies in the picture a: shift in parts of the width and zoom (1.02 = 2 % closer). Small least-squares steps, so letters and small things count little */
export function moveBetween(a, b, w, h, start = { x: 0, y: 0, s: 0 }) {
  let { x: tx, y: ty, s } = start; const cx = w / 2, cy = h / 2;
  for (let round = 0; round < 6; round++) {
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
    for (let y = 2; y < h - 2; y += 2) for (let x = 2; x < w - 2; x += 2) {
      const X = x + tx + (x - cx) * s, Y = y + ty + (y - cy) * s, xi = Math.floor(X), yi = Math.floor(Y); if (xi < 1 || yi < 1 || xi >= w - 2 || yi >= h - 2) continue;
      const fx = X - xi, fy = Y - yi, at = (u, v) => a[v * w + u], val = (u, v) => (at(u, v) * (1 - fx) + at(u + 1, v) * fx) * (1 - fy) + (at(u, v + 1) * (1 - fx) + at(u + 1, v + 1) * fx) * fy;
      const gx = (val(xi + 1, yi) - val(xi - 1, yi)) / 2, gy = (val(xi, yi + 1) - val(xi, yi - 1)) / 2, e = b[y * w + x] - val(xi, yi), k = 1 / (1 + (e / 14) ** 2), J = [gx, gy, gx * (x - cx) + gy * (y - cy)];
      for (let i = 0; i < 3; i++) { B[i] += k * J[i] * e; for (let j = 0; j < 3; j++) A[i][j] += k * J[i] * J[j]; }
    }
    for (let i = 0; i < 3; i++) A[i][i] = A[i][i] * 1.0005 + 1e-3; const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]), D = det(A); if (!Number.isFinite(D) || Math.abs(D) < 1e-6) break;
    const d = [0, 1, 2].map((c) => det(A.map((row, i) => row.map((v, j) => (j === c ? B[i] : v)))) / D); tx += d[0]; ty += d[1]; s += d[2]; if (Math.hypot(d[0], d[1]) < 0.01 && Math.abs(d[2]) < 1e-4) break;
  }
  return { x: tx, y: ty, s };
}
/** moves of the camera: stretches of at least 0.3 s in one kind of movement. `flow` = one { x, y, s } per frame, `cuts` in seconds */
export function cameraMoves(flow, fps, cuts, w = W) {
  const kinds = flow.map((m, i) => { if (!m || cuts.some((c) => Math.abs(c * fps - i) < 1.5)) return null; const zoom = -m.s * fps, side = (Math.hypot(m.x, m.y) / w) * fps; if (Math.abs(zoom) < 0.035 && side < 0.035) return 'still'; if (Math.abs(zoom) >= side * 0.8) return zoom < 0 ? 'out' : 'in'; return Math.abs(m.x) >= Math.abs(m.y) ? (m.x > 0 ? 'right' : 'left') : m.y > 0 ? 'down' : 'up'; });
  const runs = []; kinds.forEach((k, i) => { const l = runs.at(-1); if (l && l.k === k) l.n++; else runs.push({ k, at: i, n: 1 }); });
  const long = []; for (const x of runs) { if (x.n / fps < 0.3) { const l = long.at(-1); if (l && x.k !== null) l.n += x.n; continue; } const l = long.at(-1); if (l && l.k === x.k) l.n += x.n; else long.push({ ...x }); }
  const moves = long.filter((x) => x.k && x.k !== 'still'), total = flow.length / fps, sec = (f) => r(moves.filter(f).reduce((s, x) => s + x.n, 0) / fps / total * 100, 0);
  return { perMinute: r((moves.length / total) * 60, 1), moving: sec(() => true), zoomIn: sec((x) => x.k === 'in'), zoomOut: sec((x) => x.k === 'out'), pan: sec((x) => !['in', 'out'].includes(x.k)) };
}
/** height of a caption line in % of the picture height: rows full of strong light/dark steps inside the caption band, the most usual height */
export function captionHeight(gray, w, h, band) {
  const a = Math.max(0, Math.floor((band.top / 100 - 0.04) * h)), b = Math.min(h, Math.ceil((band.bottom / 100 + 0.04) * h)), row = []; for (let y = a; y < b; y++) { let n = 0; for (let x = 1; x < w; x++) if (Math.abs(gray[y * w + x] - gray[y * w + x - 1]) > 75) n++; row.push(n); }
  const top = Math.max(...row); if (top < 8) return null; const out = []; let from = -1; for (let i = 0; i <= row.length; i++) { const on = i < row.length && row[i] > Math.max(4, top * 0.28); if (on && from < 0) from = i; if (!on && from >= 0) { out.push(i - from); from = -1; } }
  const line = Math.max(...out); return line >= 5 && line < h * 0.2 ? (line / h) * 100 : null;
}
/** sudden sounds that are not speech: a jump in the deep (below about 100 Hz) or the bright part (over 5 kHz) well above the seconds around it */
export function soundHits(pcm, rate) {
  const hop = Math.round(rate / 50), n = Math.floor(pcm.length / hop), low = new Float64Array(n), high = new Float64Array(n), k1 = 1 - Math.exp((-2 * Math.PI * 110) / rate), k2 = 1 - Math.exp((-2 * Math.PI * 5000) / rate); let l = 0, l2 = 0, l3 = 0, l4 = 0, m = 0, m2 = 0;
  for (let i = 0; i < n * hop; i++) { const x = pcm[i], f = Math.floor(i / hop); l += k1 * (x - l); l2 += k1 * (l - l2); l3 += k1 * (l2 - l3); l4 += k1 * (l3 - l4); m += k2 * (x - m); m2 += k2 * (m - m2); low[f] += l4 * l4; high[f] += (x - m2) ** 2;  }
  const db = (v) => v.map((x) => 10 * Math.log10(x / hop + 1e-9)), bands = [[db(low), 9, -46], [db(high), 15, -50]], out = [];
  for (const [d, jump, floor] of bands) for (let i = 4; i < n - 1; i++) { const before = Math.max(d[i - 2], d[i - 3], d[i - 4]); if (d[i] > floor && d[i] - before > jump && d[i] >= d[i + 1] - 3 && !out.some((t) => Math.abs(t - i / 50) < 0.12)) out.push(i / 50); }
  return out.sort((a, b) => a - b);
}
/** how far the sound under the voice (music, beds) lies below the loud parts, dB. The quiet fifth of the 0.2 s pieces is what is left when nobody speaks */
export function underVoice(pcm, rate) {
  const hop = Math.round(rate * 0.2), db = []; for (let i = 0; i + hop <= pcm.length; i += hop) { let s = 0; for (let j = i; j < i + hop; j++) s += pcm[j] * pcm[j]; db.push(10 * Math.log10(s / hop + 1e-10)); }
  if (db.length < 10) return null; const q = [...db].sort((a, b) => a - b), at = (p) => q[Math.min(q.length - 1, Math.floor(p * q.length))]; return at(0.12) < -70 ? null : r(at(0.7) - at(0.12), 1);
}

export async function measureStyle(file) {
  const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' })), v = p.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), snd = p.streams.some((s) => s.codec_type === 'audio'); if (!v) throw new Error(`${file} has no picture track.`);
  const turned = Math.abs(v.side_data_list?.find((s) => s.rotation)?.rotation ?? 0) % 180 === 90, w0 = turned ? v.height : v.width, h0 = turned ? v.width : v.height, duration = Number(v.duration ?? p.format.duration) || Number(p.format.duration), fps = 12, h = Math.max(2, Math.round((W * h0) / w0 / 2) * 2);
  const meter = new FrameMeter(W, h, fps), flow = []; let last = null, was;
  const small = readFrames(file, { fps, height: h }, (rgb) => { meter.add(rgb); const g = new Float32Array(W * h); for (let i = 0, j = 0; i < g.length; i++, j += 3) g[i] = rgb[j] * 0.3 + rgb[j + 1] * 0.59 + rgb[j + 2] * 0.11; if (last) { was = moveBetween(last, g, W, h, was); if (Math.abs(was.x) > W / 3 || Math.abs(was.y) > h / 3 || Math.abs(was.s) > 0.4) was = undefined; flow.push(was ?? null); } else flow.push(null); last = g; });
  const [, pcm] = await Promise.all([small, snd ? readSound(file, 32000) : null]), cuts = findCuts(meter.diff, meter.hist, fps, { mix: meter.mix }), band = findCaptionBand(meter.rowEdge, meter.rowChange, meter.n, W); let caption = null;
  if (band) { const bw = 360, bh = Math.round((bw * h0) / w0 / 2) * 2, hs = []; await readFrames(file, { fps: Math.min(2, 60 / duration + 0.5), width: bw, height: bh }, (rgb) => { const g = new Uint8Array(bw * bh); for (let i = 0, j = 0; i < g.length; i++, j += 3) g[i] = rgb[j] * 0.3 + rgb[j + 1] * 0.59 + rgb[j + 2] * 0.11; const c = captionHeight(g, bw, bh, band); if (c) hs.push(c); }); if (hs.length > 2) caption = { height: r(med(hs), 1), top: band.top }; }
  const phone = (x) => { const a = 1 - Math.exp((-2 * Math.PI * 300) / 32000), o = new Float32Array(x.length); let l = 0; for (let i = 0; i < x.length; i++) { l += a * (x[i] - l); o[i] = x[i] - l; } return o; };
  return { duration: r(duration), size: `${w0}x${h0}`, cutsPerMinute: r((cuts.length / duration) * 60, 1), effectsPerSecond: pcm?.length ? r(soundHits(pcm, 32000).length / duration, 2) : null, camera: cameraMoves(flow, fps, cuts), caption, musicUnderVoice: pcm?.length ? underVoice(pcm, 32000) : null, musicOnPhone: pcm?.length ? underVoice(phone(pcm), 32000) : null };
}
/** two measured videos side by side, with one plain line for each clear difference */
export function styleTable(mine, ref, names = ['yours', 'reference']) {
  const d = (x, u = '') => (x === null || x === undefined ? '-' : `${x}${u}`), rows = [['', ...names], ['length', d(mine.duration, ' s'), d(ref.duration, ' s')], ['cuts a minute', d(mine.cutsPerMinute), d(ref.cutsPerMinute)], ['sound effects a second (heard)', d(mine.effectsPerSecond), d(ref.effectsPerSecond)], ['camera moves a minute', d(mine.camera.perMinute), d(ref.camera.perMinute)], ['camera is moving', d(mine.camera.moving, ' %'), d(ref.camera.moving, ' %')],
    ['  zoom in / out / pan', ...[mine, ref].map((m) => `${m.camera.zoomIn} / ${m.camera.zoomOut} / ${m.camera.pan} %`)], ['caption line height', d(mine.caption?.height, ' %'), d(ref.caption?.height, ' %')], ['captions at (from the top)', d(mine.caption?.top, ' %'), d(ref.caption?.top, ' %')], ['music and beds under the voice', d(mine.musicUnderVoice, ' dB'), d(ref.musicUnderVoice, ' dB')], ['  on a phone speaker', d(mine.musicOnPhone, ' dB'), d(ref.musicOnPhone, ' dB')]];
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((x) => String(x[i]).length))), say = [], far = (a, b, times, least) => a !== null && b !== null && a !== undefined && b !== undefined && Math.abs(a - b) > least && (a > b * times || b > a * times);
  if (far(mine.cutsPerMinute, ref.cutsPerMinute, 1.35, 3)) say.push(`The reference cuts ${ref.cutsPerMinute > mine.cutsPerMinute ? 'more' : 'less'} often.`); if (far(mine.effectsPerSecond, ref.effectsPerSecond, 1.4, 0.25)) say.push(`The reference has ${ref.effectsPerSecond > mine.effectsPerSecond ? 'more' : 'fewer'} sound effects.`);
  if (Math.abs(mine.camera.moving - ref.camera.moving) > 20) say.push(`The camera of the reference moves ${ref.camera.moving > mine.camera.moving ? 'more' : 'less'}.`); if (far(mine.caption?.height, ref.caption?.height, 1.2, 0.3)) say.push(`Captions of the reference are ${ref.caption.height > mine.caption.height ? 'bigger' : 'smaller'} (about ${Math.round((ref.caption.height / mine.caption.height) * 100)} % of yours).`);
  if (mine.musicUnderVoice !== null && ref.musicUnderVoice !== null && Math.abs(mine.musicUnderVoice - ref.musicUnderVoice) > 3) say.push(`Music in the reference is ${ref.musicUnderVoice < mine.musicUnderVoice ? 'louder' : 'quieter'} by about ${Math.round(Math.abs(mine.musicUnderVoice - ref.musicUnderVoice))} dB.`);
  return rows.map((x) => x.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd()).join('\n') + '\n\n' + (say.length ? say.join('\n') : 'No clear difference.');
}
