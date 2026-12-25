// Second, small copy of a video: under a size in MB (1 MB = 1,000,000 bytes, as Drive shows it), as sharp as that allows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** bits for picture and sound, and the short side of the picture they are enough for. null: too long for this size */
export function planCopy(seconds, mb, w, h) {
  const total = (mb * 0.965 * 8e6) / seconds, audio = total > 700e3 ? 128e3 : total > 300e3 ? 96e3 : total > 130e3 ? 48e3 : 32e3, video = Math.min(total - audio, 6e6); if (video < 45e3) return null;
  const short = Math.min(w, h), side = [1080, 720, 540, 360, 240].find((s) => s <= short && video >= { 1080: 2.6e6, 720: 0.9e6, 540: 0.45e6, 360: 0.2e6, 240: 0 }[s]) ?? short, k = side / short, even = (x) => Math.round((x * k) / 2) * 2;
  return { video: Math.round(video), audio, width: even(w), height: even(h) };
}
export function smallCopy(src, out, mb = 7) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', src], { encoding: 'utf8' }); let j; try { j = JSON.parse(probe.stdout); } catch { j = {}; } const v = j.streams?.[0], sec = Number(j.format?.duration); if (!v || !(sec > 0)) throw new Error(`${src} is not a video that can be read`);
  let p = planCopy(sec, mb, v.width, v.height); if (!p) throw new Error(`${(sec / 60).toFixed(0)} minutes do not fit into ${mb} MB. Give more room, for example --mb ${Math.ceil((sec * 200e3) / 8e6)}.`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-')), tmp = path.join(path.dirname(path.resolve(out)), `.${path.basename(out)}.${process.pid}.mp4`);
  try {
    for (let k = 0; k < 4; k++) {
      const common = ['-y', '-loglevel', 'error', '-i', src, '-vf', `scale=${p.width}:${p.height}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-b:v', String(p.video), '-maxrate', String(p.video * 2), '-bufsize', String(p.video * 3), '-passlogfile', path.join(dir, 'p')];
      for (const a of [[...common, '-pass', '1', '-an', '-f', 'null', '-'], [...common, '-pass', '2', '-c:a', 'aac', '-b:a', String(p.audio), '-movflags', '+faststart', tmp]]) { const r = spawnSync('ffmpeg', a, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`the small copy could not be made: ${r.stderr.trim().split('\n').at(-1)}`); }
      const bytes = fs.statSync(tmp).size; if (bytes < mb * 1e6) { fs.renameSync(tmp, out); return { bytes, ...p, note: Math.min(p.width, p.height) < 540 ? `the video is long, so the small copy is only ${p.width}x${p.height}` : '' }; }
      p = { ...p, video: Math.round((p.video * mb * 0.95e6) / bytes) };
    }
    throw new Error(`the small copy did not get under ${mb} MB`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(tmp, { force: true }); }
}
