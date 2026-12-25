/**
 * Browser smoke test for the whole app shell.
 *
 *   npm run smoke                       # run the checks
 *   npm run smoke -- --shots out/dir    # also save a screenshot of every step
 *
 * Starts the app server on a free port, opens it in a fresh headless Chromium
 * (no saved projects), visits every hub view and every editor workspace tab,
 * splits a clip with the keyboard, undoes it, drives the editor once over MCP,
 * and fails on any page error or missing view.
 */
import fs from 'fs';
import path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Page } from 'playwright-core';
import { startServer } from '../server';

type ToolResult = { isError?: boolean; content: { type: string; text?: string }[] };

function parseArgs(argv: string[]) {
  const i = argv.indexOf('--shots');
  return { shotsDir: i >= 0 ? path.resolve(argv[i + 1]) : null };
}

async function launchBrowser() {
  const { chromium } = await import('playwright-core');
  const tries = [
    process.env.VENOXAL_CHROME_PATH ? { executablePath: process.env.VENOXAL_CHROME_PATH } : null,
    {},
    { channel: 'chrome' },
    { channel: 'msedge' },
  ].filter(Boolean) as object[];
  const errors: string[] = [];
  for (const opts of tries) {
    try {
      return await chromium.launch({ headless: true, ...opts });
    } catch (err) {
      errors.push((err instanceof Error ? err.message : String(err)).split('\n')[0]);
    }
  }
  throw new Error(`Could not start Chromium: ${errors.join(' | ')}`);
}

