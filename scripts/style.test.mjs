// D4 + D5: a video with known cuts, zoom, hits and music level is measured, and the risky frames of it are the right ones
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { measureStyle, styleTable } from './lib/styleCheck.mjs';
import { risky, riskyMoments } from './lib/risky.mjs';
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-style-')), ff = (...a) => { const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
/** four shots of 2 s: cloud pictures, still or with a zoom of 12 % a second; a "voice" that pauses, music `music` dB under it, one deep hit every `every` s */
function clip(name, { zoom, music, every }) {
  const f = path.join(d, name); for (let i = 0; i < 4; i++) ff('-f', 'lavfi', '-i', `nullsrc=s=432x768,geq=lum='${40 + i * 45}+50*sin((X+${i * 90})/${17 + i * 6})*cos(Y/${23 + i * 5})+25*sin((X+Y)/${40 + i})':cb=${100 + i * 20}:cr=${150 - i * 15}`, '-frames:v', '1', path.join(d, `${name}${i}.png`));
  const vf = [0, 1, 2, 3].map((i) => `[${i}:v]scale=864:1536,zoompan=z='1+${zoom}*on/30':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=60:s=270x480:fps=30[v${i}]`).join(';') + ';[v0][v1][v2][v3]concat=n=4[v]';
  const snd = `aevalsrc='0.25*sin(2*PI*700*t)*min(1,max(0,min(mod(t,1),0.7-mod(t,1))*20))+${(0.25 * 10 ** (-music / 20)).toFixed(5)}*sin(2*PI*1000*t)+0.35*sin(2*PI*60*t)*exp(-14*mod(t,${every}))':s=48000:d=8`;
  ff(...[0, 1, 2, 3].flatMap((i) => ['-i', path.join(d, `${name}${i}.png`)]), '-f', 'lavfi', '-i', snd, '-filter_complex', vf, '-map', '[v]', '-map', '4:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', f); return f;
}
test('style: cuts, camera moves, hits and music level come out as they were made', async () => {
  const [a, b] = [clip('a.mp4', { zoom: 0, music: 24, every: 2 }), clip('b.mp4', { zoom: 0.12, music: 12, every: 0.5 })], [x, y] = await Promise.all([measureStyle(a), measureStyle(b)]);
  expect(x.cutsPerMinute).toBeCloseTo(22.5, 0); expect(y.cutsPerMinute).toBeCloseTo(22.5, 0); expect(x.camera.moving).toBeLessThan(10); expect(y.camera.zoomIn).toBeGreaterThan(70); expect(y.camera.pan).toBeLessThan(15);
  expect(x.effectsPerSecond).toBeLessThan(0.8); expect(y.effectsPerSecond).toBeGreaterThan(1.5); expect(x.musicUnderVoice - y.musicUnderVoice).toBeGreaterThan(5);
  const t = styleTable(x, y); expect(t).toContain('The camera of the reference moves more.'); expect(t).toContain('more sound effects'); expect(t).toMatch(/Music in the reference is louder/);
  const out = path.join(d, 'r.jpg'), list = await risky(b, { out }); expect(fs.existsSync(out)).toBe(true); for (const c of [2, 4, 6]) expect(list.some((m) => m.why === 'after cut' && Math.abs(m.t - c) < 0.05)).toBe(true); expect(list[0].why).toBe('first frame');
}, 60000);
test('risky: the first frame of a label, a label near the edge and the fastest move are picked', () => {
  const all = Array.from({ length: 300 }, (_, i) => (i > 190 && i < 200 ? 20 : 0.4)), one = all.map(() => 1), box = (x) => ({ text: 'Peak', x, y: 0.5, w: 0.2, h: 0.05 });
  const list = riskyMoments({ cuts: [3], all, one, fps: 30, duration: 10, frames: [{ t: 0, texts: [] }, { t: 1, texts: [box(0.3)] }, { t: 2, texts: [box(0.01)] }] });
  const at = (why) => list.filter((m) => m.why === why).map((m) => m.t); expect(at('new label')).toEqual([1]); expect(at('label near edge')).toEqual([2]); expect(at('after cut')).toEqual([3]); expect(at('fast move').some((t) => t > 6.3 && t < 6.7)).toBe(true);
});
