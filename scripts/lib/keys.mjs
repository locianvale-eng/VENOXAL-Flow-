// API keys: env vars first, then files OUTSIDE the repo:  $VENOXAL_KEYS_DIR/<name>  (default ~/.venoxal/keys/<name>).
// Importing this module fills process.env for any key found in a file. Keys are never printed or committed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEY_FILES = {
  pixabay: 'PIXABAY_API_KEY', pexels: 'PEXELS_API_KEY', freesound: 'FREESOUND_API_KEY', gemini: 'GEMINI_API_KEY',
  sketchfab: 'SKETCHFAB_API_KEY', nasa: 'NASA_API_KEY', datagov: 'DATAGOV_API_KEY', maptiler: 'MAPTILER_API_KEY',
};
export const keysDir = (env = process.env) => env.VENOXAL_KEYS_DIR || path.join(os.homedir(), '.venoxal', 'keys');

/** Loads missing keys from files into `env`. Returns {name: 'env'|'file'|null} (never the values). */
export function loadKeys(env = process.env) {
  const dir = keysDir(env), where = {};
  for (const [name, v] of Object.entries(KEY_FILES)) {
    if (env[v]) { where[name] = 'env'; continue; }
    const f = path.join(dir, name);
    try { const s = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/)[0].trim(); if (s) { env[v] = s; where[name] = 'file'; continue; } } catch { /* not there */ }
    where[name] = null;
  }
  return where;
}
export const FOUND = loadKeys(); // where each key came from at start-up
