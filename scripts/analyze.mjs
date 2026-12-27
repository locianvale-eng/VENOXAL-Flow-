#!/usr/bin/env node
// Video analyzer: how is this video made, what to fix, and what rhythm to use for the next one.
//   node scripts/analyze.mjs video.mp4 [outdir] [--compare other.mp4] [--words words.json | --speech [lang]] [--json]
// Writes report.txt (short: read this), sheet.jpg (first 3 seconds + one picture per shot: look at this), analysis.json (all numbers)
// and plan.json (a story.json with the same rhythm, to be filled with your own words). Works for a video of an hour too.
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FrameMeter, THUMB, findCaptionBand, findCuts, findFrozen, readFrames, readSound, remarks, rhythmPlan, shotFacts, soundFacts, vocabulary, wordFacts } from './lib/videoAnalysis.mjs';

const { med, avg, r } = vocabulary;
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export async function analyze(file, { words = null } = {}) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' }));
  const v = probe.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), snd = probe.streams.find((s) => s.codec_type === 'audio');
  if (!v) throw new Error(`${file} has no picture track.`);
  const [a, b] = v.avg_frame_rate.split('/').map(Number), srcFps = a / (b || 1) || 30, turned = Math.abs(v.side_data_list?.find((s) => s.rotation)?.rotation ?? 0) % 180 === 90;
  const W = turned ? v.height : v.width, H = turned ? v.width : v.height, duration = Number(v.duration ?? probe.format.duration) || Number(probe.format.duration), fps = Math.min(12, srcFps);
  const h = Math.max(2, Math.round((THUMB * H) / W / 2) * 2), meter = new FrameMeter(THUMB, h, fps);
  const loud = snd ? new Promise((res) => { import('node:child_process').then(({ execFile }) => execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { maxBuffer: 1 << 28 }, (_e, _o, err) => { const s = err.slice(err.lastIndexOf('Summary:')); res({ lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(s)?.[1] ?? NaN), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(s)?.[1] ?? NaN) }); })); }) : null;
  const [, pcm] = await Promise.all([readFrames(file, { fps, height: h }, (f) => meter.add(f)), snd ? readSound(file) : null]);
  const cuts = findCuts(meter.diff, meter.hist, fps, { mix: meter.mix }), shots = shotFacts(cuts, duration), cutFrames = new Set(cuts.map((c) => Math.round(c * fps)));
  const inside = meter.diff.filter((_, i) => i > 0 && !cutFrames.has(i)), firstMove = meter.diff.findIndex((d, i) => i > 0 && d > 2.5);
  let sound = null;
  if (pcm?.length) {
    const s = soundFacts(pcm, 16000, duration), l = await loud, near = cuts.filter((c) => s.hits.some((t) => Math.abs(t - c) <= 0.13)).length;
    const { detectBeats } = process.versions.bun ? await import('../src/engine/beatDetection.ts') : await (await import('tsx/esm/api')).tsImport('../src/engine/beatDetection.ts', import.meta.url), beat = detectBeats(pcm.subarray(0, 16000 * 180), 16000);
    sound = { lufs: Number.isFinite(l.lufs) ? l.lufs : null, truePeak: Number.isFinite(l.peak) ? l.peak : null, silent: s.silent, cutsWithSound: cuts.length ? Math.round((near / cuts.length) * 100) : null, tempo: beat.confidence > 0.25 ? Math.round(beat.bpm) : null, curve: s.curve };
  }
  const out = { file: path.basename(file), duration: r(duration), size: `${W}x${H}`, vertical: H > W, fps: r(srcFps), shots, cuts,
    motion: { average: r(avg(inside)), typical: r(med(inside)), firstMove: firstMove < 0 ? null : r(firstMove / fps) }, frozen: findFrozen(meter.diff, fps),
    captions: findCaptionBand(meter.rowEdge, meter.rowChange, meter.n, THUMB), light: { average: r(avg(meter.light)), colour: r(avg(meter.sat)), palette: meter.palette() }, sound, voice: wordFacts(words, duration) };
  out.remarks = remarks(out); return out;
}

export function report(a) {
  const s = a.shots, L = [
    `${a.file}: ${clock(a.duration)}, ${a.size}, ${a.fps} fps`,
    `Shots: ${s.shots}, typically ${s.median} s (shortest ${s.shortest}, longest ${s.longest}), ${s.cutsPerMinute} cuts a minute, first cut ${s.firstChange === null ? 'none' : `at ${s.firstChange} s`}`,
    `Pace: cuts per ${s.pace.everySeconds} s: ${s.pace.cuts.join(' ')}`,
    `Movement: ${a.motion.average < 1 ? 'calm' : a.motion.average < 4 ? 'steady' : 'busy'} (${a.motion.average}); standing still: ${a.frozen.length ? a.frozen.slice(0, 6).map(([x, y]) => `${clock(x)}-${clock(y)}`).join(', ') : 'never'}`,
    `Captions: ${a.captions ? `probably at ${a.captions.top}-${a.captions.bottom}% from the top` : 'none found'}`,
    `Colours: ${a.light.palette.join(' ')}, brightness ${Math.round(a.light.average * 100)}%, colour ${Math.round(a.light.colour * 100)}%`,
    a.sound ? `Sound: ${a.sound.lufs ?? '?'} LUFS, peak ${a.sound.truePeak ?? '?'} dB, ${a.sound.tempo ? `beat about ${a.sound.tempo} a minute` : 'no clear beat'}, ${a.sound.cutsWithSound ?? 0}% of cuts have a sound, silence: ${a.sound.silent.length ? a.sound.silent.slice(0, 6).map(([x, y]) => `${clock(x)}-${clock(y)}`).join(', ') : 'none'}` : 'Sound: none',
  ];
  if (a.voice) L.push(`Voice: ${a.voice.perMinute} words a minute, ${a.voice.wordsPerSentence} words a sentence, ${a.voice.questions} questions, first 3 s: "${a.voice.hook}"`);
  L.push('', ...a.remarks.map((x) => `${{ fix: 'FIX ', good: 'GOOD', idea: 'IDEA' }[x.kind]} ${x.at !== undefined ? clock(x.at) + ' ' : ''}${x.text}`));
  return L.join('\n');
}

