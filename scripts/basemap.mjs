#!/usr/bin/env node
// node scripts/basemap.mjs   -> downloads Natural Earth shaded-relief world raster (public domain, free commercial use)
// and builds library/media/basemap-ne1-12k.jpg (12288x6144). Needs: curl, unzip, ffmpeg. ~320 MB download, one time.
import './lib/brief.mjs';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'library/media/basemap-ne1-12k.jpg');
if (fs.existsSync(out) && !process.argv.includes('--force')) { console.log('already built:', out); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'basemap-'));
const run = (c, a) => { const r = spawnSync(c, a, { stdio: 'inherit' }); if (r.status) { console.error(`${c} failed`); process.exit(1); } };
const zip = path.join(tmp, 'ne1.zip');
run('curl', ['-fL', '--progress-bar', '-o', zip, 'https://naturalearth.s3.amazonaws.com/10m_raster/NE1_HR_LC_SR_W_DR.zip']);
run('unzip', ['-o', '-q', zip, 'NE1_HR_LC_SR_W_DR.tif', '-d', tmp]);
fs.mkdirSync(path.dirname(out), { recursive: true });
run('ffmpeg', ['-loglevel', 'error', '-y', '-i', path.join(tmp, 'NE1_HR_LC_SR_W_DR.tif'), '-vf', 'scale=12288:6144:flags=lanczos', '-q:v', '3', out]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('built', out, '(Natural Earth — public domain)');
