/**
 * Local media files Claude asks to import. The server checks each path, then
 * hands the browser tab a short-lived URL to fetch it from, so big files never
 * travel through the MCP message itself.
 *
 * Set VENOXAL_MEDIA_ROOT to limit imports to one folder (and its subfolders).
 */
import type { Express } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { IMPORTABLE_EXTENSIONS, mediaKindFromName, mimeFromName, type ImportKind } from '../src/engine/mediaImport';

const MAX_FILE_BYTES = 2 * 1024 ** 3;
// Long scripts are spoken scene by scene before the tab fetches their pictures, so links must live for hours.
const TOKEN_TTL_MS = 6 * 3_600_000;
const served = new Map<string, { filePath: string; expires: number }>();

export interface ResolvedMedia {
  path: string;
  name: string;
  kind: ImportKind;
  mimeType: string;
  sizeBytes: number;
}

export function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function mediaRoot(): string | null {
  const root = process.env.VENOXAL_MEDIA_ROOT;
  return root ? path.resolve(expandHome(root)) : null;
}

function checkInsideRoot(abs: string): void {
  const root = mediaRoot();
  if (!root) return;
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`"${abs}" is outside VENOXAL_MEDIA_ROOT (${root}).`);
  }
}

/** Checks a path the way the import tool needs: exists, is a file, is media, not too big. */
export function resolveMediaPath(input: string, baseDir = process.cwd()): ResolvedMedia {
  const abs = path.resolve(baseDir, expandHome(input.trim()));
  checkInsideRoot(abs);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`File not found: ${abs}`);
  }
  if (!stat.isFile()) throw new Error(`Not a file: ${abs}`);
  const name = path.basename(abs);
  const kind = mediaKindFromName(name);
  if (!kind) {
    throw new Error(`"${name}" is not a supported media file. Supported: ${IMPORTABLE_EXTENSIONS.join(', ')}.`);
  }
  if (stat.size > MAX_FILE_BYTES) throw new Error(`"${name}" is larger than 2 GB.`);
  return { path: abs, name, kind, mimeType: mimeFromName(name), sizeBytes: stat.size };
}

/** Lists media files in a folder (optionally its subfolders), newest first. */
export function listMediaFiles(folder: string, recursive = false, limit = 200): ResolvedMedia[] {
  const abs = path.resolve(expandHome(folder.trim()));
  checkInsideRoot(abs);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`Folder not found: ${abs}`);
  const out: (ResolvedMedia & { mtime: number })[] = [];
  const walk = (dir: string, depth: number) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= limit * 5) return;
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (recursive && depth < 4 && entry.name !== 'node_modules') walk(full, depth + 1);
        continue;
      }
      const kind = mediaKindFromName(entry.name);
      if (!kind) continue;
      try {
        const st = fs.statSync(full);
        out.push({ path: full, name: entry.name, kind, mimeType: mimeFromName(entry.name), sizeBytes: st.size, mtime: st.mtimeMs });
      } catch {
        // unreadable entry
      }
    }
  };
  walk(abs, 0);
  return out
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit)
    .map(({ mtime: _m, ...rest }) => rest);
}

/** Registers a checked file and returns the same-origin URL the tab can fetch it from. */
export function serveMediaFile(media: Pick<ResolvedMedia, 'path' | 'name'> & Partial<ResolvedMedia>): string {
  const now = Date.now();
  for (const [k, v] of served) if (v.expires < now) served.delete(k);
  const token = randomUUID();
  served.set(token, { filePath: media.path, expires: now + TOKEN_TTL_MS });
  return `/api/bridge/media/${token}/${encodeURIComponent(media.name)}`;
}

export function registerMediaRoutes(app: Express): void {
  app.get('/api/bridge/media/:token/:name', (req, res) => {
    const entry = served.get(req.params.token);
    if (!entry || entry.expires < Date.now()) {
      res.status(404).json({ error: 'Unknown or expired media link.' });
      return;
    }
    res.sendFile(entry.filePath, { headers: { 'Cache-Control': 'no-store' } });
  });
}
