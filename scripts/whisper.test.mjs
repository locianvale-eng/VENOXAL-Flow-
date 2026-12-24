import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scriptOnAsr, sentencesFromWords } from './lib/sync.mjs';
import { transcribeWords, explainWhisperError } from './lib/whisper.mjs';

const asr = (s) => s.split(' ').map((text, i) => ({ text, start: i, end: i + 0.8 }));
test('A4: the script keeps its spelling and gets the real word times', () => {
  const r = scriptOnAsr('Kyiv is the capital of Ukraine.', asr('Kiev is the capital of Ukraine'));
  expect(r.words.map((w) => w.text).join(' ')).toBe('Kyiv is the capital of Ukraine.');
  expect(r.words[0]).toEqual({ text: 'Kyiv', start: 0, end: 0.8 });
  expect(r.words[5].start).toBe(5);
  expect(r.diffs).toEqual([{ script: 'Kyiv', heard: 'Kiev', at: 0 }]);
});
test('A4: numbers spoken as words, missing and extra words stay in time', () => {
  const r = scriptOnAsr('In 1950 China was far ahead', asr('In nineteen fifty um China was ahead'));
  expect(r.words.map((w) => w.text)).toEqual(['In', '1950', 'China', 'was', 'far', 'ahead']);
  expect(r.words[1].start).toBe(1); expect(r.words[2].start).toBe(4); expect(r.words[5].start).toBe(6);
  for (let i = 1; i < r.words.length; i++) expect(r.words[i].start).toBeGreaterThanOrEqual(r.words[i - 1].end - 1e-6);
  expect(r.diffs.some((d) => d.script === '1950' && d.heard.startsWith('nineteen'))).toBe(true);
  expect(r.diffs.some((d) => d.script === 'far' && d.heard === '')).toBe(true);
});
test('A4: sentences start and end on their own words', () => {
  const { words } = scriptOnAsr('One two. Three four five.', asr('one two three four five'));
  expect(sentencesFromWords(['One two.', 'Three four five.'], words)).toEqual([{ text: 'One two.', start: 0, end: 1.8 }, { text: 'Three four five.', start: 2, end: 4.8 }]);
});
test('A4: a crash in whisper is shown with the way to fix it, never swallowed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-')), py = path.join(dir, 'py');
  fs.writeFileSync(py, `#!/bin/sh\necho "TypeError: open() got an unexpected keyword argument 'metadata_errors'" >&2\nexit 1\n`, { mode: 0o755 });
  expect(() => transcribeWords('a.wav', path.join(dir, 'o.json'), { python: py })).toThrow(/PyAV.*setup-whisper/);
  expect(() => transcribeWords('a.wav', path.join(dir, 'o.json'), { python: path.join(dir, 'missing') })).toThrow(/not installed/);
  expect(explainWhisperError('httpx.ProxyError: 403')).toMatch(/huggingface/);
});
