#!/usr/bin/env node
// A small copy of a finished video for Google Drive and the phone (under 7 MB). The full file stays as it is: that one goes to YouTube.
//   node scripts/drive.mjs video.mp4 [small.mp4] [--mb 7]        make.mjs ... --drive makes it by itself
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { smallCopy } from './lib/drivecopy.mjs';

const args = process.argv.slice(2), k = args.indexOf('--mb'), mb = k >= 0 ? Number(args[k + 1]) : 7, [src, given] = args.filter((a, i) => !a.startsWith('--') && (k < 0 || i !== k + 1));
if (!src || !fs.existsSync(src) || !(mb > 0)) { console.error(src && !fs.existsSync(src) ? `there is no ${src}` : 'usage: drive.mjs video.mp4 [small.mp4] [--mb 7]'); process.exit(2); }
const out = given ?? src.replace(/(\.\w+)?$/, '-drive.mp4'); if (path.resolve(out) === path.resolve(src)) { console.error('the small copy needs its own name: the full video is never overwritten'); process.exit(2); }
try { const r = smallCopy(src, out, mb); console.log(`drive copy: ${out} (${(r.bytes / 1e6).toFixed(1)} MB, ${r.width}x${r.height}; full video ${(fs.statSync(src).size / 1e6).toFixed(1)} MB, use that one for YouTube)`); if (r.note) console.log(r.note); } catch (e) { console.error(e.message); process.exit(1); }
