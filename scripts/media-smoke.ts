/**
 * Phone-size browser test of importing: 3D models (off-centre, animated GLB, FBX, GLTF + .bin, Draco if given), a 65 s m4a voice and a
 * 90 s opus track. Everything must be visible and full length, still there after a reload, and in the exported MP4.
 *
 *   npm run smoke:media                    # run the checks
 *   npm run smoke:media -- --shots out/dir # also save screenshots, frames and the MP4
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium } from 'playwright-core';
import { startServer } from '../server';

const i = process.argv.indexOf('--shots'), shots = i > 0 ? path.resolve(process.argv[i + 1]) : null, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-media-'));
if (shots) fs.mkdirSync(shots, { recursive: true });
const ff = (...a: string[]) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a]);
const f = (n: string) => path.join(tmp, n), fixtures = path.resolve('tests/fixtures/models');
let failed = 0; const check = (ok: unknown, what: string) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

ff('-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*220*t)*gt(mod(t,3.2),0.6)':d=65", '-c:a', 'aac', f('narration.m4a'));
ff('-f', 'lavfi', '-i', "aevalsrc='0.35*sin(2*PI*1500*t)':d=90", '-c:a', 'libopus', f('theme.opus'));
for (const n of ['offcentre.glb', 'animated.glb', 'animated.fbx']) fs.copyFileSync(path.join(fixtures, n), f(n));
{ const b = fs.readFileSync(f('offcentre.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()); j.buffers[0].uri = 'car.bin'; fs.writeFileSync(f('car.gltf'), JSON.stringify(j)); fs.writeFileSync(f('car.bin'), b.subarray(28 + n)); }
fs.writeFileSync(f('broken.glb'), 'not a model');

const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
const browser = await chromium.launch({ executablePath: process.env.VENOXAL_CHROME_PATH || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined) });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const snap = async (n: string) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`) }); };
  const open = async () => { await page.goto(server.url, { waitUntil: 'domcontentloaded' }); await page.getByRole('button', { name: /Project_01.*clips/ }).first().click(); await page.getByTestId('video-editor-view').waitFor(); };
  const project = () => page.evaluate(() => { const l = JSON.parse(localStorage.getItem('venoxal_studio_projects_v2') || '[]'); return l.sort((a: any, b: any) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]; });
  const clips = async () => ((await project())?.tracks ?? []).flatMap((t: any) => t.clips.map((c: any) => ({ ...c, track: t.label })));
  const wait = async (fn: () => Promise<unknown>, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await page.waitForTimeout(250); } return false; };
  const importFiles = async (names: string[], shown: RegExp) => { await page.locator('[data-testid=video-editor-view] input[type=file]').first().setInputFiles(names.map(f)); const ok = await page.getByText(shown).first().waitFor({ timeout: 45000 }).then(() => true, () => false); check(ok, `${names.join(' + ')}: "${shown.source}"`); };

  await open();
  await importFiles(['broken.glb'], /damaged or is not a GLB/);
  await importFiles(['car.gltf'], /also needs car\.bin/);
  for (const [names] of [[['offcentre.glb']], [['animated.glb']], [['animated.fbx']], [['car.gltf', 'car.bin']]] as [string[]][]) await importFiles(names, new RegExp(`^Imported "${names.length > 1 ? 'car.zip' : names[0]}"`.replace('.', '\\.')));
  await importFiles(['narration.m4a'], /as voice \(65 s\)/);
  await importFiles(['theme.opus'], /as music \(90 s\)/);
  await wait(async () => (await clips()).filter((c: any) => /narration|theme/.test(c.name)).length === 2);
  const c1 = await clips(), by = (n: string) => c1.find((c: any) => c.name.startsWith(n));
  check(c1.filter((c: any) => c.scene3d).length === 4, 'four live 3D clips on the timeline');
  check(Math.abs(by('narration').duration - 65) < 0.2 && Math.abs(by('theme').duration - 90) < 0.2, 'voice 65 s and music 90 s are full length');
  check(by('narration').startTime === 0 && by('theme').startTime === 0, 'voice and music start with the video');
  check(by('narration').track !== by('theme').track, 'voice and music are on their own tracks');
  await snap('1-editor');

  await open();
  await page.waitForTimeout(1500);
  check((await clips()).length === c1.length, 'after a reload all clips are there');
  const kept = await page.evaluate(() => new Promise<number>((r) => { const q = indexedDB.open('VenoxalStudioDB'); q.onsuccess = () => { const a = q.result.transaction('media_assets').objectStore('media_assets').getAll(); a.onsuccess = () => r(a.result.filter((x: any) => x.blob.size > 1000).length); }; }));
  check(kept >= 2, `the sound files are stored on the device (${kept})`);
  await snap('2-after-reload');

  // a frame from every 3D clip and a short export, made by the page that was reloaded
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js'), { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const mcp = new Client({ name: 'media-smoke', version: '1' }); await mcp.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`)));
  const call = async (name: string, args: object) => (await mcp.callTool({ name, arguments: args as any }, undefined, { timeout: 240000 })) as any;
  const pictures: string[] = [];
  for (const c of c1.filter((x: any) => x.scene3d)) for (const dt of [0.4, 1.0]) {
    const r = await call('capture_frame', { time: c.startTime + dt }), im = r.content.find((x: any) => x.type === 'image');
    if (!im) { check(false, `frame of ${c.name}: ${r.content[0]?.text}`); continue; }
    const p = f(`${pictures.length}-${c.name}-${dt}.${im.mimeType.split('/')[1]}`); fs.writeFileSync(p, Buffer.from(im.data, 'base64')); pictures.push(p);
  }
  const gray = (p: string) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', p, '-vf', 'scale=90:160', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 });
  for (let k = 0; k + 1 < pictures.length; k += 2) {
    const a = gray(pictures[k]), b = gray(pictures[k + 1]); let diff = 0, strong = 0;
    for (let q = 0; q < a.length; q += 3) { diff += Math.abs(a[q] - b[q]); if (Math.max(a[q], a[q + 1], a[q + 2]) - Math.min(a[q], a[q + 1], a[q + 2]) > 90) strong++; }
    check(strong > 200, `${path.basename(pictures[k])}: the model is in the picture (${strong} coloured points)`);
    check(diff / (a.length / 3) > 0.5, `${path.basename(pictures[k])}: it moves`);
  }
  // a short MP4 that holds a model, the voice and the music
  const ex = await call('export_video', { full: false });
  const text = ex.content.map((x: any) => x.text ?? '').join(' '), file = /[^\s"']+\.mp4/.exec(text)?.[0];
  check(!ex.isError && file, `export: ${text.slice(0, 200)}`);
  if (file) {
    const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file]).toString();
    check(/video/.test(streams) && /audio/.test(streams), 'the MP4 has picture and sound');
    const level = (hz: number) => Number(/mean_volume: (-?[\d.]+)/.exec(spawnSync('ffmpeg', ['-i', file, '-ss', '1.5', '-t', '1.5', '-af', `highpass=f=${hz * 0.8},lowpass=f=${hz * 1.2},volumedetect`, '-vn', '-f', 'null', '-']).stderr.toString())?.[1]);
    const under = level(220) - level(1500);
    check(under > 15, `the music is ${under.toFixed(1)} dB under the voice`);
    fs.copyFileSync(file, f('export.mp4')); ff('-ss', '2', '-i', f('export.mp4'), '-frames:v', '1', f('mp4.png')); if (shots) fs.copyFileSync(f('mp4.png'), path.join(shots, 'mp4.png'));
  }
  if (shots && file) fs.copyFileSync(path.resolve(file), path.join(shots, 'export.mp4'));
  if (shots) { pictures.forEach((p, k) => fs.copyFileSync(p, path.join(shots, `f${k}${path.extname(p)}`))); }
  // shared as one file and opened on another (empty) device
  await page.goto(server.url, { waitUntil: 'domcontentloaded' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Share Project_01/ }).first().click()]);
  await dl.saveAs(f('shared.zip')); await snap('3-home');
  await ctx.close();
  const p2 = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); p2.on('pageerror', (e) => errors.push(e.message));
  await p2.goto(server.url, { waitUntil: 'domcontentloaded' }); await p2.getByLabel('Open a project file').setInputFiles(f('shared.zip')); await p2.getByTestId('video-editor-view').waitFor({ timeout: 12000 });
  await p2.waitForTimeout(1500);
  const first = c1.find((x: any) => x.scene3d), r2 = await call('capture_frame', { time: first.startTime + 0.4 }), im2 = r2.content.find((x: any) => x.type === 'image');
  fs.writeFileSync(f('shared.jpg'), Buffer.from(im2?.data ?? '', 'base64'));
  const g1 = gray(pictures[0]), g2 = gray(f('shared.jpg')); let d2 = 0; for (let q = 0; q < g1.length; q++) d2 += Math.abs(g1[q] - g2[q]);
  check(d2 / g1.length < 3, `the shared project shows the same picture on another device (difference ${(d2 / g1.length).toFixed(2)})`);
  const tl = await call('get_timeline', {}); check(/narration\.m4a/.test(tl.content[0].text), 'and has its sounds');
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
} finally { await browser.close(); await server.close?.(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} failed` : 'all ok'); process.exit(failed ? 1 : 0);
