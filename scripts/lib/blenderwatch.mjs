// Runs Blender's python and says how far it is: node blenderwatch.mjs <frames planned> <plan.json> python args...
// Progress goes to stderr (seen at once, also while the caller waits), the full output to stdout.
// No new picture for three minutes: Blender is stopped, the reason is said ("STUCK: ...") and the exit code is 75, so that the caller goes on from the finished pictures.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { timeLeft } from './runs.mjs';
import { diskFree, look, patience, why } from './stall.mjs';
const [planned, plan, py, ...args] = process.argv.slice(2), p = spawn(py, args, { stdio: ['ignore', 'pipe', 'pipe'] }), t = []; let total = Number(planned), line = '', said = Date.now(), last = Date.now(), stuck = false, seen = [];
const on = (l) => {
  const more = /^TOTAL (\d+) (\d+)/.exec(l); if (more) { total = Number(more[1]); try { fs.writeFileSync(plan, JSON.stringify({ total: Math.max(Number(more[2]), fs.readdirSync(path.dirname(plan)).filter((f) => /^f\d+\.png$/.test(f)).length + total) })); } catch { /* only for looking at */ } }
  const f = /^FRAME \d+\/\d+ ([\d.]+)s/.exec(l); if (!f) return; last = Date.now(); t.push(Number(f[1])); const near = t.slice(-12), pace = near.reduce((a, b) => a + b, 0) / near.length;
  if (Date.now() - said > 10000 || t.length === 3) { said = Date.now(); process.stderr.write(`  Blender ${Math.round((t.length / total) * 100)}% (${t.length} of ${total} frames), ${timeLeft((total - t.length) * pace)}\n`); }
};
p.stdout.on('data', (d) => { process.stdout.write(d); line += d; const l = line.split('\n'); line = l.pop(); l.forEach(on); });
p.stderr.on('data', (d) => process.stdout.write(d));
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { p.kill(); process.exit(130); });
const watch = setInterval(() => {
  const now = look(p.pid); if (now) seen = [...seen, { at: Date.now(), ...now }].slice(-7); const a = seen[0], b = seen.at(-1), busy = a && b.at - a.at > 1500 ? (b.cpu - a.cpu) / ((b.at - a.at) / 1000) : undefined, quiet = (Date.now() - last) / 1000;
  if (quiet < patience(t, busy === undefined || busy > 0.3)) return;
  stuck = true; const m = `STUCK: no new picture for ${quiet < 100 ? `${Math.round(quiet)} s` : `${Math.round(quiet / 60)} min`}${t.length ? ` after ${t.length} of ${total}` : ' (none yet)'}: ${why({ state: b?.state, busy, disk: diskFree(path.dirname(plan)) })}`; process.stderr.write(`  ${m}\n`); process.stdout.write(`\n${m}\n`); clearInterval(watch); p.kill('SIGKILL');
}, Math.min(5000, (Number(process.env.VENOXAL_STALL) || 20) * 250));
p.on('error', (e) => { process.stdout.write(String(e.message)); process.exit(1); }); p.on('close', (c, sig) => { clearInterval(watch); if (stuck) process.exitCode = 75; else if (sig) { const m = `STUCK: Blender was stopped from outside (${sig})${sig === 'SIGKILL' ? ', mostly because the memory was full' : ''}`; process.stderr.write(`  ${m}\n`); process.stdout.write(`\n${m}\n`); process.exitCode = 75; } else process.exitCode = c ?? 1; });
