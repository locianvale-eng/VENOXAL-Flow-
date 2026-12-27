#!/usr/bin/env node
// Style check against a reference:  node scripts/style.mjs mine.mp4 reference.mp4 [--json]
// Measures both videos in the same way and shows the numbers side by side. Only numbers: no picture and no sound of the reference is copied.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { measureStyle, styleTable } from './lib/styleCheck.mjs';
const [a, b] = process.argv.slice(2).filter((x) => !x.startsWith('--')); if (!a || !b) { console.error('usage: node scripts/style.mjs mine.mp4 reference.mp4 [--json]'); process.exit(2); }
for (const f of [a, b]) if (!fs.existsSync(f)) { console.error(`File not found: ${f}`); process.exit(1); }
const [x, y] = [await measureStyle(a), await measureStyle(b)]; console.log(process.argv.includes('--json') ? JSON.stringify({ mine: x, reference: y }) : styleTable(x, y, [path.basename(a).slice(0, 28), path.basename(b).slice(0, 28)]));
