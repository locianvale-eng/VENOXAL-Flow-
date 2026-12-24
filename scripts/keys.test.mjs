import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadKeys, parseKeyList } from './lib/keys.mjs';

const folder = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-keys-'));
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t);
  return dir;
};

test('a key list is read, comments and unknown names are skipped', () => {
  assert.deepEqual(parseKeyList('\\# my keys: name=key\n# x=y\npixabay=abc-1  \nGEMINI_API_KEY="AQ.z_9"\nother=1\n'), { pixabay: 'abc-1', gemini: 'AQ.z_9' });
});

test('env wins, then a single file, then the list; the placeholder of .env.example does not count', () => {
  const dir = folder({ 'venoxal_keys.txt': 'pixabay=list\nnasa=list\ngemini=list\npexels=list', nasa: 'single\n' });
  const env = { VENOXAL_KEYS_DIR: dir, PIXABAY_API_KEY: 'env', GEMINI_API_KEY: 'MY_GEMINI_API_KEY', PEXELS_API_KEY: '' };
  const where = loadKeys(env);
  assert.deepEqual([env.PIXABAY_API_KEY, env.NASA_API_KEY, env.GEMINI_API_KEY, env.PEXELS_API_KEY], ['env', 'single', 'list', 'list']);
  assert.deepEqual([where.pixabay, where.nasa, where.gemini, where.sketchfab], ['env', 'file', 'file', null]);
  fs.rmSync(dir, { recursive: true });
});
