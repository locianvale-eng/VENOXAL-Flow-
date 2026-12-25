import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cutOut, cutoutProblems, freeMemoryMB, FULL_NEEDS_MB, MODELS } from './lib/cutout.mjs';
import { hasVision, visionError } from './lib/vision.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-')), there = hasVision();
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 }); if (r.status) throw new Error(String(r.stderr)); return r.stdout; };
const rgba = (f) => ff('-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-');

test('wrong "cutout" fields are named', () => {
  const ok = () => true;
  expect(cutoutProblems([{ src: 'a.jpg', behind: 'HELLO' }], 'Scene 1', ok)).toEqual([]);
  expect(cutoutProblems([{ src: 'a.jpg', colour: 1 }], 'Scene 1', ok)[0]).toContain('colour');
  expect(cutoutProblems([{ h: 5 }], 'Scene 1', ok).length).toBeGreaterThan(0);
  expect(cutoutProblems([{ src: 'a.jpg', anim: 'spin' }], 'Scene 1', ok).length).toBeGreaterThan(0);
  expect(cutoutProblems([{ src: 'nowhere.jpg' }], 'Scene 1', () => false)[0]).toContain('nowhere.jpg');
});
test('every model names a licence and a checksum', () => { for (const m of Object.values(MODELS)) { expect(m.licence).toBeTruthy(); expect(m.sha).toMatch(/^[0-9a-f]{64}$/); } });
test('a killed process says that the memory ran out, never "no output"', () => {
  const killed = spawnSync('sh', ['-c', 'kill -9 $$']), e = visionError('cutout.py', killed, '\nundefined'); expect(e.outOfMemory).toBe(true); expect(e.message).toContain('memory');
  const quiet = visionError('cutout.py', { status: 4 }, '\nundefined'); expect(quiet.outOfMemory).toBeUndefined(); expect(quiet.message).toContain('code 4'); expect(visionError('track.py', { status: 1 }, 'Traceback\nValueError: x').message).toContain('ValueError: x');
});
test('free memory can be read and set', () => { expect(freeMemoryMB({})).toBeGreaterThan(50); expect(freeMemoryMB({ VENOXAL_FREE_MB: '7000' })).toBe(7000); expect(7168).toBeLessThan(FULL_NEEDS_MB); });
test.skipIf(!there || !fs.existsSync(path.join(os.homedir(), '.venoxal/models/u2net.onnx')))('with 7 GB free the light model is taken, and named', () => {
  const f = path.join(dir, 'ball.png'), said = []; ff('-f', 'lavfi', '-i', "nullsrc=s=900x600,format=rgb24,geq=r='if(lt(hypot(X-450,Y-300),170),230,70+X/20)':g='if(lt(hypot(X-450,Y-300),170),90,90+Y/20)':b='if(lt(hypot(X-450,Y-300),170),30,110)'", '-frames:v', '1', f);
  const old = process.env.VENOXAL_FREE_MB; process.env.VENOXAL_FREE_MB = '7000'; let k; try { k = cutOut(f, { what: 'thing' }, (s) => said.push(s)); } finally { if (old === undefined) delete process.env.VENOXAL_FREE_MB; else process.env.VENOXAL_FREE_MB = old; }
  expect(k.how).toContain('U2-Net'); expect(said.join(' ')).toContain('U2-Net (Apache-2.0)'); expect(Math.abs(k.w - 340)).toBeLessThan(40);
}, 60000);
test.skipIf(!there)('green screen: the thing stays, the screen goes, no green rim, the same in every frame', () => {
  const f = path.join(dir, 'g.mp4');   // an orange ball that moves in front of an unevenly lit green wall
  ff('-f', 'lavfi', '-i', "nullsrc=s=480x360:r=25:d=0.6,format=rgb24,geq=r='if(lt(hypot(X-200-40*T,Y-180),80),230,20)':g='if(lt(hypot(X-200-40*T,Y-180),80),120,170+X/12)':b='if(lt(hypot(X-200-40*T,Y-180),80),40,40)'", '-pix_fmt', 'yuv420p', '-crf', '12', f);
  const k = cutOut(f, { what: 'green' }, () => {}); expect(k.files.length).toBe(15);
  for (const i of [0, 14]) { const d = rgba(k.files[i]); let area = 0, rim = 0; for (let p = 0; p < d.length; p += 4) { area += d[p + 3] / 255; if (d[p + 3] > 25 && d[p + 1] > d[p] * 0.95) rim++; } expect(Math.abs(area / (Math.PI * 80 * 80) - 1)).toBeLessThan(0.03); expect(rim).toBeLessThan(12); }
}, 60000);
