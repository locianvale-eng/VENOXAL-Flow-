// Imported clips: every output frame must show the source frame that belongs there (no frame twice, none missing).
// The test clips carry their own frame number as ten black/white bars, which are read back from the drawn pixels.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { openJob } from './lib/renderer.mjs';
import { buildRemap } from './lib/remap.mjs';

const W = 180, H = 320, BITS = 10;
let dir; const files = {};
/** a clip whose frame n shows n in binary */
function numberedClip(out, rate, frames, extra = []) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${rate}`, '-frames:v', String(frames), '-vf', `geq=lum='if(mod(floor(N/pow(2,floor(X*${BITS}/W))),2),235,16)':cb=128:cr=128`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', ...extra, out]);
}
const RATES = { 24: '24', 25: '25', 29.97: '30000/1001', 30: '30', 60: '60' };
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-frames-')); for (const [k, r] of Object.entries(RATES)) { files[k] = path.join(dir, `${k}.mp4`); numberedClip(files[k], r, Math.round(Number(k) * 3)); } });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** source frame number seen in each output frame; clips: [{file, dur, ...clip fields}] one after the other */
async function shown(clips, fps = 30) {
  let at = 0; const assets = {}, list = [];
  clips.forEach((c, i) => { const { file, dur, ...f } = c; assets[`a${i}`] = { kind: 'video', src: file, duration: 3 }; list.push({ id: `c${i}`, kind: 'video', trackId: 'v', assetId: `a${i}`, name: `c${i}`, startTime: at, duration: dur, sourceDuration: 3, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', ...f }); at += dur; });
  const base = JSON.parse(fs.readFileSync(new URL('../examples/shrine.job.json', import.meta.url), 'utf8')).project;
  const job = { project: { ...base, duration: at, adjustments: undefined, effects: undefined, filterIntensity: 0, exportSettings: { ...base.exportSettings, aspectRatio: '9:16', resolution: '1080p', frameRate: fps }, tracks: [{ id: 'v', type: 'video', name: 'v', visible: true, muted: false, locked: false, clips: list }] }, assets };
  const r = await openJob(job, { scale: 1 / 6 }), out = [];
  try {
    const w = await r.worker(false); let last;
    await w.range(0, Math.round(at * fps), { fps, blur: 0, loop: 0, fullDuration: at }, (chunks) => {
      if (chunks.length) last = Buffer.concat(chunks);
      let n = 0; for (let b = 0; b < BITS; b++) if (last[4 * (Math.floor(r.info.height / 2) * r.info.width + Math.floor((b + 0.5) * r.info.width / BITS))] > 128) n |= 1 << b;
      out.push(n);
    });
  } finally { await r.close(); }
  return out;
}
const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));

test('speed 1, clip and video at the same frame rate: output frame n = source frame n', { timeout: 120_000 }, async () => {
  for (const [k, fps] of [['30', 30], ['29.97', 30], ['24', 24], ['25', 25], ['60', 60]]) assert.deepEqual(await shown([{ file: files[k], dur: 3 }], fps), seq(3 * fps), `${k} fps in ${fps} fps`);
});
test('24, 25 and 60 fps clips in a 30 fps video: only the repeats the frame rates ask for', { timeout: 120_000 }, async () => {
  for (const [k, repeats] of [['24', 18], ['25', 15], ['60', 0]]) {
    const got = await shown([{ file: files[k], dur: 3 }]), steps = got.slice(1).map((v, i) => v - got[i]);
    assert.equal(steps.filter((s) => s === 0).length, repeats, `${k}: ${got}`);
    assert.ok(steps.every((s) => s === (k === '60' ? 2 : s ? 1 : 0)), `${k}: ${got}`); assert.ok(got.at(-1) >= Number(k) * 3 - 2);
  }
});
test('trimmed, faster, slower, reversed, frozen and looping clips', { timeout: 120_000 }, async () => {
  const f = files[30], step = 1 / 30;
  const got = await shown([
    { file: f, dur: 1, mediaOffset: 1.2 }, { file: f, dur: 1, mediaOffset: 1 / 60 }, { file: f, dur: 1, speed: 2 }, { file: f, dur: 1, speed: 0.5 },
    { file: f, dur: 3, remap: buildRemap({ dur: 3, reverse: true, step }) }, { file: f, dur: 2, remap: buildRemap({ dur: 2, freeze: { at: 0.5, dur: 1 }, step }) }, { file: f, dur: 4 },
  ]), part = (a, n) => got.slice(a * 30, a * 30 + n);
  assert.deepEqual(part(0, 30), seq(30, (i) => 36 + i), 'trimmed'); { const p = part(1, 30); assert.deepEqual(p, seq(30, (i) => p[0] + i), 'half a frame in'); }
  assert.deepEqual(part(2, 30), seq(30, (i) => 2 * i), 'speed 2'); assert.deepEqual(part(3, 30), seq(30, (i) => i >> 1), 'speed 0.5');
  assert.deepEqual(part(4, 90), seq(90, (i) => 89 - i), 'reverse'); assert.deepEqual(part(7, 60), seq(60, (i) => (i < 15 ? i : i < 45 ? 15 : i - 30)), 'freeze');
  assert.deepEqual(part(9, 120), seq(120, (i) => i % 90), 'loop');
});
