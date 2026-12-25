// Runs Blender's python and says how far it is: node blenderwatch.mjs <frames planned> <plan.json> python args...
// Progress goes to stderr (seen at once, also while the caller waits), the full output to stdout.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { timeLeft } from './runs.mjs';
const [planned, plan, py, ...args] = process.argv.slice(2), p = spawn(py, args, { stdio: ['ignore', 'pipe', 'pipe'] }), t = []; let total = Number(planned), line = '', said = Date.now();
const on = (l) => {
  const more = /^TOTAL (\d+) (\d+)/.exec(l); if (more) { total = Number(more[1]); try { fs.writeFileSync(plan, JSON.stringify({ total: Math.max(Number(more[2]), fs.readdirSync(path.dirname(plan)).filter((f) => /^f\d+\.png$/.test(f)).length + total) })); } catch { /* only for looking at */ } }
  const f = /^FRAME \d+\/\d+ ([\d.]+)s/.exec(l); if (!f) return; t.push(Number(f[1])); const near = t.slice(-12), pace = near.reduce((a, b) => a + b, 0) / near.length;
  if (Date.now() - said > 10000 || t.length === 3) { said = Date.now(); process.stderr.write(`  Blender ${Math.round((t.length / total) * 100)}% (${t.length} of ${total} frames), ${timeLeft((total - t.length) * pace)}\n`); }
};
p.stdout.on('data', (d) => { process.stdout.write(d); line += d; const l = line.split('\n'); line = l.pop(); l.forEach(on); });
p.stderr.on('data', (d) => process.stdout.write(d));
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { p.kill(); process.exit(130); });
p.on('error', (e) => { process.stdout.write(String(e.message)); process.exit(1); }); p.on('close', (c) => { process.exitCode = c ?? 1; });
