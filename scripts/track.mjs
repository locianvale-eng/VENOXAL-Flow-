#!/usr/bin/env node
// Finds the numbers for "track": a picture of the video with a % grid, as the frame shows it.
// node scripts/track.mjs clip.mp4 grid.jpg [--at 1.5] [--aspect 9:16]
import './lib/brief.mjs';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { findChromium } from './lib/chromium.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; }, [file, out] = process.argv.slice(2);
if (!file || !out || file.startsWith('--')) { console.error('node scripts/track.mjs clip.mp4 grid.jpg [--at 1.5] [--aspect 9:16]'); process.exit(1); }
const [a, b] = arg('aspect', '9:16').split(':').map(Number), H = a < b ? 1500 : 900, W = Math.round((H * a) / b);
const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(arg('at', 0)), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', '-'], { maxBuffer: 1 << 26 });
if (r.status !== 0 || !r.stdout.length) { console.error(`no picture at ${arg('at', 0)} s of ${file}. ${String(r.stderr).trim()}`); process.exit(1); }
const lines = Array.from({ length: 19 }, (_, i) => (i + 1) * 5).map((p) => { const big = p % 10 === 0, s = `stroke="${big ? '#ffd60a' : '#fff'}" stroke-opacity="${big ? 0.75 : 0.3}"`, t = (x, y) => (big ? `<text x="${x}" y="${y}" fill="#ffd60a" stroke="#000" stroke-width="4" paint-order="stroke" font-size="22" font-family="sans-serif" font-weight="700">${p}</text>` : ''); const x = (p / 100) * W, y = (p / 100) * H; return `<path d="M${x} 0V${H}M0 ${y}H${W}" ${s}/>${t(x + 3, 22)}${t(3, y - 4)}`; }).join('');
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });
try { const page = await browser.newPage({ viewport: { width: W, height: H } }); await page.setContent(`<body style="margin:0"><svg width="${W}" height="${H}" style="background:url(data:image/jpeg;base64,${r.stdout.toString('base64')})">${lines}</svg>`); await page.waitForTimeout(150); fs.writeFileSync(out, await page.screenshot({ type: 'jpeg', quality: 88 })); console.log(`${out}: the numbers are the x and y for "at" and "surface"`); } finally { await browser.close(); }
