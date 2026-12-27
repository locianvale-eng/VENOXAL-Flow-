// Short output: `import './lib/brief.mjs'` as the first line of a command. It shows at most 15 lines, all of them are in ~/.venoxal/logs/<command>.log.
// --verbose (or VENOXAL_FULL=1) shows everything. Programs a command starts, the app server and the tests always get the full text.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX = 15, HEAD = 8, TAIL = MAX - HEAD - 1;
export const LOG_DIR = path.join(os.homedir(), '.venoxal/logs'), COUNT = path.join(os.homedir(), '.venoxal/usage.json');
/** which lines are shown: the first ones, one line about the rest, the last ones */
export function shorten(lines, log, head = HEAD, max = MAX) { return lines.length <= max ? lines : [...lines.slice(0, head), `... ${lines.length - (max - 1)} more lines: ${log}`, ...lines.slice(-(max - head - 1))]; }

const main = process.argv[1] ? path.resolve(process.argv[1]) : '', here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), test = process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT || process.env.VITEST;
const ours = path.dirname(main) === here && main.endsWith('.mjs') && !main.endsWith('.test.mjs'), top = ours && !process.env.VENOXAL_FULL && !test;
if (top) {
  const name = path.basename(main, '.mjs'), args = process.argv.slice(2), log = path.join(LOG_DIR, `${name}.log`);
  process.env.VENOXAL_FULL = '1';   // what this command starts is read by it, not by a person
  if (!args.includes('--quiet-count')) count(name, args);
  if (!args.includes('--verbose') && !args.includes('--json')) {
    let text = '', open = '', shown = 0; const kept = [], out = process.stdout.write.bind(process.stdout);
    const take = (chunk, enc, cb) => { const s = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(); text += s; open += s; const l = open.split('\n'); open = l.pop(); for (const x of l) line(x); const done = typeof enc === 'function' ? enc : cb; if (done) process.nextTick(done); return true; };
    const line = (x) => { if (shown < HEAD) { shown++; out(`${x}\n`); } else kept.push(x); };
    process.stdout.write = take; process.stderr.write = take;
    process.on('exit', () => {
      if (open) line(open); const rest = shorten(kept, log, 0, MAX - HEAD); if (kept.length > MAX - HEAD) { rest.shift(); rest.unshift(`... ${kept.length - TAIL} more lines: ${log}`); }
      try { fs.mkdirSync(LOG_DIR, { recursive: true }); fs.writeFileSync(log, text); } catch { /* the log is a help, not a must */ }
      if (rest.length) out(`${rest.join('\n')}\n`);
    });
  }
}
/** commands since the last finished video, for the line in library/video-log.tsv */
function count(name, args) { try { const u = usage(); u.commands.push([name, ...args.filter((a) => a.startsWith('--') || args.indexOf(a) === 0)].join(' ').slice(0, 80)); fs.mkdirSync(path.dirname(COUNT), { recursive: true }); fs.writeFileSync(COUNT, JSON.stringify(u)); } catch { /* only counted */ } }
export function usage() { try { const u = JSON.parse(fs.readFileSync(COUNT, 'utf8')); return { commands: u.commands ?? [], pictures: u.pictures ?? 0 }; } catch { return { commands: [], pictures: 0 }; } }
/** a picture that Claude is told to look at */
export function toLook(n = 1) { try { const u = usage(); u.pictures += n; fs.mkdirSync(path.dirname(COUNT), { recursive: true }); fs.writeFileSync(COUNT, JSON.stringify(u)); } catch { /* only counted */ } }
export function resetUsage() { fs.rmSync(COUNT, { force: true }); }
