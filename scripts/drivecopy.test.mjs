// The small copy for Google Drive: under the size, same length, the full file untouched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { planCopy, smallCopy } from './lib/drivecopy.mjs';

test('size decides how sharp the copy is', () => {
  assert.deepEqual([planCopy(15, 7, 1080, 1920).width, planCopy(25, 7, 1080, 1920).width, planCopy(60, 7, 1080, 1920).width, planCopy(600, 7, 1920, 1080).height], [1080, 720, 540, 240]); assert.equal(planCopy(3600, 7, 1920, 1080), null); assert.equal(planCopy(10, 7, 540, 960).width, 540);
  for (const s of [5, 25, 60, 300]) { const p = planCopy(s, 7, 1080, 1920); assert.ok(((p.video + p.audio) * s) / 8 < 7e6); }
});
test('a noisy video comes out under the limit, the full one is not changed', { timeout: 60_000 }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-')), a = path.join(d, 'a.mp4'), b = path.join(d, 'b.mp4');
  try {
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30:d=4,noise=alls=40:allf=t', '-f', 'lavfi', '-i', 'sine=440:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-shortest', a]); const size = fs.statSync(a).size; assert.ok(size > 2e6);
    const r = smallCopy(a, b, 1); assert.ok(fs.statSync(b).size < 1e6 && fs.statSync(b).size > 0.4e6, String(r.bytes)); assert.equal(fs.statSync(a).size, size);
    const sec = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', b], { encoding: 'utf8' }).stdout); assert.ok(Math.abs(sec - 4) < 0.15); assert.throws(() => smallCopy(path.join(d, 'x.mp4'), b), /not a video/); assert.deepEqual(fs.readdirSync(d).sort(), ['a.mp4', 'b.mp4']);
    const cli = spawnSync(process.execPath, ['scripts/drive.mjs', a, a], { encoding: 'utf8' }); assert.equal(cli.status, 2); assert.match(cli.stderr, /never overwritten/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
