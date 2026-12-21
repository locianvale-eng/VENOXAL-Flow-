// Sound effects: (1) an original synthesized pack (ffmpeg, our own sounds -> licence cc0, no downloads),
// (2) library lookup by tag (Freesound/etc. items the user fetched), (3) the event -> sfx mapper used by story.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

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

export function synthesize(name, outFile) {
  const s = SYNTH[name];
  if (!s) throw new Error(`unknown synth sfx ${name}`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = outFile + '.tmp.wav';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', s.src, '-af', s.af.replace(/,?volume=[\d.]+$/, '') || 'anull', '-ac', '2', '-ar', '44100', tmp]);
  // normalise every effect to a -3 dB peak so volumes in KIND are meaningful and nothing clips
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', tmp, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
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

/** A REAL recording (e.g. fetched from Freesound) for a tag, if the user has one; else null (synth pack is the fallback). */
export function pickSfx(lib, tag, seed = 0) {
  const pool = lib.items.filter((i) => i.type === 'audio' && (i.tags ?? []).includes(tag) && (i.tags ?? []).includes('sfx') && i.risk !== 'share-alike' && !String(i.id).startsWith('sfx-synth-') && fs.existsSync(lib.filePath(i)));
  return pool.length ? pool[Math.abs(Math.floor(seed)) % pool.length] : null;
}

/** whoosh size from how far the camera moves (zoom delta in levels + pan distance in degrees). */
export function whooshFor(move) {
  const m = Math.abs(move.dzoom ?? 0) + (move.dist ?? 0) / 20;
  return m > 3 ? 'whoosh_l' : m > 1 ? 'whoosh_m' : 'whoosh_s';
}

/**
 * events: [{t, kind}] with kind in: cut | pop | type | tick | thud | boom | splash | ding | riser | move:<size> .
 * Returns audio entries (role sfx).  perKind gives volume and min gap (s) so sounds never machine-gun.
 */
export const KIND = {
  cut: { tag: 'whoosh', synth: 'whoosh_s', vol: 0.5, gap: 0.3 },
  'move:s': { tag: 'whoosh', synth: 'whoosh_s', vol: 0.55, gap: 0.5 },
  'move:m': { tag: 'whoosh', synth: 'whoosh_m', vol: 0.6, gap: 0.5 },
  'move:l': { tag: 'whoosh', synth: 'whoosh_l', vol: 0.65, gap: 0.5 },
  pop: { tag: 'pop', synth: 'pop', vol: 0.55, gap: 0.12 },
  type: { tag: 'click', synth: 'click', vol: 0.35, gap: 0.045 },
  tick: { tag: 'tick', synth: 'tick', vol: 0.3, gap: 0.05 },
  thud: { tag: 'thud', synth: 'thud', vol: 0.7, gap: 0.3 },
  boom: { tag: 'boom', synth: 'boom', vol: 0.8, gap: 1 },
  splash: { tag: 'splash', synth: 'splash', vol: 0.5, gap: 0.5 },
  ding: { tag: 'ding', synth: 'ding', vol: 0.45, gap: 0.3 },
  riser: { tag: 'riser', synth: 'riser', vol: 0.5, gap: 2 },
};

export function sfxEntries(lib, events, { volume = 1, lead = 0.04 } = {}) {
  const last = {}, out = [];
  [...events].sort((a, b) => a.t - b.t).forEach((e, i) => {
    const k = KIND[e.kind];
    if (!k) return;
    if (e.t - (last[e.kind] ?? -9) < k.gap) return;
    last[e.kind] = e.t;
    const item = pickSfx(lib, k.tag, i) ?? lib.get(`sfx-synth-${k.synth}`);
    if (!item || !fs.existsSync(lib.filePath(item))) return;
    out.push({ file: lib.filePath(item), role: 'sfx', start: Math.max(0, +(e.t - lead).toFixed(3)), volume: +(k.vol * volume * (e.gain ?? 1)).toFixed(3), id: item.id, kind: e.kind });
  });
  return out;
}

const num = (v) => (typeof v === 'number' ? v : null);
/** Sound events for one scene's visual (times are scene-local; add sceneStart). */
export function sceneEvents(visual, sceneStart = 0) {
  const ev = [], spec = visual?.spec ?? {};
  const at = (t, kind, gain) => { if (num(t) !== null) ev.push({ t: sceneStart + t, kind, ...(gain ? { gain } : {}) }); };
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
    for (const l of spec.labels ?? []) at(l.t, 'pop');
    for (const g of spec.glowLines ?? []) { at(g.t, 'move:s'); if (g.morph) at(g.morph.t, 'move:m'); }
    for (const pr of spec.props ?? []) at(pr.t, pr.kind === 'burst' ? 'boom' : pr.kind === 'ship' ? 'splash' : 'pop');
    for (const d of spec.decals ?? []) at(d.t, 'pop');
    for (const tn of spec.tints ?? []) at(tn.t ?? 0, 'ding');
    for (const a of spec.areas ?? []) at(a.t ?? 0, 'move:s', 0.8);
    for (const sp of spec.sprites ?? []) if (!sp.path) at(sp.t ?? 0, 'pop', 0.9);
    for (const sp of spec.sprites ?? []) if (sp.path && sp.t !== undefined) at(sp.t, 'move:s', 0.7);
    for (const c of spec.callouts ?? []) { at(c.t ?? 0, 'pop'); const n = (c.title ?? '').length + (c.value ?? '').length; const cps = c.typeCps ?? 24; for (let i = 0; i < Math.min(n, 40); i += 3) at((c.t ?? 0) + 0.15 + i / cps, 'type', 0.7); }
    for (const m of spec.models ?? []) at(m.t ?? 0, 'pop', 0.8);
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
    for (const o of spec.objects ?? []) {
      if (o.onWater) at(Math.max(0.05, o.t ?? 0), 'splash', 0.5);
      else if ((o.t ?? 0) > 0.05 && o.kind !== 'place') at(o.t, 'pop', 0.8);
    }
  } else if (visual?.type === 'infographic' || visual?.type === 'title') {
    for (const it of spec.items ?? [{ t: 0 }]) at(it.t ?? 0, it.kind === 'counter' ? 'ding' : 'pop');
  }
  return ev;
}
