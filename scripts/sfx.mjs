#!/usr/bin/env node
// node scripts/sfx.mjs make        -> generate + register the original synthesized SFX pack (offline, cc0)
// node scripts/sfx.mjs make --force -> regenerate the synth pack even if it exists (new hashes)
// node scripts/sfx.mjs list        -> list sfx in the library
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { ensureSynthPack } from './lib/sfx.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lib = new Library(path.join(root, 'library'));
const [cmd = 'list'] = process.argv.slice(2);
if (cmd === 'make') { const m = ensureSynthPack(lib, { force: process.argv.includes('--force') }); console.log(m.length ? `made ${m.length}: ${m.join(', ')}` : 'pack already complete'); }
else for (const i of lib.items.filter((x) => (x.tags ?? []).includes('sfx'))) console.log(`${i.id.padEnd(24)} ${String(i.duration ?? '').padEnd(5)}s  ${i.tags.join(',')}  [${i.license}]`);
