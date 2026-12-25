// Sound effects: (1) an original synthesized pack (ffmpeg, our own sounds -> licence cc0, no downloads),
// (2) library lookup by tag (Freesound/etc. items the user fetched), (3) the event -> sfx mapper used by story.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { KIND, vehicleSound } from './sounds.mjs';
export { KIND, vehicleSound };

// name -> ffmpeg lavfi source + filters.  All are generated, so they are ours (cc0) and work offline.
export const SYNTH = {
  whoosh_s: { tags: ['whoosh', 'swoosh', 'transition'], dur: 0.6, src: 'anoisesrc=d=0.6:c=pink:r=44100:a=0.7', af: 'bandpass=f=1800:w=1.4,afade=t=in:d=0.22,afade=t=out:st=0.22:d=0.38,aecho=0.6:0.5:25:0.3' },
  whoosh_m: { tags: ['whoosh', 'swoosh', 'transition', 'camera'], dur: 1.0, src: 'anoisesrc=d=1.0:c=pink:r=44100:a=0.8', af: 'bandpass=f=1200:w=1.6,afade=t=in:d=0.38,afade=t=out:st=0.38:d=0.62,aecho=0.6:0.5:35:0.3' },
  whoosh_l: { tags: ['whoosh', 'swoosh', 'camera', 'big'], dur: 1.6, src: 'anoisesrc=d=1.6:c=brown:r=44100:a=1.0', af: 'bandpass=f=700:w=1.8,afade=t=in:d=0.7,afade=t=out:st=0.7:d=0.9,aecho=0.6:0.5:50:0.3,volume=1.6' },
  pop: { tags: ['pop', 'ui', 'appear'], dur: 0.18, src: "aevalsrc='sin(2*PI*(1100-4200*t)*t)*exp(-t*28)':d=0.18:s=44100", af: 'volume=0.9' },
  click: { tags: ['click', 'key', 'typing', 'ui'], dur: 0.05, src: "aevalsrc='(random(0)*2-1)*exp(-t*220)':d=0.05:s=44100", af: 'highpass=f=1800,volume=0.8' },
  tick: { tags: ['tick', 'counter', 'ui'], dur: 0.06, src: "aevalsrc='sin(2*PI*2400*t)*exp(-t*160)':d=0.06:s=44100", af: 'volume=0.6' },
  thud: { tags: ['thud', 'impact', 'hit'], dur: 0.7, src: "aevalsrc='sin(2*PI*(95-110*t)*t)*exp(-t*8)':d=0.7:s=44100", af: 'volume=1.4' },
  boom: { tags: ['boom', 'explosion', 'impact', 'big'], dur: 2.2, src: 'anoisesrc=d=2.2:c=brown:r=44100:a=1.0', af: 'lowpass=f=420,afade=t=in:d=0.02,afade=t=out:st=0.1:d=2.1,volume=3.0' },
  ding: { tags: ['ding', 'bell', 'highlight', 'ui'], dur: 1.2, src: "aevalsrc='(sin(2*PI*1320*t)+0.4*sin(2*PI*2640*t))*exp(-t*4)':d=1.2:s=44100", af: 'volume=0.5' },
  riser: { tags: ['riser', 'build', 'tension'], dur: 2.0, src: 'anoisesrc=d=2.0:c=white:r=44100:a=0.5', af: 'highpass=f=600,afade=t=in:d=1.9,afade=t=out:st=1.9:d=0.1' },
  splash: { tags: ['splash', 'water'], dur: 0.9, src: 'anoisesrc=d=0.9:c=white:r=44100:a=0.7', af: 'bandpass=f=3200:w=2,afade=t=in:d=0.02,afade=t=out:st=0.05:d=0.85' },
};

