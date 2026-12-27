#!/usr/bin/env node
// Animals cut out of free photos and drawings (photos.json: CC0 or public domain only): node scripts/stickers/real/photos.mjs [name ...]
// Fetches the picture from Wikimedia Commons, removes its background with the app's own cut-out and writes public/stickers/real/<name>.webp.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutOut } from '../../lib/cutout.mjs';
import { visionPython } from '../../lib/vision.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..'), work = process.env.STICKER_WORK || '/tmp/sticker-models', out = path.join(root, 'public/stickers/real');
const list = JSON.parse(fs.readFileSync(path.join(here, 'photos.json'), 'utf8')), names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(list);
const py = (args) => { const r = spawnSync(visionPython(), args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr.slice(-600)); return r.stdout; };
const CROP = 'import sys;from PIL import Image,ImageOps;a,b=sys.argv[1:3];c=[float(x) for x in sys.argv[3:]];i=ImageOps.exif_transpose(Image.open(a)).convert("RGB");w,h=i.size;i.crop((int(c[0]*w),int(c[1]*h),int(c[2]*w),int(c[3]*h))).save(b,quality=95)';
const SAVE = 'import sys;from PIL import Image;i=Image.open(sys.argv[1]).convert("RGBA");i=i.crop(i.getchannel("A").point(lambda a:255 if a>8 else 0).getbbox());i.thumbnail((480,480),Image.LANCZOS);i.save(sys.argv[2],quality=84,method=6)';
for (const n of names) {
  const x = list[n]; if (!x) throw new Error(`photos.json has no "${n}"`);
  const raw = path.join(work, 'photos', n, '0.jpg'), cut = path.join(work, `${n}-part.jpg`);
  if (!fs.existsSync(raw)) py([path.join(here, 'commons.py'), path.join(work, 'photos'), '1', `${n}=${x.file}`]);
  py(['-c', CROP, raw, cut, ...(x.crop ?? [0, 0, 1, 1]).map(String)]);
  py(['-c', SAVE, cutOut(cut, { what: 'thing' }).files[0], path.join(out, `${n}.webp`)]); console.log(n, 'done');
}
const own = JSON.parse(fs.readFileSync(path.join(here, 'list.json'), 'utf8')), all = { ...own, ...list }, have = fs.readdirSync(out).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)).sort();
fs.writeFileSync(path.join(root, 'src/engine/scenes/realStickers.json'), JSON.stringify({ right: Object.keys(all).filter((n) => all[n].right).sort(), names: have }));