async function main() {
  const { shotsDir } = parseArgs(process.argv.slice(2));
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

  const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
  const browser = await launchBrowser();
  const pageErrors: string[] = [];
  const failures: string[] = [];
  let step = 0;

  const check = (ok: boolean, what: string) => {
    if (!ok) failures.push(what);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  };

  const snap = async (page: Page, name: string) => {
    await page.waitForTimeout(400);
    if (!shotsDir) return;
    step += 1;
    await page.screenshot({ path: path.join(shotsDir, `${String(step).padStart(2, '0')}-${name}.png`) });
  };

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.goto(server.url, { waitUntil: 'networkidle' });

    const nav = page.getByRole('navigation', { name: 'Primary studio navigation' });
    check(await nav.isVisible(), 'home shell shows the primary navigation');
    await snap(page, 'home');

    for (const label of ['Scenes & Maps', 'Library', 'Tools & AI', 'Connections', 'Home']) {
      await nav.getByRole('button', { name: label }).click();
      await snap(page, label.toLowerCase().replace(/[^a-z]+/g, '-'));
      check(await nav.isVisible(), `hub view "${label}" opens`);
    }

    // phone size: a map scene from the Scenes screen lands on the timeline, the Library lists and previews
    {
      const phone = await (await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })).newPage();
      phone.on('pageerror', (err) => pageErrors.push(err.message));
      await phone.goto(server.url, { waitUntil: 'networkidle' });
      const bar = phone.getByRole('navigation', { name: 'Mobile studio navigation' }), fits = () => phone.evaluate(() => document.documentElement.scrollWidth <= 390);
      await bar.getByRole('button', { name: 'Scenes' }).click();
      await phone.getByLabel('Search a place or a scene').fill('Kathmandu');
      await phone.getByRole('button', { name: 'Kathmandu' }).first().click();
      await phone.getByTestId('scene-preview').waitFor();
      check(await fits(), 'the Scenes screen fits a phone');
      await snap(phone, 'phone-scene');
      await phone.getByRole('button', { name: 'Add to the video' }).click();
      await phone.getByRole('button', { name: 'Open the video (1 scene)' }).waitFor({ timeout: 30_000 });
      check(true, 'a searched place goes on the timeline as a map');
      await bar.getByRole('button', { name: 'Library' }).click();
      await phone.getByLabel('Search the library').fill('whoosh');
      check((await phone.getByRole('button', { name: /^Listen to/ }).count()) > 0 && (await fits()), 'the Library finds sounds and fits a phone');
      await snap(phone, 'phone-library');
      await phone.context().close();
    }

    await nav.getByRole('button', { name: 'Blender 3D' }).click();
    await page.getByTestId('blender-3d-view').waitFor({ timeout: 10_000 });
    check(true, '3D studio opens');
    await snap(page, 'blender-3d');
    await page.getByRole('button', { name: 'Back to Home' }).click();
    check(await nav.isVisible(), 'back from 3D studio returns to the hub');

    await nav.getByRole('button', { name: 'Photo Studio' }).click();
    await page.waitForTimeout(600);
    check(!(await nav.isVisible()), 'photo studio opens full screen');
    await snap(page, 'photo-studio');
    await page.goto(server.url, { waitUntil: 'networkidle' });

    await page.getByRole('navigation', { name: 'Primary studio navigation' }).getByRole('button', { name: 'Video Editor' }).click();
    const editor = page.getByTestId('video-editor-view');
    await editor.waitFor({ timeout: 10_000 });
    check(true, 'video editor opens');
    await snap(page, 'editor');

    const tabs = page.getByRole('tablist', { name: 'Studio workspace tabs' }).getByRole('tab');
    const tabCount = await tabs.count();
    check(tabCount > 0, `editor has ${tabCount} workspace tabs`);
    for (let i = 0; i < tabCount; i++) {
      const tab = tabs.nth(i);
      const name = (await tab.innerText()).trim();
      await tab.click();
      check((await tab.getAttribute('aria-selected')) === 'true', `workspace tab "${name}" selects`);
      await snap(page, `tab-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`);
    }
    await tabs.first().click();

    // MCP: read the timeline, split through apply_edits, look at a frame, undo.
    const client = new Client({ name: 'venoxal-smoke', version: '0.1.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`)));
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const res = (await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 })) as ToolResult;
      return { ok: !res.isError, text: res.content.map((c) => c.text ?? '').join('\n'), res };
    };
    const before = await call('get_timeline');
    check(before.ok && before.text.includes('clip_main_shrine'), 'MCP get_timeline returns the open project');
    const countClips = (t: string) => (t.match(/"id":\s*"clip_/g) || []).length;
    const clipsBefore = countClips(before.text);
    check(clipsBefore > 0, `timeline lists ${clipsBefore} clips`);
    const split = await call('apply_edits', { edits: [{ type: 'split_clip', clipId: 'clip_main_shrine', atTime: 6, reason: 'smoke test' }] });
    check(split.ok, 'MCP apply_edits splits a clip');
    const afterSplit = await call('get_timeline');
    check(countClips(afterSplit.text) === clipsBefore + 1, 'timeline has one more clip after the split');
    const frame = await call('capture_frame', { time: 2 });
    check(frame.ok && frame.res.content.some((c) => c.type === 'image'), 'MCP capture_frame returns an image');
    const thumbs = await call('thumbnail_candidates', { count: 2, samples: 6 });
    check(thumbs.ok && thumbs.res.content.some((c) => c.type === 'image'), 'MCP thumbnail_candidates scores frames (face detection loads)');
    const reframe = await call('auto_reframe', { aspectRatio: '9:16' });
    check(!reframe.ok && reframe.text.includes('Nothing to reframe'), 'MCP auto_reframe explains when there is no footage to follow');
    await call('undo');
    const afterUndo = await call('get_timeline');
    check(countClips(afterUndo.text) === clipsBefore, 'MCP undo restores the clip count');
    const hook = await call('add_hook', { style: 'impact', text: 'Watch this' });
    check(hook.ok && hook.text.includes('zoomedClipIds') && hook.text.includes('clip_hooksfx_'), 'MCP add_hook zooms, adds a title and sound effects');
    const unhook = await call('remove_hooks');
    const afterUnhook = await call('get_timeline');
    check(unhook.ok && countClips(afterUnhook.text) === clipsBefore, 'MCP remove_hooks takes the hook out again');
    const clean = await call('clean_audio');
    check(clean.ok && clean.text.includes('Nothing to clean'), 'MCP clean_audio skips the demo scene (no recorded sound)');
    const yt = await call('youtube_status');
    check(yt.ok && yt.text.includes('connected'), 'MCP youtube_status answers');
    await client.close().catch(() => {});
    await snap(page, 'editor-after-mcp');

    // Keyboard: S splits at the playhead, Ctrl+Z undoes it.
    await editor.click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('s');
    const afterKeySplit = await call2(server.url, 'get_timeline');
    check(countClips(afterKeySplit) === clipsBefore + 1, 'S key splits at the playhead');
    await snap(page, 'editor-after-split');
    await page.keyboard.press('Control+z');
    const afterKeyUndo = await call2(server.url, 'get_timeline');
    check(countClips(afterKeyUndo) === clipsBefore, 'Ctrl+Z undoes the split');

    // a phone closes a page without warning: a change made just before is kept
    const stored = () => page.evaluate(() => (JSON.parse(localStorage.getItem('venoxal_studio_projects_v2') || '[]')[0]?.tracks ?? []).reduce((n: number, t: { clips: unknown[] }) => n + t.clips.length, 0) as number);
    await page.waitForTimeout(1200);
    const storedBefore = await stored();
    await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })); return new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => { r(); }))); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    check(storedBefore > 0 && (await stored()) === storedBefore + 1, 'a change made just before a reload is saved');

    check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }

  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll smoke checks passed.');
}

async function call2(url: string, name: string): Promise<string> {
  const client = new Client({ name: 'venoxal-smoke', version: '0.1.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
  try {
    const res = (await client.callTool({ name, arguments: {} })) as ToolResult;
    return res.content.map((c) => c.text ?? '').join('\n');
  } finally {
    await client.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(`Smoke test failed: ${err instanceof Error ? err.stack : err}`);
  process.exit(1);
});
