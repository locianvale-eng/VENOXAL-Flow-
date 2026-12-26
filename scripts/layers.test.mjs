import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ly-')), at = (f) => path.join(dir, f), run = (...a) => { const r = spawnSync('node', a, { cwd: root, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const story = (x = {}) => { fs.writeFileSync(at('s.json'), JSON.stringify({ title: 't', aspect: '9:16', scenes: [{ use: 'background', background: 'waves', duration: 1.5, say: 'Five words are spoken here.' }], ...x })); const r = run('scripts/story.mjs', at('s.json'), at('j.json')); expect(r.code).toBe(0); };
const md5 = (what) => spawnSync('ffmpeg', ['-v', 'error', '-i', at('v.mp4'), '-map', `0:${what}`, '-c', 'copy', '-f', 'md5', '-'], { encoding: 'utf8' }).stdout.trim();

test('fix D1: --audio-only keeps the pictures bit for bit and changes the sound; --captions-only draws no scene again', () => {
  story(); expect(run('scripts/render.mjs', at('j.json'), at('v.mp4'), '--draft', '--cache').code).toBe(0); const v = md5('v'), a = md5('a'); expect(v).toMatch(/MD5=/);
  story({ sfx: { density: 'low', volume: 0.5 } }); const s = run('scripts/render.mjs', at('j.json'), at('v.mp4'), '--audio-only'); expect(s.out).toContain('same pictures'); expect(md5('v')).toBe(v); expect(md5('a')).not.toBe(a);
  story({ captions: { color: '#ff0000' } }); const no = run('scripts/render.mjs', at('j.json'), at('v.mp4'), '--audio-only'); expect(no.code).toBe(1); expect(no.out).toContain('captions of the job have changed'); expect(md5('v')).toBe(v);
  const c = run('scripts/render.mjs', at('j.json'), at('v.mp4'), '--draft', '--captions-only'); expect(c.out).toContain('0 parts drawn'); expect(c.code).toBe(0); expect(md5('v')).not.toBe(v);
  expect(Number(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', at('v.mp4')], { encoding: 'utf8' }).stdout)).toBe(23);
}, 120000);

test('the text layer goes on after a browser that stops: every frame comes once, in order', async () => {
  const { steadyRange } = await import('./lib/renderer.mjs'), got = [], opened = []; let bad = [7, 23];
  const open = async (fresh) => { opened.push(fresh); return { close: async () => {}, range: async (a, b, o, take) => { for (let i = a; i < b; i++) { if (i === bad[0]) { bad.shift(); throw new Error('TypeError: Failed to fetch'); } await take([i]); } } }; };
  await steadyRange({ open, total: 40, options: {}, step: 10, write: async ([i], n) => { expect(i).toBe(n); got.push(i); } }); expect(got).toEqual(Array.from({ length: 40 }, (_, i) => i)); expect(opened).toEqual([false, true, true]);
  bad = Array(9).fill(3); await expect(steadyRange({ open, total: 5, options: {}, write: async () => {} })).rejects.toThrow('Failed to fetch');
});
test('a frame that is sent twice is written once', async () => {
  const { serve } = await import('./lib/renderer.mjs'), got = [], s = serve(new Map(), new Map([['a', async (p) => { got.push(Buffer.concat(p).toString()); }]])); await new Promise((r) => (s.listening ? r() : s.once('listening', r)));
  const send = (n, body) => fetch(`http://127.0.0.1:${s.address().port}/__frame/a?n=${n}`, { method: 'POST', body }).then((r) => r.status);
  expect([await send(0, 'x'), await send(0, 'x'), await send(1, 'y')]).toEqual([200, 200, 200]); expect(got).toEqual(['x', 'y']); s.close(); s.closeAllConnections?.();
});
