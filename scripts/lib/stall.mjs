// Never wait for nothing: when does a render that shows no new picture count as stuck, and why is it stuck.
import fs from 'node:fs';
import os from 'node:os';

/** seconds without a new picture after which a render is stopped (VENOXAL_STALL for tests) */
export const LIMIT = () => Number(process.env.VENOXAL_STALL) || 180;
/** how long this render may be silent: three minutes, or four times its usual picture when its pictures are that slow.
 *  While the scene is built (no picture yet) it may take ten minutes, as long as it computes. */
export const patience = (times, busy = true) => { if (!times.length) return busy ? Math.max(LIMIT(), LIMIT() * 10 / 3) : LIMIT(); const t = [...times].sort((a, b) => a - b)[times.length >> 1]; return Math.max(LIMIT(), 4 * t); };
/** { cpu: seconds used so far, state } of a process; null where the system does not say */
export function look(pid) { try { const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); return { state: f[0], cpu: (Number(f[11]) + Number(f[12])) / 100 }; } catch { return null; } }
const free = () => { try { return Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]) * 1024; } catch { return os.freemem(); } };
/** the reason in one sentence. busy = share of one core used lately */
export function why({ state, busy, mem = free(), total = os.totalmem(), disk } = {}) {
  if (state === 'T' || state === 't') return 'the program was paused from outside';
  if (disk !== undefined && disk < 50e6) return 'the disk is full: delete something, then run the same command again';
  if (mem < total * 0.04) return `the computer has no memory left (${Math.round(mem / 1e6)} MB free): close other programs or render fewer scenes at once`;
  if (busy !== undefined && busy < 0.05) return 'the program is waiting and computes nothing (a hung download, lock or driver)';
  return 'it computes, but one picture takes far too long: use a smaller "res" or fewer "samples" for this scene';
}
export const diskFree = (dir) => { try { const d = fs.statfsSync(dir); return d.bavail * d.bsize; } catch { return undefined; } };
