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
