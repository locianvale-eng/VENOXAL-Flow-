/**
 * Satellite and height tiles for close-up maps in the editor (library/tiles, shared with the job files).
 *   POST /__tiles/need  { keys: ["s2/12/2928/1706", ...] } fetches the ones that are not on this computer yet
 *   GET  /__tiles/<source>/<z>/<x>/<y>.<ext>               one tile from the cache
 */
import type { Express } from 'express';
import express from 'express';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SOURCES, tilePath } from '../scripts/lib/tiles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_KEYS = 1500;
/** "source/z/x/y" of a known source and inside the world, otherwise null */
export function tileKey(s: unknown): string | null {
  const m = typeof s === 'string' ? /^([a-z0-9]+)\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/.exec(s) : null; if (!m) return null;
  const src = Object.prototype.hasOwnProperty.call(SOURCES, m[1]) ? (SOURCES as Record<string, { maxZoom: number }>)[m[1]] : null, z = Number(m[2]);
  return src && z <= src.maxZoom && Number(m[3]) < 2 ** z && Number(m[4]) < 2 ** z ? s as string : null;
}
/** one download at a time: neighbouring tiles are read together, which is far quicker than one by one */
let queue: Promise<unknown> = Promise.resolve();
function fetchTiles(keys: string[]): Promise<void> {
  const run = () => new Promise<void>((done) => {
    const todo = keys.filter((k) => !fs.existsSync(tilePath(k))); if (!todo.length) return done();
    const c = spawn(process.execPath, ['--input-type=module', '-e', `import { ensureTiles } from './scripts/lib/tiles.mjs'; import fs from 'node:fs'; ensureTiles(JSON.parse(fs.readFileSync(0, 'utf8')));`], { cwd: ROOT, stdio: ['pipe', 'ignore', 'ignore'] });
    c.on('error', () => done()); c.on('close', () => done()); c.stdin.on('error', () => {}); c.stdin.end(JSON.stringify(todo));
  });
  const p = queue.then(run); queue = p; return p;
}
export function registerTileRoutes(app: Express): void {
  app.post('/__tiles/need', express.json({ limit: '200kb' }), async (req, res) => {
    const asked: unknown[] = Array.isArray(req.body?.keys) ? req.body.keys : [], keys = asked.map(tileKey).filter((k): k is string => !!k);
    if (!keys.length || asked.length > MAX_KEYS) return void res.status(400).json({ error: `Send 1 to ${MAX_KEYS} tile keys like "s2/12/2928/1706".` });
    await fetchTiles(keys); const missing = keys.filter((k) => !fs.existsSync(tilePath(k))).length; res.json({ ready: keys.length - missing, missing });
  });
  app.get(/^\/__tiles\/(.+)\.(jpg|png|webp)$/, (req, res) => {
    const key = tileKey(req.params[0]), f = key && tilePath(key); if (!f || !fs.existsSync(f)) return void res.status(404).end();
    res.sendFile(f, { maxAge: '7d', dotfiles: 'allow' });
  });
}
