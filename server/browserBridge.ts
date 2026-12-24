/**
 * Bridge between the server (where Claude's MCP calls arrive) and the open
 * Venoxal Flow tab (where the project, media and renderer live).
 *
 *   browser  --GET  /api/bridge/events  (SSE)-->  receives commands
 *   browser  --POST /api/bridge/result        -->  returns each command's result
 *   browser  --POST /api/bridge/progress      -->  "still working", for long exports
 *   browser  --POST /api/bridge/upload        -->  a big finished file, in pieces
 *
 * Claude drives the most recently connected visible tab. When no tab is open,
 * the server opens a hidden one (server/headlessBrowser.ts) and drives that.
 */
import type { Express, Response } from 'express';
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { ensureHeadlessBrowser, isHeadlessEnabled, touchHeadless } from './headlessBrowser';

export type BridgeCommand =
  | 'get_timeline'
  | 'apply_edits'
  | 'undo'
  | 'redo'
  | 'capture_frame'
  | 'export_video'
  | 'get_project'
  | 'load_project'
  | 'contact_sheet'
  | 'audio_overview'
  | 'transcribe_audio'
  | 'auto_captions'
  | 'review_video'
  | 'import_media'
  | 'detect_beats'
  | 'beat_sync'
  | 'apply_template'
  | 'add_title'
  | 'style_text'
  | 'place_voiceover'
  | 'build_script_video'
  | 'add_scene'
  | 'auto_reframe'
  | 'thumbnail_candidates'
  | 'make_thumbnail'
  | 'clean_audio'
  | 'add_hook'
  | 'remove_hooks'
  | 'shorts_analyze'
  | 'apply_brand_kit'
  | 'remove_brand'
  | 'apply_translated_captions'
  | 'restore_captions';

interface Pending {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  /** start the time limit again: the tab said it is still working */
  extend: () => void;
  /** the tab doing the work, and when it last said something */
  client: Client;
  heard: number;
}

interface Client {
  res: Response;
  headless: boolean;
}

const TAB_GONE_MS = Number(process.env.VENOXAL_TAB_GONE_MS) || 20_000;
const clients: Client[] = [];
const pending = new Map<string, Pending>();
let connectWaiters: (() => void)[] = [];

export function isBrowserConnected(): boolean {
  return clients.length > 0;
}

/** The tab Claude drives: the newest visible tab, else the hidden one. */
function pickClient(): Client | undefined {
  for (let i = clients.length - 1; i >= 0; i--) if (!clients[i].headless) return clients[i];
  return clients[clients.length - 1];
}

function waitForClient(timeoutMs: number): Promise<void> {
  if (clients.length > 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      connectWaiters = connectWaiters.filter((w) => w !== done);
      reject(new Error('The hidden editor tab did not connect in time.'));
    }, timeoutMs);
    connectWaiters.push(done);
  });
}

async function getClient(): Promise<Client> {
  let client = pickClient();
  if (client) {
    if (client.headless) touchHeadless();
    return client;
  }
  if (!isHeadlessEnabled()) {
    throw new Error('No Venoxal Flow tab is open. Open the app in a browser (npm run dev, then http://localhost:3000) and try again.');
  }
  await ensureHeadlessBrowser();
  await waitForClient(60_000);
  touchHeadless();
  client = pickClient();
  if (!client) throw new Error('The hidden editor tab disconnected.');
  return client;
}

/** Where the pieces of a file sent by the tab are put together. */
const uploadPath = (id: string) => path.join(os.tmpdir(), `venoxal-upload-${id}`);

/** Moves a file the tab uploaded to its final place. */
export function takeUpload(id: string, target: string): void {
  const from = uploadPath(id);
  try {
    fs.renameSync(from, target);
  } catch {
    fs.copyFileSync(from, target); // the temp folder can be on another disk
    fs.rmSync(from, { force: true });
  }
}

/** Waits up to timeoutMs for the answer; every progress message from the tab starts that time again. */
export async function callBrowser<T = unknown>(command: BridgeCommand, args: unknown = {}, timeoutMs = 20_000): Promise<T> {
  const client = await getClient();
  const requestId = randomUUID();
  return new Promise<T>((resolve, reject) => {
    const expire = () => {
      pending.delete(requestId);
      fs.rm(uploadPath(requestId), { force: true }, () => {});
      reject(new Error(`The app did not answer "${command}" within ${Math.round(timeoutMs / 1000)}s.`));
    };
    const entry: Pending = {
      client,
      heard: Date.now(),
      resolve: resolve as (d: unknown) => void,
      reject,
      timer: setTimeout(expire, timeoutMs),
      extend: () => {
        entry.heard = Date.now();
        clearTimeout(entry.timer);
        entry.timer = setTimeout(expire, timeoutMs);
        if (client.headless) touchHeadless(); // the hidden tab must not close in the middle of a long export
      },
    };
    pending.set(requestId, entry);
    client.res.write(`data: ${JSON.stringify({ requestId, command, args })}\n\n`);
  });
}

export function registerBridgeRoutes(app: Express): void {
  app.get('/api/bridge/events', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    res.write(': connected\n\n');
    const client: Client = { res, headless: req.query.mode === 'headless' };
    clients.push(client);
    const waiters = connectWaiters;
    connectWaiters = [];
    waiters.forEach((w) => w());
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(ping);
      const i = clients.indexOf(client);
      if (i >= 0) clients.splice(i, 1);
      // A closed or crashed tab never answers: say so soon instead of at the time limit. A tab that only lost the
      // connection for a moment goes on working and is heard again.
      const gone = Date.now();
      setTimeout(() => {
        for (const [id, entry] of pending) {
          if (entry.client !== client || entry.heard > gone) continue;
          clearTimeout(entry.timer);
          pending.delete(id);
          fs.rm(uploadPath(id), { force: true }, () => {});
          entry.reject(new Error('The editor tab was closed or crashed before the work was done.'));
        }
      }, TAB_GONE_MS).unref();
    });
  });

  app.post('/api/bridge/result', (req, res) => {
    const { requestId, ok, data, error } = req.body ?? {};
    const entry = typeof requestId === 'string' ? pending.get(requestId) : undefined;
    if (!entry) {
      res.status(404).json({ error: 'Unknown or expired request.' });
      return;
    }
    pending.delete(requestId);
    clearTimeout(entry.timer);
    if (ok) entry.resolve(data);
    else entry.reject(new Error(typeof error === 'string' ? error : 'The app reported an error.'));
    res.json({ ok: true });
  });

  app.post('/api/bridge/progress', (req, res) => {
    pending.get(String(req.body?.requestId))?.extend();
    res.json({ ok: true });
  });

  app.post('/api/bridge/upload', async (req, res) => {
    const id = String(req.query.id);
    const position = Number(req.query.position);
    const entry = pending.get(id);
    if (!entry) {
      res.status(404).send('Unknown or expired request.');
      return;
    }
    try {
      const file = uploadPath(id);
      const have = position === 0 || !fs.existsSync(file) ? 0 : fs.statSync(file).size;
      if (have !== position) throw new Error(`Piece out of order: at ${position}, expected ${have}.`);
      await pipeline(req, fs.createWriteStream(file, { flags: position === 0 ? 'w' : 'a' }));
      entry.extend();
      res.json({ ok: true });
    } catch (err) {
      if (!res.headersSent) res.status(500).send(err instanceof Error ? err.message : String(err));
    }
  });

  app.get('/api/bridge/status', (_req, res) => {
    res.json({
      connectedTabs: clients.filter((c) => !c.headless).length,
      headlessTab: clients.some((c) => c.headless),
    });
  });
}
