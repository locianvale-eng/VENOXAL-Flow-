import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';

process.env.VENOXAL_TAB_GONE_MS = '300';

test('a long export keeps the bridge waiting and sends its file in pieces', async () => {
  const { callBrowser, registerBridgeRoutes, takeUpload } = await import('./browserBridge');
  const app = express();
  app.use('/api/bridge', express.json({ limit: '1mb' }));
  registerBridgeRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bridge`;
  const json = (p: string, body: unknown) =>
    fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const pieces = [Buffer.alloc(3_000_000, 1), Buffer.alloc(3_000_000, 2), Buffer.from('end')]; // more than the JSON limit

  // a tab that works for longer than the time limit, telling so on the way
  const events = http.get(`${base}/events`, (res) => {
    res.on('data', async (d: Buffer) => {
      const m = /data: (.*)/.exec(d.toString());
      if (!m) return;
      const { requestId } = JSON.parse(m[1]);
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 200));
        await json('/progress', { requestId, percent: i * 25 });
      }
      let position = 0;
      for (const p of pieces) {
        const r = await fetch(`${base}/upload?id=${requestId}&position=${position}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: p });
        assert.equal(r.status, 200);
        position += p.length;
      }
      assert.equal((await fetch(`${base}/upload?id=${requestId}&position=5`, { method: 'POST', body: 'x' })).status, 500);
      await json('/result', { requestId, ok: true, data: { uploadId: requestId } });
    });
  });
  await new Promise((r) => setTimeout(r, 100));
  const out = path.join(os.tmpdir(), `vf-bridge-${process.pid}.bin`);
  try {
    const res = await callBrowser<{ uploadId: string }>('export_video', {}, 500);
    takeUpload(res.uploadId, out);
    assert.deepEqual(fs.readFileSync(out), Buffer.concat(pieces));
    assert.equal((await fetch(`${base}/upload?id=nobody&position=0`, { method: 'POST', body: 'x' })).status, 404);
  } finally {
    fs.rmSync(out, { force: true });
    events.destroy();
    server.closeAllConnections();
    server.close();
  }
});

test('a tab that closes in the middle of the work is reported soon', async () => {
  const { callBrowser, registerBridgeRoutes } = await import('./browserBridge');
  const app = express();
  registerBridgeRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const events = http.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bridge/events`, (res) => {
    res.on('data', (d: Buffer) => { if (d.toString().includes('data: ')) events.destroy(); });
    res.on('error', () => {});
  });
  events.on('error', () => {});
  await new Promise((r) => setTimeout(r, 100));
  const t0 = Date.now();
  await assert.rejects(callBrowser('export_video', {}, 60_000), /closed or crashed/);
  assert.ok(Date.now() - t0 < 5_000);
  server.closeAllConnections();
  server.close();
});
