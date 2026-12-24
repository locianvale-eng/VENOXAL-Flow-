// Reads a story.json. File names in it may be written relative to the story file or to the current folder.
import fs from 'node:fs'; import path from 'node:path';
const FILE = /\.(m4a|mp3|wav|ogg|opus|aac|flac|png|jpe?g|webp|svg|mp4|mov|webm|glb|gltf|fbx|obj|blend|json|geojson|hdr|exr|ttf|otf|woff2?|srt)$/i;
export function besideStory(x, dir) {
  if (Array.isArray(x)) return x.map((v) => besideStory(v, dir)); if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, besideStory(v, dir)]));
  if (typeof x !== 'string' || x.length > 300 || !FILE.test(x) || /^[a-z]+:\/\//i.test(x) || path.isAbsolute(x) || fs.existsSync(x)) return x; const f = path.join(dir, x); return fs.existsSync(f) ? f : x;
}
export const readStory = (file) => besideStory(JSON.parse(fs.readFileSync(file, 'utf8')), path.dirname(path.resolve(file)));
