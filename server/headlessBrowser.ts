/**
 * Headless editor tab. When Claude calls a tool and nobody has the app open,
 * the server starts a hidden Chromium, opens the app in it and drives that tab,
 * so Claude can edit and export without the owner opening a browser.
 *
 * Browser choice (all free, first that works):
 *   1. VENOXAL_CHROME_PATH (path to any Chrome/Chromium/Edge)
 *   2. Google Chrome installed on this computer
 *   3. Microsoft Edge installed on this computer
 *   4. Playwright's Chromium  (npx playwright install chromium)
 *
 * The hidden tab keeps its own projects in .venoxal-headless/ between runs and
 * closes itself after VENOXAL_HEADLESS_IDLE_MIN minutes (default 10) without calls.
 * Set VENOXAL_HEADLESS=0 to turn it off.
 */
import path from 'path';
import type { BrowserContext, LaunchOptions } from 'playwright-core';

export interface HeadlessOptions {
  /** Base URL of this app server, e.g. http://localhost:3000 */
  appUrl: string;
  /** Folder for the hidden browser's profile (keeps its projects). */
  profileDir?: string;
  /** Close the hidden browser after this many ms without bridge calls. */
  idleMs?: number;
}

let options: HeadlessOptions | null = null;
let context: BrowserContext | null = null;
let starting: Promise<void> | null = null;
let idleTimer: NodeJS.Timeout | null = null;

export function configureHeadless(opts: HeadlessOptions): void {
  options = opts;
}

export function isHeadlessEnabled(): boolean {
  return options !== null && process.env.VENOXAL_HEADLESS !== '0';
}

export function isHeadlessRunning(): boolean {
  return context !== null;
}

function launchCandidates(): { label: string; opts: LaunchOptions }[] {
  const args = [
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ];
  const list: { label: string; opts: LaunchOptions }[] = [];
  const custom = process.env.VENOXAL_CHROME_PATH;
  if (custom) list.push({ label: custom, opts: { executablePath: custom, args } });
  list.push({ label: 'Google Chrome', opts: { channel: 'chrome', args } });
  list.push({ label: 'Microsoft Edge', opts: { channel: 'msedge', args } });
  list.push({ label: "Playwright's Chromium", opts: { args } });
  return list;
}

async function launch(): Promise<void> {
  if (!options) throw new Error('Headless mode is not configured.');
  const { chromium } = await import('playwright-core');
  const profileDir = path.resolve(options.profileDir || '.venoxal-headless');
  const errors: string[] = [];
  for (const { label, opts } of launchCandidates()) {
    try {
      context = await chromium.launchPersistentContext(profileDir, {
        ...opts,
        headless: true,
        viewport: { width: 1440, height: 900 },
      });
      console.log(`[headless] started ${label}`);
      break;
    } catch (err) {
      errors.push(`${label}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`);
    }
  }
  if (!context) {
    throw new Error(
      'Could not start a hidden browser to run the editor. Install Google Chrome or Microsoft Edge, ' +
        'or run "npx playwright install chromium", or set VENOXAL_CHROME_PATH. Tried: ' +
        errors.join(' | ')
    );
  }
  context.on('close', () => {
    context = null;
  });
  const page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (err) => console.warn('[headless] page error:', err.message));
  await page.goto(`${options.appUrl.replace(/\/$/, '')}/?bridge=headless`, { waitUntil: 'domcontentloaded' });
}

/** Start the hidden tab if it is not running. Resolves once the page has loaded. */
export async function ensureHeadlessBrowser(): Promise<void> {
  if (context) return;
  if (!starting) {
    starting = launch().finally(() => {
      starting = null;
    });
  }
  await starting;
}

/** Push back the idle shutdown; call on every bridge call. */
export function touchHeadless(): void {
  if (!options) return;
  if (idleTimer) clearTimeout(idleTimer);
  const envMin = Number(process.env.VENOXAL_HEADLESS_IDLE_MIN);
  const idleMs = options.idleMs ?? (envMin > 0 ? envMin * 60_000 : 10 * 60_000);
  idleTimer = setTimeout(() => {
    void closeHeadlessBrowser();
  }, idleMs);
  idleTimer.unref();
}

export async function closeHeadlessBrowser(): Promise<void> {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const c = context;
  context = null;
  if (c) {
    await c.close().catch(() => {});
    console.log('[headless] closed');
  }
}
