// C1: Blender scenes in story jobs. A draft (3 key frames, 360x640) stands in while the full render runs in the
// background (resumable); render.mjs swaps in the cached full mp4, waiting for the background render if it is running.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderBlender } from '../blender.mjs';
import { alive, blenderProgress, progressText } from './runs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
export const lockOf = (mp4) => mp4 + '.lock';
/** pid of a running background render for mp4, else 0 (stale locks are removed). */
export function runningPid(mp4) {
  try { const pid = Number(fs.readFileSync(lockOf(mp4), 'utf8')); if (pid && alive(pid)) return pid; } catch { return 0; }
  fs.rmSync(lockOf(mp4), { force: true }); return 0;
}

/** Scenes in the background render one after another (two at once from 16 cores on): together they would only take each other's memory. Waits for a place, which is given back at the end. */
export async function takeTurn(dir, { places = Math.max(1, Math.floor(os.cpus().length / 8)), pause = 2000 } = {}) {
  for (;;) {
    for (let i = 0; i < places; i++) {
      const f = path.join(dir, `.turn${i}`); try { const pid = Number(fs.readFileSync(f, 'utf8')); if (pid !== process.pid && !alive(pid)) fs.rmSync(f, { force: true }); } catch { /* free */ }
      try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); process.on('exit', () => fs.rmSync(f, { force: true })); return f; } catch { /* taken */ }
    }
    await new Promise((r) => setTimeout(r, pause));
  }
}

/** Start `blender.mjs spec mp4 --resume` detached; it writes mp4 atomically and removes the lock when done. */
export function startBackground(specFile, mp4, o) {
  if (fs.existsSync(mp4) || runningPid(mp4)) return;
  const args = [path.join(root, 'scripts/blender.mjs'), specFile, mp4, '--atomic', '--resume', '--seconds', String(o.seconds), '--fps', String(o.fps ?? 30),
    '--res', o.res, '--samples', String(o.samples ?? 3), ...(o.up ? ['--up', o.up] : [])];
  const log = fs.openSync(mp4 + '.log', 'a');
  const ch = spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log] });
  fs.writeFileSync(lockOf(mp4), String(ch.pid)); ch.unref();
  console.log(`blender: full render started in the background (pid ${ch.pid}, log ${path.relative(root, mp4 + '.log')})`);
}

/** Draft stand-in: `keys` frames at 360x640 (4 spp), each held for dur/keys seconds. */
export function makeDraft(specFile, draftMp4, o, keys = o.keys ?? 3) {
  if (fs.existsSync(draftMp4)) return draftMp4;
  const n = Math.round(o.seconds * (o.fps ?? 30)), fr = Array.from({ length: keys }, (_, k) => Math.max(1, Math.round(1 + (n - 1) * (k + 0.5) / keys)));
  const t0 = Date.now();
  const dir = renderBlender(specFile, draftMp4, { ...o, res: o.draftRes ?? (o.res && Number(o.res.split('x')[0]) > Number(o.res.split('x')[1]) ? '640x360' : '360x640'), samples: 4, up: undefined, frames: fr.join(','), resume: true, quiet: true });
  const list = path.join(dir, 'list.txt'), hold = o.seconds / keys;
  fs.writeFileSync(list, fr.map((f) => `file 'f${String(f).padStart(4, '0')}.png'\nduration ${hold.toFixed(3)}`).join('\n') + `\nfile 'f${String(fr.at(-1)).padStart(4, '0')}.png'\n`);
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `fps=${o.fps ?? 30},format=yuv420p`, '-t', String(o.seconds), '-c:v', 'libx264', '-crf', '20', draftMp4], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('draft encode failed: ' + r.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`blender: draft (${keys} key frames) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return draftMp4;
}

/** render.mjs: replace draft sources by the finished Blender mp4 (wait for / start it as needed). Returns number swapped. */
export async function resolveBlenderAssets(job, log = console.log) {
  let n = 0;
  for (const a of Object.values(job.assets ?? {})) {
    const b = a.blender; if (!b || a.src === b.final) continue;
    if (!fs.existsSync(b.final)) {
      const pid = runningPid(b.final);
      if (pid) {
        log(`blender: waiting for the background render of ${path.basename(b.final)} (pid ${pid}; ctrl-c is safe, it resumes)...`);
        let last = '', said = 0;
        while (runningPid(b.final) && !fs.existsSync(b.final)) {
          await new Promise((r) => setTimeout(r, 5000));
          const now = progressText(blenderProgress(b.final)); if (now !== last && Date.now() - said > 14000) { log(`  ${path.basename(b.final)}: ${now}`); last = now; said = Date.now(); }
        }
      }
      if (!fs.existsSync(b.final)) { log(`blender: rendering ${path.basename(b.final)} now (resumes finished frames)...`); renderBlender(b.spec, b.final, { ...b.opts, resume: true }); }
    }
    a.src = b.final; n++;
  }
  return n;
}

/** renders of the version before this one that nobody needs any more (a changed scene) are stopped: they would only slow down the new ones */
export function stopUnneeded(before, after) {
  const of = (j) => new Set([...JSON.stringify(j ?? {}).matchAll(/"([^"]*[\\/]blender[\\/][0-9a-f]{12}\.mp4)"/g)].map((m) => path.resolve(m[1]))), now = of(after), stopped = [];
  for (const f of of(before)) { if (now.has(f)) continue; let pid = 0; try { pid = Number(fs.readFileSync(lockOf(f), 'utf8')); } catch { continue; } if (!(pid > 1)) continue;
    try { process.kill(-pid, 'SIGTERM'); stopped.push(path.basename(f)); } catch { /* has just finished */ } fs.rmSync(lockOf(f), { force: true }); }
  return stopped;
}
