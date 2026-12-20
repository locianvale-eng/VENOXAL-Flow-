/**
 * Bridge between the server (where Claude's MCP calls arrive) and the open
 * Venoxal Flow tab (where the project, media and renderer live).
 *
 *   browser  --GET  /api/bridge/events  (SSE)-->  receives commands
 *   browser  --POST /api/bridge/result        -->  returns each command's result
 *
 * The most recently connected tab is the one Claude drives.
 */
import type { Express, Response } from 'express';
import { randomUUID } from 'crypto';

export type BridgeCommand =
  | 'get_timeline'
  | 'apply_edits'
  | 'undo'
  | 'redo'
  | 'capture_frame'
  | 'export_video'
  | 'contact_sheet'
  | 'audio_overview'
  | 'transcribe_audio'
  | 'auto_captions'
  | 'review_video'
  | 'import_media'
  | 'detect_beats'
  | 'beat_sync'
  | 'apply_template';

interface Pending {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const clients: Response[] = [];
const pending = new Map<string, Pending>();

export function isBrowserConnected(): boolean {
  return clients.length > 0;
}

export function callBrowser<T = unknown>(command: BridgeCommand, args: unknown = {}, timeoutMs = 20_000): Promise<T> {
  const client = clients[clients.length - 1];
  if (!client) {
    return Promise.reject(
      new Error('No Venoxal Flow tab is open. Open the app in a browser (npm run dev, then http://localhost:3000) and try again.')
    );
  }
  const requestId = randomUUID();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`The app did not answer "${command}" within ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    pending.set(requestId, { resolve: resolve as (d: unknown) => void, reject, timer });
    client.write(`data: ${JSON.stringify({ requestId, command, args })}\n\n`);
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
    clients.push(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(ping);
      const i = clients.indexOf(res);
      if (i >= 0) clients.splice(i, 1);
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

  app.get('/api/bridge/status', (_req, res) => {
    res.json({ connectedTabs: clients.length });
  });
}
