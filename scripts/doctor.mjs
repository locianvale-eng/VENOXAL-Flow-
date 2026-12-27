#!/usr/bin/env node
// One command to check the setup:  node scripts/doctor.mjs   (npm run doctor)
import './lib/brief.mjs';
import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { transcribeWords } from './lib/whisper.mjs';
import { hasVision } from './lib/vision.mjs';
import { findChromium } from './lib/chromium.mjs';
import { Library } from './lib/library.mjs';
import { FOUND, keysDir } from './lib/keys.mjs';
import { ensureSynthPack } from './lib/sfx.mjs';
import { blenderPython } from './blender.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0;
const row = (ok, name, note = '', required = true) => { console.log(`${ok ? '✅' : required ? '❌' : '⚠️ '} ${name}${note ? '  — ' + note : ''}`); if (!ok && required) bad++; };
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };

row(Number(process.versions.node.split('.')[0]) >= 18, 'Node', process.version);
const ff = sh('ffmpeg', ['-version']); row(!!ff, 'ffmpeg', ff ? ff.split('\n')[0].slice(0, 40) : 'install ffmpeg (needed to make the MP4)');
const ch = findChromium(); row(!!ch, 'Chrome/Chromium', ch || 'install Chrome, or set CHROMIUM_PATH');
row(fs.existsSync(path.join(root, 'node_modules')), 'dependencies', 'run: npm install  (or bun install)');
row(fs.existsSync(path.join(root, 'dist/render.html')), 'app built', 'first render builds it automatically', false);
const lib = new Library(path.join(root, 'library'));
try { ensureSynthPack(lib); } catch { /* ffmpeg missing: reported above */ } // synth SFX files are generated, not committed
const probs = lib.verify();
row(!probs.length, 'library', probs.length ? probs[0] : `${lib.items.length} items, licences OK`);
// keys: env or files in $VENOXAL_KEYS_DIR (default ~/.venoxal/keys); each found key gets one tiny request (value never printed)
const where = FOUND;
const probe = {
  pixabay: async (k) => (await fetch(`https://pixabay.com/api/?key=${k}&q=sea&per_page=3`)).status,
  pexels: async (k) => (await fetch('https://api.pexels.com/v1/search?query=sea&per_page=1', { headers: { Authorization: k } })).status,
  freesound: async (k) => (await fetch(`https://freesound.org/apiv2/search/text/?query=pop&page_size=1&token=${k}`)).status,
  gemini: async (k) => (await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': k } })).status,
  sketchfab: async (k) => (await fetch('https://api.sketchfab.com/v3/me', { headers: { Authorization: `Token ${k}` } })).status,
  nasa: async (k) => (await fetch(`https://api.nasa.gov/EPIC/api/natural?api_key=${k}`)).status,   // EPIC: lighter + more reliable than APOD
  datagov: async (k) => (await fetch(`https://api.gsa.gov/analytics/dap/v1.1/agencies/gsa/reports/site/data?api_key=${k}&limit=1`)).status,
  maptiler: async (k) => (await fetch(`https://api.maptiler.com/maps/streets-v2/style.json?key=${k}`)).status,
};
const { KEY_FILES } = await import('./lib/keys.mjs');
for (const [name, envVar] of Object.entries(KEY_FILES)) {
  if (!where[name]) { row(false, name, `no key (env ${envVar} or ${path.join(keysDir(), name)})`, false); continue; }
  let st; try { st = await Promise.race([probe[name](process.env[envVar]), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 8000))]); } catch (e) { st = null; }
  const ok = st != null && st >= 200 && st < 300, down = st != null && st >= 500;
  // 5xx = the service itself is down: the key was NOT tested, so don't blame it
  row(ok || down, name, `found in ${where[name]}; ` + (st == null ? 'could not reach the service (network blocked?)' : ok ? 'works' : down ? `service down (HTTP ${st}), key not tested - try again later` : `service answered HTTP ${st} (key wrong/expired?)`), false);
}
// word timings: really transcribe a 2-second file, an import alone does not show a broken decoder
{ const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-doctor-')), wav = path.join(dir, 't.wav');
  sh('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', '-ar', '16000', wav]);
  try { transcribeWords(wav, path.join(dir, 't.json'), { lang: 'en', model: process.env.WHISPER_MODEL || 'tiny', timeout: 180000 }); row(true, 'faster-whisper', 'word timings work (2 s test file transcribed)', false); }
  catch (e) { row(false, 'faster-whisper', e.message, false); }
  fs.rmSync(dir, { recursive: true, force: true }); }
row(hasVision(), 'OpenCV + ONNX Runtime', hasVision() ? 'tracking and cut-outs work' : 'not installed: "track" and "cutout" will not work; run: node scripts/setup-vision.mjs', false);
// Blender (bpy) for "type":"blender" scenes / scripts/blender.mjs (optional)
{ let py = null; try { py = blenderPython(); } catch { /* not installed */ }
  const ver = py ? sh(py, ['-c', 'import bpy; print(bpy.app.version_string)'])?.trim() : null;
  row(!!py, 'Blender (bpy)', py ? `bpy ${ver ?? '?'} via ${py}` : 'optional, for Blender scenes: python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy  (or BLENDER_PYTHON=/path/python)', false); }
// satellite pictures (sources "s2" and "landsat"): Python with rasterio, made by itself at the first use
{ const env = path.join(os.homedir(), '.venoxal/geoenv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), py = [process.env.VENOXAL_GEO_PYTHON, env, 'python3'].find((p) => p && sh(p, ['-c', 'import rasterio; print(rasterio.__version__)']));
  row(!!py, 'satellite pictures (rasterio)', py ? `via ${py}` : 'optional: installed by itself at the first close-up map', false); }
// C6: disk space (renders + Blender frames + tiles need room) and what the caches take
{ const dirSize = (d) => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? dirSize(p) : e.isFile() ? fs.statSync(p).size : 0; } } catch { /* missing */ } return n; };
  const gb = (b) => (b / 1e9).toFixed(b < 1e9 ? 2 : 1) + ' GB';
  let free = null; try { const st = fs.statfsSync(root); free = st.bavail * st.bsize; } catch { /* old node */ }
  row(free == null || free >= 3e9, 'disk space', free == null ? 'could not read' : `${gb(free)} free${free < 3e9 ? ' - less than 3 GB: renders/Blender frames may fail (node scripts/tiles.mjs prune, delete library/media/blender/*.frames, *.cache)' : ''}`, false);
  const tiles = dirSize(path.join(root, 'library/tiles')), media = dirSize(path.join(root, 'library/media'));
  row(true, 'caches', `tile cache ${gb(tiles)} (cap VENOXAL_TILE_CAP_MB, prune: node scripts/tiles.mjs prune), library media ${gb(media)} (blender ${gb(dirSize(path.join(root, 'library/media/blender')))})`, false); }
console.log(bad ? `\n${bad} problem(s) above must be fixed.` : '\nReady. Try: node scripts/render.mjs examples/shrine.job.json out.mp4 --max-seconds 3');
process.exit(bad ? 1 : 0);
