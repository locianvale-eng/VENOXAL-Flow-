#!/usr/bin/env node
// Thumbnail / cover frame at full resolution.
//   node scripts/thumb.mjs job.json --at 12.4 out.png [--size 1080x1920|1280x720] [--title "BIG TEXT\nsecond line"] [--title-color #FFD60A]
//        [--title-y 22] [--circle x,y,r] [--arrow x1,y1,x2,y2] [--brand venoxal-geo] [--captions]
// Positions are % of the frame. 1280x720 re-frames the project as 16:9 (map scenes re-render for the new frame; clips are cover-cropped).
import './lib/brief.mjs';
import fs from 'node:fs';
import { openJob } from './lib/renderer.mjs';
import { loadBrand } from './lib/brand.mjs';

const argv = process.argv.slice(2), flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--'));
const [jobFile, out] = pos;
if (!jobFile || !out || flag('at') === undefined) { console.error('usage: thumb.mjs job.json --at 12.4 out.png [--size 1080x1920|1280x720] [--title "TEXT"] [--circle x,y,r] [--arrow x1,y1,x2,y2] [--brand name] [--captions]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
const size = flag('size'), t = Number(flag('at'));
const es = job.project.exportSettings ??= {};
if (size === '1280x720') { es.aspectRatio = '16:9'; es.resolution = '720p'; }
else if (size === '1080x1920') { es.aspectRatio = '9:16'; es.resolution = '1080p'; }
else if (size) { console.error('--size: 1080x1920 or 1280x720'); process.exit(2); }
const brand = flag('brand') ? loadBrand(flag('brand')) : null;
if (!argv.includes('--captions')) for (const tr of job.project.tracks) if (tr.type === 'text') tr.clips = [];
for (const tr of job.project.tracks) if (tr.type === 'overlay') tr.clips = tr.clips.filter((c) => !/^(clip_brandfx)$/.test(c.id));   // no intro banner on a still
// the picture carries one text: the big one. Titles of the scene itself would stand under it
const bare = (m) => { for (; m; m = m.after?.spec) for (const k of ['title', 'subtitle', 'kicker']) delete m[k]; };
if (flag('title')) for (const a of Object.values(job.assets ?? {})) if (a.kind === 'procedural-scene' && a.spec?.scene === 'map') bare(a.spec);
const items = [], num = (s) => s.split(',').map(Number);
if (flag('circle')) { const [x, y, r] = num(flag('circle')); items.push({ type: 'circle', at: [x, y], r: r ?? 10, t: 0, color: flag('callout-color') ?? '#FFD60A', width: 14, draw: 0.2 }); }
if (flag('arrow')) { const [x1, y1, x2, y2] = num(flag('arrow')); items.push({ type: 'arrow', from: [x1, y1], to: [x2, y2], t: 0, color: flag('callout-color') ?? '#FFD60A', width: 16, draw: 0.2 }); }
if (flag('title')) items.push({ type: 'title', text: flag('title').replace(/\\n/g, '\n'), at: [50, Number(flag('title-y') ?? (es.aspectRatio === '16:9' ? 50 : 22))], size: Number(flag('title-size') ?? (es.aspectRatio === '16:9' ? 11 : 19)), color: flag('title-color') ?? brand?.colors?.accent ?? '#FFD60A', stroke: '#000', glow: 'rgba(0,0,0,0.8)', font: brand?.fonts?.title, t: 0, fade: 0.01 });
if (brand?.logo?.file) { items.push({ type: 'logo', src: brand.logo.file, position: brand.logo.position, size: brand.logo.size, opacity: 1, margin: brand.logo.margin, t: 0, fade: 0.01 }); }
if (items.length) {
  const tmpl = job.project.tracks.find((x) => x.type === 'video').clips[0], ot = job.project.tracks.find((x) => x.type === 'overlay');
  job.assets ??= {}; job.assets.thumbfx = { id: 'thumbfx', name: 'thumb', kind: 'procedural-fx', duration: 20, spec: { items } };
  ot.clips.push({ ...tmpl, id: 'clip_thumbfx', kind: 'overlay', trackId: ot.id, assetId: 'thumbfx', name: 'thumb', startTime: Math.max(0, t - 5), duration: Math.min(10, job.project.duration - Math.max(0, t - 5)), sourceDuration: 20, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', trans: undefined, cam: undefined, remap: undefined, opacity: 1, blendMode: 'source-over' });
  // items animate from their own t: start them 5 s before the chosen frame so everything is settled
  items.forEach((i) => { i.t = 0; });
}
const r = await openJob(job, { scale: 1 });
const png = await r.frame(Math.min(t, r.info.duration - 0.01));
await r.close();
fs.writeFileSync(out, png);
console.log(`wrote ${out} (${r.info.width}x${r.info.height}) at ${t}s`);
