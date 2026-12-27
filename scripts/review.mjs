#!/usr/bin/env node
// Phone review page: ONE self-contained HTML file (no server). Every scene = short looping preview + narration,
// a comment box and an OK / change toggle. "Export feedback" downloads (or copies) a JSON you paste back to Claude.
//   node scripts/review.mjs job.json [review.html] [--seconds 4] [--fps 6] [--width 360]
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { openJob } from './lib/renderer.mjs';
import { segmentRanges } from './lib/segcache.mjs';

const argv = process.argv.slice(2), opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? Number(argv[i + 1]) : d; };
const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--'));
const [jobFile, out = 'review.html'] = pos;
if (!jobFile) { console.error('usage: review.mjs job.json [review.html] [--seconds 4] [--fps 6] [--width 360]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8')), maxS = opt('seconds', 4), fps = opt('fps', 6), width = opt('width', 360);
const r = await openJob(job, { scale: 1 });
const dur = r.info.duration, W = r.info.width ?? 1080, H = r.info.height ?? 1920;
await r.close();
const scale = width / W;
const rv = await openJob(job, { scale });
const ranges = segmentRanges(job.project, dur);
const meta = job.scenes ?? [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-'));
const scenes = [];
for (const [i, [a, b]] of ranges.entries()) {
  const len = Math.min(b - a, maxS), n = Math.max(2, Math.round(len * fps)), d = path.join(tmp, 's' + i);
  fs.mkdirSync(d);
  for (let k = 0; k < n; k++) fs.writeFileSync(path.join(d, `f${String(k).padStart(4, '0')}.png`), await rv.frame(Math.min(a + (k / fps) + 0.01, dur - 0.01)));
  const mp4 = path.join(tmp, `s${i}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(d, 'f%04d.png'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-crf', '30', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
  scenes.push({ i: i + 1, start: +a.toFixed(2), end: +b.toFixed(2), type: meta[i]?.type ?? '', narration: meta[i]?.narration ?? '', video: fs.readFileSync(mp4).toString('base64') });
  fs.rmSync(d, { recursive: true, force: true });
}
await rv.close();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const title = job.project?.title ?? 'Video';
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Review - ${esc(title)}</title><style>
body{margin:0;background:#111;color:#eee;font:16px/1.4 system-ui,sans-serif}header{position:sticky;top:0;background:#000;padding:10px 14px;z-index:5;display:flex;gap:8px;align-items:center}
header h1{font-size:16px;margin:0;flex:1}button{background:#ffd23f;color:#000;border:0;border-radius:8px;padding:10px 14px;font-weight:700;font-size:15px}
.scene{margin:14px;background:#1d1d1d;border-radius:14px;padding:12px}.scene.change{outline:2px solid #ff5a5f}.scene.ok{outline:2px solid #3ddc84}
video{width:100%;max-width:360px;display:block;margin:0 auto;border-radius:10px;background:#000}.meta{color:#999;font-size:13px;margin:8px 0 2px}
.nar{margin:6px 0 10px;font-size:15px}.tg{display:flex;gap:8px;margin-bottom:8px}.tg button{flex:1;background:#333;color:#eee}.tg button.on.ok{background:#3ddc84;color:#000}.tg button.on.change{background:#ff5a5f;color:#000}
textarea{width:100%;box-sizing:border-box;min-height:60px;border-radius:8px;border:1px solid #444;background:#111;color:#eee;padding:8px;font-size:15px}#msg{padding:0 14px;color:#9f9}</style></head><body>
<header><h1>${esc(title)}</h1><button id="ex">Export feedback</button></header><div id="msg"></div><div id="list"></div>
<script>
const SCENES=${JSON.stringify(scenes.map(({ video, ...s }) => s))},VIDEOS=${JSON.stringify(scenes.map((s) => s.video))},TITLE=${JSON.stringify(title)},KEY='review:'+TITLE;
const state=JSON.parse(localStorage.getItem(KEY)||'{}'),list=document.getElementById('list');
const save=()=>localStorage.setItem(KEY,JSON.stringify(state));
SCENES.forEach((s,k)=>{const st=state[s.i]=state[s.i]||{status:'',comment:''};const d=document.createElement('div');d.className='scene '+st.status;
d.innerHTML='<video loop muted playsinline controls autoplay></video><div class="meta">Scene '+s.i+' · '+s.start+'s–'+s.end+'s · '+s.type+'</div><div class="nar"></div><div class="tg"><button data-s="ok">OK</button><button data-s="change">Needs change</button></div><textarea placeholder="Comment for this scene…"></textarea>';
d.querySelector('video').src='data:video/mp4;base64,'+VIDEOS[k];d.querySelector('.nar').textContent=s.narration;const ta=d.querySelector('textarea');ta.value=st.comment;
const paint=()=>{d.className='scene '+st.status;d.querySelectorAll('.tg button').forEach(b=>b.className=b.dataset.s===st.status?'on '+b.dataset.s:'')};paint();
d.querySelectorAll('.tg button').forEach(b=>b.onclick=()=>{st.status=st.status===b.dataset.s?'':b.dataset.s;paint();save()});ta.oninput=()=>{st.comment=ta.value;save()};list.appendChild(d)});
document.getElementById('ex').onclick=async()=>{const data={video:TITLE,exported:new Date().toISOString(),scenes:SCENES.map(s=>({scene:s.i,start:s.start,end:s.end,narration:s.narration,status:state[s.i].status||'unreviewed',comment:state[s.i].comment}))};
const txt=JSON.stringify(data,null,2),m=document.getElementById('msg');try{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:'application/json'}));a.download='feedback.json';document.body.appendChild(a);a.click();a.remove();m.textContent='feedback.json downloaded'}catch(e){m.textContent=''}
try{await navigator.clipboard.writeText(txt);m.textContent+=' · copied to clipboard'}catch(e){if(!m.textContent){const t=document.createElement('textarea');t.value=txt;t.style.minHeight='200px';document.body.appendChild(t);m.textContent='Copy this text:'}}};
</script></body></html>`;
fs.writeFileSync(out, html);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${out} (${(html.length / 1048576).toFixed(1)} MB, ${scenes.length} scenes, ${maxS}s max each)`);
