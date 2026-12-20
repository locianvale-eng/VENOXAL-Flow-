import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { newSeriesStyle } from '../src/engine/series/seriesStyle';

test('series files: write, read by name or slug, list newest first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-series-'));
  process.env.VENOXAL_SERIES_DIR = dir;
  const { listSeries, readSeries, writeSeries, seriesFile } = await import('./seriesTools');
  assert.deepEqual(listSeries(), []);
  assert.throws(() => readSeries('Nope'), /Save one with save_series/);
  writeSeries(newSeriesStyle({ name: 'Daily AI Tips' }, new Date('2026-12-01T00:00:00Z')));
  writeSeries(newSeriesStyle({ name: 'Gym Facts' }, new Date('2026-12-05T00:00:00Z')));
  assert.equal(seriesFile('Daily AI Tips'), path.join(dir, 'daily-ai-tips.json'));
  assert.equal(readSeries('daily-ai-tips').name, 'Daily AI Tips');
  assert.equal(readSeries('Daily AI Tips').slug, 'daily-ai-tips');
  assert.deepEqual(listSeries().map((s) => s.name), ['Gym Facts', 'Daily AI Tips']);
  assert.throws(() => readSeries('Other'), /Saved series: Gym Facts, Daily AI Tips/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('parseAnalysis expands the compact transcript', async () => {
  const { parseAnalysis } = await import('./shortsTools');
  const a = parseAnalysis({ projectId: 'p', durationSec: 10, words: [[0, 0.4, 'Hi'], [0.5, 0.9, 'there.']], energy: [[0, -20], [1, -18]], model: 'onnx-community/whisper-base' });
  assert.deepEqual(a.words[1], { start: 0.5, end: 0.9, text: 'there.' });
  assert.deepEqual(a.energy[0], { time: 0, rmsDb: -20 });
});
