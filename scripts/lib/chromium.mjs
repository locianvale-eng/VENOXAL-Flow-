import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

/** Finds a Chrome/Chromium binary: $CHROMIUM_PATH, cloud sandbox, Playwright's own install, then system chrome. */
export function findChromium() {
  const cands = [process.env.CHROMIUM_PATH];
  try { for (const d of fs.readdirSync('/opt/pw-browsers')) if (d.startsWith('chromium-')) cands.push(...['chrome-linux64', 'chrome-linux'].map((x) => `/opt/pw-browsers/${d}/${x}/chrome`)); } catch {}
  try { cands.push(chromium.executablePath()); } catch {}
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try { cands.push(execFileSync('which', [n], { encoding: 'utf8' }).trim()); } catch {}
  }
  cands.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  return cands.find((p) => p && fs.existsSync(p));
}
