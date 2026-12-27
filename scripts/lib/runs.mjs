// What is running: Blender renders and whole videos (make.mjs), with percent and time left. Used by status.mjs and while waiting.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export const runsDir = () => process.env.VENOXAL_RUNS_DIR || path.join(os.homedir(), '.venoxal', 'runs');
export const timeLeft = (s) => (s == null ? 'time left not known yet' : s < 90 ? `about ${Math.max(5, Math.round(s / 5) * 5)} s left` : `about ${Math.round(s / 60)} min left`);

/** Blender render of mp4: finished frames of all, seconds left from the pace of the frames so far. null = not started */
export function blenderProgress(mp4) {
  if (fs.existsSync(mp4)) return { done: 1, total: 1, percent: 100, left: 0 };
  try { const d = [`${mp4.replace(/\.mp4$/, '')}.part.mp4.parts`, `${mp4}.parts`].find((x) => fs.existsSync(x)) ?? `${mp4}.parts`, total = JSON.parse(fs.readFileSync(path.join(d, 'plan.json'), 'utf8')).total, done = Math.min(total, fs.statSync(path.join(d, 'count')).size); return { done, total, percent: Math.min(99, Math.round((done / total) * 100)), left: null }; } catch { /* not a film scene */ }
  const dir = `${mp4}.frames`; let files; try { files = fs.readdirSync(dir).filter((f) => /^f\d+\.png$/.test(f)); } catch { return null; }
  let total = null; try { total = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')).total; } catch { /* started by an older version */ }
  const t = files.map((f) => fs.statSync(path.join(dir, f)).mtimeMs).sort((a, b) => a - b).slice(-12), pace = t.length > 2 ? (t.at(-1) - t[0]) / (t.length - 1) / 1000 : null, done = files.length;
  return { done, total, percent: total ? Math.min(99, Math.round((done / total) * 100)) : null, left: total && pace != null ? Math.max(0, total - done) * pace : null };
}
export const progressText = (p) => (!p ? 'waiting to start' : p.total ? `${p.done} of ${p.total} frames, ${p.percent}%, ${timeLeft(p.left)}` : `${p.done} frames`);

/** all Blender renders that are not finished: running, or stopped half way (they go on when the same command runs again) */
export function blenderRuns(dir) {
  let names; try { names = fs.readdirSync(dir); } catch { return []; }
  return [...new Set(names.filter((n) => /\.mp4\.(lock|frames)$/.test(n)).map((n) => n.replace(/\.(lock|frames)$/, '')))].filter((n) => !fs.existsSync(path.join(dir, n))).map((n) => {
    const mp4 = path.join(dir, n); let pid = 0; try { pid = Number(fs.readFileSync(`${mp4}.lock`, 'utf8')); } catch { /* none */ }
    return { file: mp4, running: !!pid && alive(pid), ...(blenderProgress(mp4) ?? { done: 0, total: null, percent: 0, left: null }) };
  });
}

/** make.mjs keeps one small file per output folder here */
const runFile = (outDir) => path.join(runsDir(), `${crypto.createHash('sha1').update(path.resolve(outDir)).digest('hex').slice(0, 12)}.json`);
export function noteRun(outDir, info) { const f = runFile(outDir); try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify({ out: path.resolve(outDir), at: Date.now(), ...info })); fs.renameSync(`${f}.tmp`, f); } catch { /* only for looking at */ } }
export function readRun(outDir) { try { const r = JSON.parse(fs.readFileSync(runFile(outDir), 'utf8')); return { ...r, running: !r.end && alive(r.pid) }; } catch { return null; } }
/** videos of the last two days, newest first */
export function videoRuns() {
  let names; try { names = fs.readdirSync(runsDir()).filter((n) => n.endsWith('.json')); } catch { return []; }
  return names.flatMap((n) => { try { return [JSON.parse(fs.readFileSync(path.join(runsDir(), n), 'utf8'))]; } catch { return []; } }).filter((r) => Date.now() - r.at < 2 * 864e5).map((r) => ({ ...r, running: !r.end && alive(r.pid) })).sort((a, b) => b.at - a.at);
}
