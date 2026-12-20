import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { listMediaFiles, resolveMediaPath, serveMediaFile } from './mediaFiles';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-media-'));
fs.writeFileSync(path.join(dir, 'clip.mp4'), 'x');
fs.writeFileSync(path.join(dir, 'song.MP3'), 'x');
fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
fs.mkdirSync(path.join(dir, 'sub'));
fs.writeFileSync(path.join(dir, 'sub', 'photo.jpg'), 'x');

test('resolveMediaPath accepts media files and explains what is wrong otherwise', () => {
  const m = resolveMediaPath(path.join(dir, 'song.MP3'));
  assert.equal(m.kind, 'audio');
  assert.equal(m.mimeType, 'audio/mpeg');
  assert.throws(() => resolveMediaPath(path.join(dir, 'notes.txt')), /not a supported media file/);
  assert.throws(() => resolveMediaPath(path.join(dir, 'missing.mp4')), /File not found/);
  assert.throws(() => resolveMediaPath(path.join(dir, 'sub')), /Not a file/);
});

test('listMediaFiles skips non-media files and only goes into subfolders when asked', () => {
  assert.deepEqual(listMediaFiles(dir).map((f) => f.name).sort(), ['clip.mp4', 'song.MP3']);
  assert.ok(listMediaFiles(dir, true).some((f) => f.name === 'photo.jpg'));
});

test('VENOXAL_MEDIA_ROOT keeps imports inside one folder', () => {
  process.env.VENOXAL_MEDIA_ROOT = path.join(dir, 'sub');
  try {
    assert.throws(() => resolveMediaPath(path.join(dir, 'clip.mp4')), /outside VENOXAL_MEDIA_ROOT/);
    assert.equal(resolveMediaPath(path.join(dir, 'sub', 'photo.jpg')).kind, 'image');
  } finally {
    delete process.env.VENOXAL_MEDIA_ROOT;
  }
});

test('serveMediaFile hands out a different same-origin link each time', () => {
  const m = resolveMediaPath(path.join(dir, 'clip.mp4'));
  const a = serveMediaFile(m);
  assert.match(a, /^\/api\/bridge\/media\/[0-9a-f-]+\/clip\.mp4$/);
  assert.notEqual(a, serveMediaFile(m));
});
