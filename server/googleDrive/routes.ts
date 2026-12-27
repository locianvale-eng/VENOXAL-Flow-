import crypto from 'crypto';
import { spawn } from 'child_process';
import type { Express } from 'express';
import express from 'express';
import { localOnly } from '../localOnly';
import {
  accessToken,
  DRIVE_API,
  DRIVE_UPLOAD,
  driveDir,
  findClientFile,
  finishLogin,
  forgetToken,
  readClient,
  readToken,
  startLogin,
} from './auth';

let appOrigin = `http://127.0.0.1:${Number(process.env.PORT) || 3000}`;

export function setGoogleDriveAppPort(port: number): void {
  appOrigin = `http://127.0.0.1:${port}`;
}

function openInBrowser(url: string): boolean {
  try {
    const [command, args] = process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

async function driveFetch(path: string, token: string, init: RequestInit = {}, fetcher = fetch): Promise<Response> {
  return fetcher(path, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

async function ensureFolder(token: string): Promise<string> {
  const query = new URLSearchParams({
    q: "name='Venoxal Flow Backups' and mimeType='application/vnd.google-apps.folder' and trashed=false",
    fields: 'files(id,name)',
    pageSize: '1',
  });
  const found = await driveFetch(`${DRIVE_API}/files?${query}`, token);
  const result = await found.json() as { files?: { id: string }[] };
  if (!found.ok) throw new Error(`Google Drive folder lookup failed: ${result && JSON.stringify(result)}`);
  if (result.files?.[0]) return result.files[0].id;

  const created = await driveFetch(`${DRIVE_API}/files`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Venoxal Flow Backups',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const folder = await created.json() as { id?: string; error?: unknown };
  if (!created.ok || !folder.id) throw new Error(`Google Drive folder could not be created: ${JSON.stringify(folder.error ?? folder)}`);
  return folder.id;
}

async function listBackups(token: string): Promise<Array<{ id: string; name: string; size: number; modifiedTime: string }>> {
  const folderId = await ensureFolder(token);
  const query = new URLSearchParams({
    q: `'${folderId}' in parents and name contains '.venoxal.zip' and trashed=false`,
    fields: 'files(id,name,size,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
  });
  const response = await driveFetch(`${DRIVE_API}/files?${query}`, token);
  const result = await response.json() as { files?: Array<{ id: string; name: string; size?: string; modifiedTime: string }> };
  if (!response.ok) throw new Error(`Google Drive backups could not be listed: ${JSON.stringify(result)}`);
  return (result.files ?? []).map((file) => ({
    id: file.id,
    name: file.name,
    size: Number(file.size || 0),
    modifiedTime: file.modifiedTime,
  }));
}

export function registerGoogleDriveRoutes(app: Express): void {
  app.use('/api/drive', localOnly);

  app.get('/api/drive/status', (_req, res) => {
    const clientFile = findClientFile();
    let clientProblem: string | undefined;
    try { readClient(); } catch (error) { clientProblem = error instanceof Error ? error.message : String(error); }
    const token = readToken();
    res.json({
      configured: Boolean(clientFile && !clientProblem),
      connected: Boolean(token),
      clientFile: clientFile ?? undefined,
      folder: driveDir(),
      next: !clientFile
        ? 'Add a Google Cloud Desktop app OAuth JSON to .venoxal-youtube/ or .venoxal-drive/, then connect Google Drive.'
        : clientProblem
          ? clientProblem
          : !token
            ? 'Connect Google Drive and approve backup-folder access.'
            : 'Google Drive is ready for .venoxal.zip project backups.',
    });
  });

  app.post('/api/drive/connect', (_req, res) => {
    try {
      const client = readClient();
      if (!client) return res.status(400).json({ error: 'Google OAuth client JSON is missing. Put it in .venoxal-youtube/ or .venoxal-drive/' });
      const login = startLogin(client, appOrigin);
      const opened = openInBrowser(login.url);
      res.json({ opened, signInUrl: login.url });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get('/api/drive/callback', async (req, res) => {
    const page = (title: string, body: string) => res.type('html').send(
      `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;background:#0f1115;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:520px;text-align:center"><h2>${title}</h2><p>${body}</p></div></body>`
    );
    if (req.query.error) return page('Google Drive not connected', `Google said: ${String(req.query.error)}.`);
    try {
      await finishLogin(String(req.query.state ?? ''), String(req.query.code ?? ''));
      page('Google Drive connected ✓', 'You can close this tab. Venoxal will use only files it creates in "Venoxal Flow Backups".');
    } catch (error) {
      res.status(400);
      page('Google Drive not connected', error instanceof Error ? error.message : String(error));
    }
  });

  app.post('/api/drive/disconnect', (_req, res) => {
    res.json({ disconnected: forgetToken() });
  });

  app.get('/api/drive/files', async (_req, res) => {
    try {
      const token = await accessToken();
      res.json({ files: await listBackups(token) });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post('/api/drive/cleanup', async (req, res) => {
    try {
      const keep = Number(req.query.keep);
      if (![5, 10, 20, 50].includes(keep)) {
        return res.status(400).json({ error: 'Retention count must be 5, 10, 20 or 50.' });
      }
      const token = await accessToken();
      const backups = await listBackups(token);
      const oldest = backups.slice(keep);
      for (const backup of oldest) {
        const response = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(backup.id)}`, token, { method: 'DELETE' });
        if (!response.ok) throw new Error(`Could not delete old backup "${backup.name}".`);
      }
      res.json({ deleted: oldest.length, kept: backups.length - oldest.length });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.put('/api/drive/backup', express.raw({ limit: '250mb', type: 'application/zip' }), async (req, res) => {
    try {
      const name = String(req.query.name || '').trim();
      const projectId = String(req.query.projectId || '').trim();
      if (!name) return res.status(400).json({ error: 'A backup file name is required.' });
      if (!/\.venoxal\.zip$/i.test(name)) return res.status(400).json({ error: 'Backup name must end in .venoxal.zip.' });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Backup file is empty.' });
      const token = await accessToken();
      const folderId = await ensureFolder(token);
      const boundary = `venoxal_${crypto.randomBytes(12).toString('hex')}`;
      let existingId: string | undefined;
      if (projectId) {
        const escapedName = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const find = new URLSearchParams({
          q: `'${folderId}' in parents and name='${escapedName}' and trashed=false`,
          fields: 'files(id,name)',
          pageSize: '1',
        });
        const found = await driveFetch(`${DRIVE_API}/files?${find}`, token);
        const matches = await found.json() as { files?: { id: string }[] };
        if (found.ok) existingId = matches.files?.[0]?.id;
      }
      const metadata = JSON.stringify({
        name,
        mimeType: 'application/zip',
        parents: [folderId],
        appProperties: { venoxal: 'project-backup', version: '1', ...(projectId ? { projectId } : {}) },
      });
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/zip\r\n\r\n`),
        req.body,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const endpoint = existingId
        ? `${DRIVE_UPLOAD}/files/${encodeURIComponent(existingId)}?uploadType=multipart&fields=id,name,size,modifiedTime`
        : `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,size,modifiedTime`;
      const response = await driveFetch(endpoint, token, {
        method: existingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      });
      const file = await response.json() as { id?: string; name?: string; size?: string; modifiedTime?: string; error?: unknown };
      if (!response.ok || !file.id) throw new Error(`Google Drive backup failed: ${JSON.stringify(file.error ?? file)}`);
      res.json({ file: { id: file.id, name: file.name, size: Number(file.size || req.body.length), modifiedTime: file.modifiedTime } });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get('/api/drive/download/:id', async (req, res) => {
    try {
      const token = await accessToken();
      const response = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(req.params.id)}?alt=media`, token);
      if (!response.ok) {
        res.status(response.status).send(await response.text());
        return;
      }
      res.setHeader('Content-Type', response.headers.get('content-type') || 'application/zip');
      const disposition = response.headers.get('content-disposition');
      if (disposition) res.setHeader('Content-Disposition', disposition);
      res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.delete('/api/drive/files/:id', async (req, res) => {
    try {
      const token = await accessToken();
      const response = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(req.params.id)}`, token, { method: 'DELETE' });
      if (!response.ok) {
        res.status(response.status).send(await response.text());
        return;
      }
      res.json({ deleted: true });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
}
