// The parts that make long videos work: speech in pieces, render parts, workers, sound effects.
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSpeech, splitForSpeech } from './lib/gemini.mjs';
import { planParts, workerCount } from './lib/segcache.mjs';

test('a long narration is read in pieces, in order, and waits when the free limit is hit', async () => {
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