export function compare(a, b) {
  const rows = [['', a.file, b.file], ['length', clock(a.duration), clock(b.duration)], ['typical shot', a.shots.median + ' s', b.shots.median + ' s'], ['cuts a minute', a.shots.cutsPerMinute, b.shots.cutsPerMinute], ['first cut', a.shots.firstChange ?? '-', b.shots.firstChange ?? '-'], ['movement', a.motion.average, b.motion.average],
    ['still picture', a.frozen.length + 'x', b.frozen.length + 'x'], ['captions at', a.captions ? a.captions.top + '%' : '-', b.captions ? b.captions.top + '%' : '-'], ['brightness', a.light.average, b.light.average], ['colour', a.light.colour, b.light.colour], ['loudness', a.sound?.lufs ?? '-', b.sound?.lufs ?? '-'], ['cuts with sound', (a.sound?.cutsWithSound ?? '-') + '%', (b.sound?.cutsWithSound ?? '-') + '%'], ['words a minute', a.voice?.perMinute ?? '-', b.voice?.perMinute ?? '-']];
  const w = [0, 1, 2].map((i) => Math.min(34, Math.max(...rows.map((x) => String(x[i]).length)))); return rows.map((x) => x.map((c, i) => String(c).slice(0, 34).padEnd(w[i])).join('  ')).join('\n');
}

/** first row: the first 3 seconds; then one picture per shot (at most 24, spread evenly) */
export function sheet(file, a, out) {
  const starts = [0, ...a.cuts], mids = starts.map((s, i) => s + a.shots.lengths[i] * 0.5), step = Math.max(1, mids.length / 24), shots = Array.from({ length: Math.min(24, mids.length) }, (_, i) => mids[Math.floor(i * step)]);
  const times = [...[0, 0.6, 1.2, 1.8, 2.4, 3].map((t) => Math.min(t, a.duration - 0.05)), ...shots.map((t) => Math.min(t, a.duration - 0.05))], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-an-')), w = a.vertical ? 200 : 320;
  try {
    times.forEach((t, i) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:-2`, path.join(dir, `${String(i).padStart(3, '0')}.png`)]));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', path.join(dir, '%03d.png'), '-vf', `tile=6x${Math.ceil(times.length / 6)}:padding=6:color=black`, '-frames:v', '1', '-q:v', '4', out]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return times;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), val = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; }, VAL = new Set(['--compare', '--words', '--speech']);
  const [file, dir = file ? file.replace(/\.\w+$/, '') + '-analysis' : ''] = argv.filter((x, i) => !x.startsWith('--') && !VAL.has(argv[i - 1]));
  if (!file) { console.error('usage: analyze.mjs video.mp4 [outdir] [--compare other.mp4] [--words words.json | --speech [en]] [--json]'); process.exit(2); }
  for (const f of [file, val('compare'), val('words')]) if (f && !fs.existsSync(f)) { console.error(`File not found: ${f}`); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true }); let words = val('words') ? JSON.parse(fs.readFileSync(val('words'), 'utf8')) : null;
  if (!words && argv.includes('--speech')) {
    const wav = path.join(dir, 'voice.wav'), wj = path.join(dir, 'words.json'), lang = /^[a-z]{2}$/.test(val('speech') ?? '') ? val('speech') : 'auto';
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav]); const p = spawnSync('python3', [fileURLToPath(new URL('./lib/whisper.py', import.meta.url)), wav, wj, lang], { encoding: 'utf8' });
    fs.rmSync(wav, { force: true }); if (p.status === 0) words = JSON.parse(fs.readFileSync(wj, 'utf8')); else console.error(`speech not read: ${(p.stderr ?? '').trim().split('\n').at(-1) || 'python3 is missing'}`);
  }
  try {
    const a = await analyze(file, { words }); let text = report(a);
    if (val('compare')) text += '\n\n' + compare(a, await analyze(val('compare')));
    sheet(file, a, path.join(dir, 'sheet.jpg'));
    const plan = { title: 'TODO', aspect: a.vertical ? '9:16' : '16:9', _rhythm: `Same rhythm as ${a.file}: fill "say" with your own words (about the given number) and pick a scene with "use" (node scripts/scenes.mjs).`, scenes: rhythmPlan(a).map((s) => ({ use: 'TODO', say: `TODO about ${s.words} words`, duration: s.seconds })) };
    fs.writeFileSync(path.join(dir, 'analysis.json'), JSON.stringify(a)); fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 1)); fs.writeFileSync(path.join(dir, 'report.txt'), text + '\n');
    console.log(argv.includes('--json') ? JSON.stringify(a) : `${text}\n\nfiles in ${dir}: report.txt, sheet.jpg (look at it), analysis.json, plan.json`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
