import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { isLocalRequest } from './localOnly';
import { listExports, renderExportsPage } from './exportsPage';
import { PROJECTS_DIR, resolveProjectPath } from './projectFileTools';

const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({
  socket: { remoteAddress },
  headers: { host: 'localhost:3000', ...headers },
});

test('isLocalRequest allows plain requests from this computer', () => {
  assert.equal(isLocalRequest(req('127.0.0.1')), true);
  assert.equal(isLocalRequest(req('::1', { host: '[::1]:3000' })), true);
  assert.equal(isLocalRequest(req('::ffff:127.0.0.1', { host: '127.0.0.1:3000' })), true);
});

test('isLocalRequest refuses the phone link, the network and look-alike hosts', () => {
  assert.equal(isLocalRequest(req('192.168.1.20')), false);
  assert.equal(isLocalRequest(req('127.0.0.1', { 'cf-connecting-ip': '1.2.3.4' })), false);
  assert.equal(isLocalRequest(req('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' })), false);
  assert.equal(isLocalRequest(req('127.0.0.1', { host: 'abc.trycloudflare.com' })), false);
  assert.equal(isLocalRequest(req('127.0.0.1', { host: 'localhost.evil.com' })), false);
});

test('resolveProjectPath puts bare names in the projects folder as .json', () => {
  assert.equal(resolveProjectPath('teaser'), path.join(PROJECTS_DIR, 'teaser.json'));
  assert.equal(resolveProjectPath('my reel.json'), path.join(PROJECTS_DIR, 'my_reel.json'));
  const abs = path.join(os.tmpdir(), 'x', 'p.json');
  assert.equal(resolveProjectPath(abs), abs);
  assert.throws(() => resolveProjectPath('  '));
});

test('listExports lists only videos, newest first, and the page escapes names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-exports-'));
  fs.writeFileSync(path.join(dir, 'old.mp4'), 'a');
  fs.utimesSync(path.join(dir, 'old.mp4'), new Date(1000), new Date(1000));
  fs.writeFileSync(path.join(dir, '<b>new.gif'), 'bb');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const list = listExports(dir);
  assert.deepEqual(list.map((e) => e.name), ['<b>new.gif', 'old.mp4']);
  const html = renderExportsPage(list);
  assert.ok(html.includes('&lt;b&gt;new.gif'));
  assert.ok(!html.includes('<b>new.gif'));
  assert.ok(html.includes('/exports/files/%3Cb%3Enew.gif'));
  assert.deepEqual(listExports(path.join(dir, 'missing')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