// the same sound a little lower and a little higher, so that it never comes twice in a row
for (const n of ['whoosh_s', 'whoosh_m', 'whoosh_l', 'pop', 'click', 'tick', 'thud', 'ding', 'splash', 'boom']) [0.88, 1.13].forEach((r, i) => { const s = SYNTH[n]; SYNTH[`${n}_${i + 2}`] = { ...s, dur: +(s.dur / r).toFixed(3), af: s.af.replace(/,?(volume=[\d.]+)$/, (m) => `,asetrate=${Math.round(44100 * r)},aresample=44100${m}`).replace(/^(?!.*asetrate)(.*)$/, `$1,asetrate=${Math.round(44100 * r)},aresample=44100`).replace(/^,/, '') }; });

export function synthesize(name, outFile) {
  const s = SYNTH[name];
  if (!s) throw new Error(`unknown synth sfx ${name}`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = outFile + '.tmp.wav';
  // one run makes the sound and measures its peak; the second brings every effect to a -3 dB peak, so volumes in KIND are meaningful and nothing clips
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-nostats', '-f', 'lavfi', '-i', s.src, '-af', `${s.af.replace(/,?volume=[\d.]+$/, '') || 'anull'},aresample=44100,aformat=channel_layouts=stereo,volumedetect`, '-ac', '2', '-ar', '44100', tmp], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg could not make the sound "${name}": ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`);
  const log = r.stderr;
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(log)?.[1] ?? -3);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-af', `volume=${(-3 - peak).toFixed(2)}dB`, outFile]);
  fs.rmSync(tmp);
}

/** Synth files differ byte-wise between ffmpeg versions/machines (random noise sources), so they are checked by
 *  format + duration instead of sha256. Returns null when OK, else the problem. */
export function checkSynthFile(full, dur) {
  if (!fs.existsSync(full)) return 'file missing';
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=format_name,duration:stream=codec_type,sample_rate,channels', '-of', 'json', full], { encoding: 'utf8' });
  if (r.error) return null;   // no ffprobe: can't check, don't fail (doctor reports ffmpeg itself)
  try {
    const j = JSON.parse(r.stdout); const st = (j.streams ?? []).find((x) => x.codec_type === 'audio');
    if (!/wav/.test(j.format?.format_name ?? '') || !st) return 'not a WAV audio file';
    if (dur && Math.abs(Number(j.format.duration) - dur) > 0.1) return `duration ${Number(j.format.duration).toFixed(2)} s, expected ${dur} s`;
    return null;
  } catch { return 'unreadable'; }
}

/** Make the whole synthesized pack and register it in the library (idempotent; force = regenerate all). */
export function ensureSynthPack(lib, { force = false } = {}) {
  const made = [];
  for (const [name, s] of Object.entries(SYNTH)) {
    const id = `sfx-synth-${name}`;
    const rec = lib.get(id);
    const full = path.join(lib.root, `media/sfx/${id}.wav`);
    if (!force && rec && !checkSynthFile(full, s.dur)) continue;
    synthesize(name, full);
    lib.add({ id, type: 'audio', title: `Synth ${name}`, file: `media/sfx/${id}.wav`, license: 'cc0', source: 'self-made (ffmpeg synth)', creator: 'Venoxal Flow', tags: ['sfx', ...s.tags], duration: s.dur, check: 'synth', sha256: null }, undefined);
    made.push(id);
  }
  return made;
}

const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-');
/** REAL recordings (the person's sound packs, Freesound ...) for a list of tags, best tag first; synth sounds are left out. */
export function poolSfx(lib, tags) {
  const items = lib.items.filter((i) => i.type === 'audio' && (i.tags ?? []).includes('sfx') && !['share-alike', 'blocked'].includes(i.risk) && !String(i.id).startsWith('sfx-synth-')), out = [];
  for (const tag of [].concat(tags).map(norm)) { for (const i of items) if (!out.includes(i) && i.tags.some((t) => norm(t) === tag) && fs.existsSync(lib.filePath(i))) out.push(i); if (out.length >= 3) break; }   // three to choose from are enough
  return out;
}
export function pickSfx(lib, tags, seed = 0) { const pool = poolSfx(lib, tags); return pool.length ? pool[Math.abs(Math.floor(seed)) % pool.length] : null; }

