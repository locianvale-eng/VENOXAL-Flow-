// API keys: env vars first, then files OUTSIDE the repo:  $VENOXAL_KEYS_DIR/<name>  (default ~/.venoxal/keys/<name>).
// Or all of them in one file there, venoxal_keys.txt, with one name=key per line (single files win).
// Importing this module fills process.env for any key found in a file. Keys are never printed or committed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEY_FILES = {
  pixabay: 'PIXABAY_API_KEY', pexels: 'PEXELS_API_KEY', freesound: 'FREESOUND_API_KEY', gemini: 'GEMINI_API_KEY',
  sketchfab: 'SKETCHFAB_API_KEY', nasa: 'NASA_API_KEY', datagov: 'DATAGOV_API_KEY', maptiler: 'MAPTILER_API_KEY',
};
export const keysDir = (env = process.env) => env.VENOXAL_KEYS_DIR || path.join(os.homedir(), '.venoxal', 'keys');

/** Reads "name=key" lines. "#" lines and unknown names are skipped; "\\#" is how Google Drive exports a "#". */
export function parseKeyList(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^([\w ]+?)\s*=\s*(\S+)$/);
    if (!m) continue;
    const id = m[1].toLowerCase(), name = id in KEY_FILES ? id : Object.keys(KEY_FILES).find((n) => KEY_FILES[n].toLowerCase() === id);
    if (name) out[name] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}
const unset = (v) => !v || v.startsWith('MY_');   // MY_... = the placeholder of .env.example

/** Loads missing keys from files into `env`. Returns {name: 'env'|'file'|null} (never the values). */
export function loadKeys(env = process.env) {
  const dir = keysDir(env), where = {};
  let list = {};
  try { list = parseKeyList(fs.readFileSync(path.join(dir, 'venoxal_keys.txt'), 'utf8')); } catch { /* not there */ }
  for (const [name, v] of Object.entries(KEY_FILES)) {
    if (!unset(env[v])) { where[name] = 'env'; continue; }
    const f = path.join(dir, name);
    try { const s = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/)[0].trim(); if (s) { env[v] = s; where[name] = 'file'; continue; } } catch { /* not there */ }
    if (list[name]) { env[v] = list[name]; where[name] = 'file'; continue; }
    where[name] = null;
  }
  return where;
}
export const FOUND = loadKeys(); // where each key came from at start-up
process.env.VENOXAL_FULL ??= '1';   // the app server reads the full text of the commands it starts (lib/brief.mjs)
