// Cut-outs: a photo or a video without its background, made once and kept in library/media/cutout. Used by the scene field "cutout",
// the map element "cutout" and 3D shots. The models are downloaded on first use and are never part of the repository.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVision } from './vision.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const MODELS_DIR = path.join(os.homedir(), '.venoxal/models');
/** all of them allow commercial use of what they make; RVM's own code and weights are GPL-3.0, so it is fetched, not shipped */
export const MODELS = {
  thing: { file: 'birefnet_lite.onnx', name: 'BiRefNet-lite', licence: 'MIT', mb: 224, sha: '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333', url: 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/main/onnx/model.onnx' },
  light: { file: 'u2net.onnx', name: 'U2-Net', licence: 'Apache-2.0', mb: 168, sha: '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491', url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx' },
  person: { file: 'rvm.onnx', name: 'Robust Video Matting', licence: 'GPL-3.0', mb: 15, sha: '88d4531297118f595bf2fd60f6f566aec2e559393802d1f436c380f0cbbd2828', url: 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx' },
};
/** BiRefNet-lite was measured at 7.5 GB; with less than this free (and a little room for the rest of the machine) the system would kill it */
export const FULL_NEEDS_MB = 8600;
/** free memory in MB: what the system can hand out, or what the container is still allowed to take. VENOXAL_FREE_MB overrides it */
export function freeMemoryMB(env = process.env) {
  if (env.VENOXAL_FREE_MB) return Number(env.VENOXAL_FREE_MB);
  let free = os.freemem() / 1048576; const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  const m = read('/proc/meminfo').match(/MemAvailable:\s+(\d+)/); if (m) free = Number(m[1]) / 1024; else if (process.platform === 'darwin') free = os.totalmem() / 1048576 * .6;   // macOS counts its caches as used
  for (const [max, now] of [['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory.current'], ['/sys/fs/cgroup/memory/memory.limit_in_bytes', '/sys/fs/cgroup/memory/memory.usage_in_bytes']]) { const a = Number(read(max)), b = Number(read(now)); if (a > 0 && a < 2 ** 50) free = Math.min(free, (a - b) / 1048576); }
  return Math.round(free);
}
export const WHAT = ['auto', 'thing', 'person', 'green'];
export const CUTOUT_FIELDS = ['src', 'file', 'what', 'at', 'h', 't', 'dur', 'from', 'seconds', 'loop', 'anim', 'behind', 'behindColor', 'behindFont', 'behindAt', 'shadow', 'match', 'flip', 'opacity', 'alive'];
export const ANIMS = ['rise', 'pop', 'left', 'right', 'fade', 'none'];
const isPhoto = (f) => /\.(png|jpe?g|webp|bmp|tiff?|avif)$/i.test(f), sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

export function fetchModel(kind, say = console.log) {
  const m = MODELS[kind], f = path.join(MODELS_DIR, m.file); if (fs.existsSync(f)) return f;
  fs.mkdirSync(MODELS_DIR, { recursive: true }); say(`cut-out: fetching ${m.name} (${m.mb} MB, ${m.licence}), only once...`);
  const r = spawnSync('curl', ['-fsSL', '--retry', '3', '-o', `${f}.part`, m.url], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`the model ${m.name} could not be downloaded (${(r.stderr || String(r.error ?? '')).trim().slice(0, 160)}). Put it at ${f} by hand: ${m.url}`);
  if (sha(`${f}.part`) !== m.sha) { fs.rmSync(`${f}.part`); throw new Error(`the file for ${m.name} is not the one that was checked (wrong checksum); it was thrown away`); }
  fs.renameSync(`${f}.part`, f); return f;
}

/** { files, fps, w, h, how, cut:[left, right, bottom] } of a photo or video without its background */
export function cutOut(file, { what = 'auto', from, seconds } = {}, say = console.log) {
  if (!fs.existsSync(file)) throw new Error(`the file ${file} is not there`);
  if (!WHAT.includes(what)) throw new Error(`"what" is one of ${WHAT.join(', ')}, got "${what}"`);
  const st = fs.statSync(file), code = sha(path.join(root, 'scripts/lib/cutout.py')).slice(0, 8), base = { photo: isPhoto(file), what, ...(from ? { from } : {}), ...(seconds && !isPhoto(file) ? { seconds } : {}) };
  const dirOf = (light) => path.join(root, 'library/media/cutout', createHash('sha1').update(JSON.stringify([path.basename(file), st.size, Math.round(st.mtimeMs), light ? { ...base, light } : base, code])).digest('hex').slice(0, 14)), done = (d) => fs.existsSync(path.join(d, 'info.json'));
  const gb = (mb) => (mb / 1024).toFixed(1), make = (light) => {
    const dir = dirOf(light), tmp = `${dir}.part`; if (done(dir)) return dir;
    if (what !== 'green') { fetchModel(light ? 'light' : 'thing', say); if (!base.photo) fetchModel('person', say); }
    say(`cut-out: ${path.basename(file)}${base.photo ? '' : ` (a video; people take about 0.3 s per frame, other things about ${light ? 0.5 : 3} s)`}...`);
    fs.rmSync(tmp, { recursive: true, force: true }); try { runVision('cutout.py', [file, tmp, JSON.stringify({ ...base, light, models: MODELS_DIR })]); } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
    fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(tmp, dir);
    const i = JSON.parse(fs.readFileSync(path.join(dir, 'info.json'))); say(`cut-out: ${path.basename(file)} done with ${i.how}, ${i.w} x ${i.h}${i.n > 1 ? `, ${i.n} frames, edge flicker ${(i.flicker * 100).toFixed(2)} %` : ''}`); return dir;
  };
  let dir = dirOf(false);
  if (!done(dir)) {
    const free = freeMemoryMB(), light = what !== 'green' && free < FULL_NEEDS_MB;
    if (light) say(`cut-out: ${gb(free)} GB of memory are free, BiRefNet-lite needs ${gb(FULL_NEEDS_MB)} GB, so the light model U2-Net (Apache-2.0) is used; fine hair can come out softer`);
    try { dir = make(light); } catch (e) {
      if (!e.outOfMemory || light || what === 'green') throw e;   // another program took the memory in the meantime
      say(`cut-out: the memory ran out with BiRefNet-lite, trying again with the light model U2-Net (Apache-2.0)`); dir = make(true);
    }
  }
  const i = JSON.parse(fs.readFileSync(path.join(dir, 'info.json'))); return { ...i, files: fs.readdirSync(dir).filter((f) => f.startsWith('f_')).sort().map((f) => path.join(dir, f)) };
}

// bun (the tests) reads TypeScript by itself, node needs tsx
const { aliveProblem } = process.versions.bun ? await import('../../src/engine/scenes/alive.ts') : await (await import('tsx/esm/api')).tsImport('../../src/engine/scenes/alive.ts', import.meta.url);
/** what is wrong with a scene's "cutout", in words */
export function cutoutProblems(list, where, exists = fs.existsSync) {
  const out = []; if (list === undefined) return out;
  if (!Array.isArray(list)) return [`${where}: "cutout" is a list such as [{"src":"cat.jpg","at":[50,90],"h":45}].`];
  list.forEach((c, i) => {
    const at = `${where}, cutout ${i + 1}`, f = c.src ?? c.file; for (const k of Object.keys(c)) if (!CUTOUT_FIELDS.includes(k)) out.push(`${at}: does not know "${k}". It takes: ${CUTOUT_FIELDS.join(', ')}.`);
    { const bad = aliveProblem(c.alive, false); if (bad) out.push(`${at}: ${bad}`); }
    if (!f) out.push(`${at}: needs "src", a photo or a video.`); else if (!exists(f)) out.push(`${at}: the file ${f} is not there.`);
    if (c.at !== undefined && !(Array.isArray(c.at) && c.at.length === 2 && c.at.every(Number.isFinite))) out.push(`${at}: "at" is where it stands, [x, y] in % of the frame.`);
    if (c.what !== undefined && !WHAT.includes(c.what)) out.push(`${at}: "what" is one of ${WHAT.join(', ')}.`); if (c.anim !== undefined && !ANIMS.includes(c.anim)) out.push(`${at}: "anim" is one of ${ANIMS.join(', ')}.`);
  });
  return out;
}
/** overlay items for the renderer */
export const buildCutouts = (list, say) => list.map((c) => { const { src, file, what, from, seconds, ...rest } = c, k = cutOut(path.resolve(src ?? file), { what, from, seconds }, say); return { ...rest, type: 'cutout', files: k.files, fps: k.fps, w: k.w, hpx: k.h, cut: k.cut }; });