/** Where a recording really starts (many begin with silence), how loud it is and how long: {on, peak, rms, dur}. Kept in media/sfx/marks.json. */
export function soundMarks(lib, item) {
  const file = lib.filePath(item), at = path.join(lib.root, 'media/sfx/marks.json'), key = `${item.id}:${fs.statSync(file).size}`;
  let all = lib._marks; if (!all) { try { all = JSON.parse(fs.readFileSync(at, 'utf8')); } catch { all = {}; } lib._marks = all; }
  if (all[key]) return all[key];
  const R = 22050, r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(R), '-t', '20', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }), n = Math.floor((r.stdout?.length ?? 0) / 2);
  let peak = 0, sum = 0; const v = (i) => Math.abs(r.stdout.readInt16LE(i * 2)) / 32768; for (let i = 0; i < n; i++) { const x = v(i); if (x > peak) peak = x; sum += x * x; }
  let on = 0; while (on < n && v(on) < peak * 0.12) on++;
  all[key] = { on: +Math.max(0, on / R - 0.02).toFixed(3), peak: +peak.toFixed(4), rms: +Math.sqrt(sum / Math.max(1, n)).toFixed(4), dur: +(n / R).toFixed(2) };
  try { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(all)); } catch { /* only a cache */ }
  return all[key];
}

/** whoosh size from how far the camera moves (zoom delta in levels + pan distance in degrees). */
export function whooshFor(move) {
  const m = Math.abs(move.dzoom ?? 0) + (move.dist ?? 0) / 20;
  return m > 3 ? 'whoosh_l' : m > 1 ? 'whoosh_m' : 'whoosh_s';
}

/**
 * events: [{t, kind, gain?, dur?}], kinds in sounds.mjs, or "vehicle:<name>". Returns audio entries (role sfx).
 * Never the same file twice in a row (also not for two different meanings), never machine-gun fire (gap per kind).
 */
export function sfxEntries(lib, events, { volume = 1, lead = 0.04, seed = 0, end = Infinity } = {}) {
  const last = {}, out = [], pools = {}, used = {}; let lastId = '';
  [...events].map((e) => (e.kind.startsWith('vehicle:') ? { ...e, kind: vehicleSound(e.kind.slice(8)) } : e)).sort((a, b) => a.t - b.t).forEach((e) => {
    const k = KIND[e.kind];
    if (!k || e.t - (last[e.kind] ?? -99) < k.gap) return;
    last[e.kind] = e.t;
    const pool = pools[e.kind] ??= (() => { const real = poolSfx(lib, k.tags); if (real.length || !k.synth) return real; return [k.synth, `${k.synth}_2`, `${k.synth}_3`].map((n) => lib.get(`sfx-synth-${n}`)).filter((i) => i && fs.existsSync(lib.filePath(i))); })();
    if (!pool.length) return;
    let n = (used[e.kind] = (used[e.kind] ?? seed) + 1), item = pool[n % pool.length];
    if (item.id === lastId && !k.bed) { item = pool[(n + 1) % pool.length]; if (pool.length > 1) used[e.kind]++; }
    if (item.id === lastId && k.synth && !k.bed) item = lib.get(`sfx-synth-${k.synth}`) ?? item;   // a single recording: the stand-in in between
    if (!k.bed) lastId = item.id;
    const synth = String(item.id).startsWith('sfx-synth-'), m = synth ? null : soundMarks(lib, item);
    // recordings differ a lot: single sounds are brought to the same peak as our own pack, backgrounds to the same average
    const level = !m ? 1 : k.bed ? Math.min(6, 0.09 / Math.max(0.002, m.rms), 0.9 / Math.max(0.05, m.peak)) : Math.min(8, 0.708 / Math.max(0.03, m.peak));
    const start = Math.max(0, e.t - (k.bed ? 0 : lead)), entry = { file: lib.filePath(item), role: 'sfx', start: +start.toFixed(3), volume: +(k.vol * volume * (e.gain ?? 1) * level).toFixed(3), id: item.id, kind: e.kind };
    if (k.bed) { const d = Math.min(e.dur ?? 4, end - start); if (d < 0.6) return; Object.assign(entry, { duration: +d.toFixed(3), fadeIn: 0.4, fadeOut: 0.6, ...(m.dur < d + 0.1 ? { loop: true } : {}) }); }
    else if (m) { const d = Math.min(k.max ?? 3, e.dur ?? Infinity, m.dur - m.on); if (m.on > 0.03) entry.offset = m.on; if (d < m.dur - m.on - 0.05) Object.assign(entry, { duration: +d.toFixed(3), fadeOut: +(e.kind === 'riser' ? 0.08 : Math.min(0.5, d * 0.4)).toFixed(3) }); }
    out.push(entry);
  });
  return out;
}

