import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { saveThumbnails, slugify } from './visionTools';

test('slugify makes a short, safe file name part', () => {
  assert.equal(slugify('I TRIED This for 30 Days!!'), 'i-tried-this-for-30-days');
  assert.equal(slugify('../../etc/passwd'), 'etcpasswd');
  assert.equal(slugify('नमस्ते'), 'thumbnail');
  assert.ok(slugify('a'.repeat(100)).length <= 40);
});

test('saveThumbnails writes one PNG per size into the export folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-'));
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
  const paths = saveThumbnails(dir, 'Hello World', [
    { size: 'youtube', base64: png },
    { size: '../vertical', base64: png },
  ], 123);
  assert.deepEqual(
    paths.map((p) => path.basename(p)),
    ['123_thumbnail_hello-world_youtube.png', '123_thumbnail_hello-world_vertical.png']
  );
  for (const p of paths) {
    assert.equal(path.dirname(p), dir);
    assert.deepEqual([...fs.readFileSync(p)], [0x89, 0x50, 0x4e, 0x47]);
  }
});
