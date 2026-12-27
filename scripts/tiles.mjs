#!/usr/bin/env node
// Tile cache maintenance (library/tiles can get big):
//   node scripts/tiles.mjs stats
//   node scripts/tiles.mjs prune [--max-mb 500]     # LRU: removes the least recently used tiles until under the cap
import './lib/brief.mjs';
import { pruneTiles, tileStats } from './lib/tiles.mjs';
const [cmd, ...rest] = process.argv.slice(2);
const i = rest.indexOf('--max-mb'), max = i >= 0 ? Number(rest[i + 1]) : Number(process.env.VENOXAL_TILE_CAP_MB || 500);
if (cmd === 'stats') console.log(tileStats());
else if (cmd === 'prune') console.log(pruneTiles(max));
else { console.error('usage: tiles.mjs stats | prune [--max-mb N]'); process.exit(2); }
