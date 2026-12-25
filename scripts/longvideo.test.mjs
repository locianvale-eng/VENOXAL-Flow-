// The parts that make long videos work: speech in pieces, render parts, workers, sound effects.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { generateSpeech, splitForSpeech } from './lib/gemini.mjs';
import { mergeSfx, mixdown } from './lib/mixdown.mjs';
import { planParts, shareParts, workerCount } from './lib/segcache.mjs';

test('a long narration is read in pieces, in order, and waits when the free limit is hit', { timeout: 60_000 }, async () => {
  const text = Array.from({ length: 200 }, (_, i) => `Sentence number ${i} is about rivers.`).join(' '), parts = splitForSpeech(text);
  assert.ok(parts.length > 2 && parts.every((p) => p.length <= 2500)); assert.equal(parts.join(' '), text);
  const asked = [], waits = []; let refused = false;
  const f = async (_u, o) => {
    if (asked.length === 1 && !refused) { refused = true; return { ok: false, status: 429, json: async () => ({ error: { message: 'Please retry in 7.5s.' } }) }; }
    asked.push(JSON.parse(o.body).contents[0].parts[0].text);
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(48000, asked.length).toString('base64') } }] } }] }) };
  };
  const r = await generateSpeech({ text }, { f, env: { GEMINI_API_KEY: 'x' }, wait: async (ms) => waits.push(ms) });
  assert.deepEqual(asked, parts); assert.deepEqual(waits, [8000]); assert.equal(r.seconds, parts.length); assert.equal(r.data[44 + 48000], 2);
});

test('render parts cover every frame once, also for an hour', () => {
  const fps = 30, total = 3600 * fps, parts = planParts([[0, 7], [7, 3600]], fps, total);
  let at = 0; for (const [x, y] of parts) { assert.equal(x, at); assert.ok(y > x && y - x <= 7.5 * fps); at = y; }
  assert.equal(at, total);
  assert.equal(workerCount(1, 16e9, 1080 * 1920), 1); assert.ok(workerCount(16, 64e9, 1080 * 1920) >= workerCount(4, 16e9, 1080 * 1920)); assert.equal(workerCount(16, 1e9, 1080 * 1920), 1);
});

test('a short video is shared out too: every browser gets a part of it', () => {
  assert.deepEqual(shareParts([[0, 132]], 2, 30), [[0, 66], [66, 132]]); const p = shareParts([[0, 132], [132, 160]], 4, 30); let at = 0; for (const [a, b] of p) { assert.equal(a, at); assert.ok(b - a >= 28); at = b; } assert.equal(at, 160); assert.equal(p.length, 4);
  assert.deepEqual(shareParts([[0, 40]], 8, 30), [[0, 40]], 'pieces under a second cost more than they save'); assert.equal(shareParts([[0, 10], [10, 20], [20, 30]], 2, 30).length, 3);
});

test('hundreds of sound effects become one track, each at its own time', { timeout: 60_000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-sfx-')), beep = path.join(dir, 'b.wav'), out = path.join(dir, 'o.wav');
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=0.1', '-ac', '2', beep]);
    const at = Array.from({ length: 600 }, (_, i) => i * 0.2), entries = at.map((start) => ({ role: 'sfx', file: beep, start, volume: 0.5 }));
    mergeSfx(entries, 120, out);
    const b = fs.readFileSync(out), pcm = new Float32Array(b.buffer.slice(b.byteOffset + 44)), loud = (t) => { let m = 0; for (let i = Math.round(t * 48000) * 2, k = 0; k < 2000; k++) m = Math.max(m, Math.abs(pcm[i + k])); return m; };
    assert.equal(pcm.length, 120 * 48000 * 2); for (const t of [0, 29.8, 30, 60.2, 119.8]) { assert.ok(loud(t) > 0.02, `sound at ${t}`); assert.equal(loud(t + 0.12), 0); }
    mixdown({ entries: entries.slice(0, 20), duration: 4 }, path.join(dir, 'mix.wav'));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['b.wav', 'mix.wav', 'o.wav']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