/** cut-aways: [background, opening sound] */
const CUT_SOUND = { mountain: ['bed:wind', 'rumble'], lake: ['bed:under', 'splash'], trench: ['bed:under', 'splash'], volcano: ['bed:lava', 'rumble'], iceberg: ['bed:ice', 'splash'], tunnel: ['bed:cave', 'train'], layers: ['bed:lava', 'rumble'], dam: ['bed:water', 'splash'], fence: ['bed:wind', 'thud'], island: ['bed:sea', 'splash'] };
/** 3D shots: [background, sound of the model (again every `every` seconds), every] */
const SHOT_SOUND = { plane: ['bed:wind', 'plane', 5], helicopter: ['bed:sea', 'helicopter', 5], ship: ['bed:sea', 'horn', 9], train: ['bed:wind', 'train', 5], trucks: ['bed:wind', 'truck', 4], submarine: ['bed:under', 'submarine', 3.5], caravan: ['bed:desert', 'camel', 4], soldiers: ['bed:wind', 'march', 5], walk: ['bed:wind', 'steps', 3.5], talk: ['bed:wind', null, 9], person: ['bed:wind', null, 9], explosion: ['bed:wind', null, 9], storm: ['bed:sea', 'thunder', 3.5] };
const num = (v) => (typeof v === 'number' ? v : null);
/** Sound events for one scene's visual (times are scene-local; add sceneStart). */
export function sceneEvents(visual, sceneStart = 0) {
  const ev = [], spec = visual?.spec ?? {};
  const at = (t, kind, gain) => { if (Number.isFinite(t)) ev.push({ t: sceneStart + t, kind, ...(gain ? { gain } : {}) }); };
  if (visual?.type === 'geo') {
    const cam = spec.camera ?? [];
    for (let i = 1; i < cam.length; i++) {
      const p = cam[i - 1], k = cam[i];
      const dzoom = Math.abs((k.zoom ?? 0) - (p.zoom ?? 0));
      const dist = Array.isArray(k.center) && Array.isArray(p.center) ? Math.hypot(k.center[0] - p.center[0], k.center[1] - p.center[1]) : 10;
      const size = whooshFor({ dzoom, dist }).slice(-1); // s|m|l
      const start = k.ease === 'kick' ? Math.max(0, k.t - (k.dur ?? 1.6) * 0.95) : p.t;
      if (dzoom > 0.3 || dist > 2) at(start, `move:${size}`);
    }
    for (const c of spec.countries ?? []) at(c.t ?? 0, 'ding');
    for (const p of spec.pins ?? []) at(p.t, 'pop');
    for (const r of spec.routes ?? []) at(r.t, 'move:s');
    for (const l of spec.labels ?? []) at(l.t, 'key');
    for (const g of spec.glowLines ?? []) { at(g.t, 'move:s'); if (g.morph) at(g.morph.t, 'move:m'); }
    for (const pr of spec.props ?? []) at(pr.t, pr.kind === 'burst' ? 'boom' : vehicleSound(pr.kind) ?? 'pop');
    for (const d of spec.decals ?? []) at(d.t, 'pop');
    for (const tn of spec.tints ?? []) at(tn.t ?? 0, 'ding');
    for (const a of spec.areas ?? []) at(a.t ?? 0, 'move:s', 0.8);
    for (const sp of spec.sprites ?? []) if (!sp.path) at(sp.t ?? 0, 'pop', 0.9);
    for (const sp of spec.sprites ?? []) if (sp.path && sp.t !== undefined) at(sp.t, 'move:s', 0.7);
    for (const c of spec.callouts ?? []) { at(c.t ?? 0, 'pop'); const n = (c.title ?? '').length + (c.value ?? '').length; const cps = c.typeCps ?? 24; for (let i = 0; i < Math.min(n, 40); i += 3) at((c.t ?? 0) + 0.15 + i / cps, 'type', 0.7); }
    for (const m of spec.models ?? []) at(m.t ?? 0, vehicleSound(m.kind ?? m.name ?? m.src ?? m.model) ?? 'pop', 0.8);
    for (const ins of spec.inserts ?? []) at(ins.t ?? 0, 'move:m', 0.8);
  } else if (visual?.type === 'blender' || visual?.type === '3d') {
    // camera moves between keys (map zoom/pitch change, orbit radius change, map -> orbit switch) and objects entering
    const cam = Array.isArray(spec.camera) ? spec.camera : spec.camera?.keys ?? [];
    const zoomOf = (k) => k.map ? k.map.zoom ?? 0 : k.orbit ? 20 - Math.log2(Math.max(1, k.orbit.radius ?? 100)) : null;
    for (let i = 1; i < cam.length; i++) {
      const p = cam[i - 1], k = cam[i], zp = zoomOf(p), zk = zoomOf(k);
      const dz = zp !== null && zk !== null ? Math.abs(zk - zp) : 1, dpitch = Math.abs((k.map?.pitch ?? 0) - (p.map?.pitch ?? 0)), sw = !!p.map !== !!k.map;
      const size = dz > 2.5 || sw ? 'l' : dz > 1 || dpitch > 20 ? 'm' : 's';
      if (dz > 0.3 || dpitch > 10 || sw) at(p.t ?? 0, `move:${size}`, 0.8);
    }
    const until = num(visual.dur) ?? num(spec.duration) ?? 6;
    for (const o of spec.objects ?? []) {
      if (o.kind === 'cut') {   // a cut-away: its own background, one opening sound, a key click for every word
        const [bed, hit] = CUT_SOUND[o.model] ?? []; if (bed) ev.push({ t: sceneStart, kind: bed, dur: until }); if (hit) at(0.15, hit, 0.7);
        for (const p of [...Object.values(o.parts ?? {}), ...(o.marks ?? [])]) at(num(p?.t) ?? NaN, 'key'); continue;
      }
      if (o.kind === 'shot') {
        const [bed, own, every] = SHOT_SOUND[o.model] ?? []; if (bed) ev.push({ t: sceneStart, kind: bed, dur: until }); if (o.model === 'storm') ev.push({ t: sceneStart, kind: 'bed:rain', dur: until });
        if (own) for (let t = 0.1; t < until - 1; t += every) at(t, own, 0.8); if (o.model === 'explosion') { const t = num(o.at) ?? Math.min(1, until * 0.2); at(t, 'boom', 1); at(t + 1.2, 'rumble', 0.6); }
        continue;
      }
      if (o.onWater) at(Math.max(0.05, o.t ?? 0), 'splash', 0.5);
      else if ((o.t ?? 0) > 0.05 && o.kind !== 'place') at(o.t, 'pop', 0.8);
    }
  } else if (visual?.type === 'infographic' || visual?.type === 'title') {
    for (const it of spec.items ?? [{ t: 0 }]) at(it.t ?? 0, it.kind === 'counter' ? 'ding' : 'pop');
  }
  return ev;
}
