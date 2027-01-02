import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TARGET_LUFS, TARGET_MUSIC_ONLY, buildAudio, buildAudioTwoPass, measureLevels, targetFor } from './lib/audio.mjs';
import { storyScore } from './lib/music.mjs';
import { MAX_CUT, STING_LIMIT, cutsFor, earOf, smoothChain } from './lib/smooth.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smooth-')), run = (a) => spawnSync('ffmpeg', a, { encoding: 'utf8', maxBuffer: 1 << 26 }).stderr;
const make = (name, expr, af = 'anull') => { const f = path.join(dir, `${name}.wav`); run(['-y', '-f', 'lavfi', '-i', `aevalsrc='${expr}':d=24:s=48000`, '-af', af, f]); return f; };
const LOW = '0.2*sin(2*PI*330*t)+0.1*sin(2*PI*660*t)', gentle = make('gentle', LOW), shrill = make('shrill', `${LOW}+0.16*sin(2*PI*3300*t)*gt(mod(t,2),1.5)`), jumpy = make('jumpy', `(${LOW})*(0.15+0.85*gt(t,12))`);
const mixed = (entries, stem) => { const levels = measureLevels(entries, 24, run), a = buildAudio(entries, 24, { loudnorm: false, levels, stem }), f = path.join(dir, `mix${Math.random()}.wav`); run(['-y', '-f', 'lavfi', '-i', 'color=c=black:s=16x16:d=24', ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, f]); return f; };
const music = (file) => [{ role: 'music', file, start: 0, fadeOut: false }];

test('a shrill track is heard as shrill and gets softer, a gentle one keeps its tone', () => {
  const g = earOf(gentle), s = earOf(shrill); expect(g.sting).toBeLessThan(STING_LIMIT); expect(s.sting).toBeGreaterThan(STING_LIMIT + 5);
  expect(cutsFor(g)).toEqual([0, 0]); expect(cutsFor({ sting: 10, air: 10 })).toEqual(MAX_CUT); expect(smoothChain(g).join()).not.toContain('equalizer'); expect(smoothChain(null)).toEqual([]);
  expect(earOf(mixed(music(shrill))).sting).toBeLessThan(s.sting - 6);
}, 60000);
test('loud and quiet passages come nearer to each other', () => { const was = earOf(jumpy).range; expect(was).toBeGreaterThan(12); expect(earOf(mixed(music(jumpy))).range).toBeLessThan(was - 5); }, 60000);
test('two tracks have their own filters in one graph', () => { const m = [...music(shrill), { ...music(gentle)[0], start: 12 }]; m[0].duration = 12; expect(earOf(mixed(m))).not.toBe(null); }, 60000);
test('music without a voice is softer than a spoken video', () => {
  expect(targetFor(music(gentle))).toBe(TARGET_MUSIC_ONLY); expect(targetFor([...music(gentle), { role: 'voice', file: 'v' }])).toBe(TARGET_LUFS); expect(targetFor([{ role: 'sfx', file: 's' }])).toBe(TARGET_LUFS);
  const a = buildAudioTwoPass(music(shrill), 24, run), out = run(['-hide_banner', '-nostats', '-f', 'lavfi', '-i', 'color=c=black:s=16x16:d=24', ...a.inArgs, '-filter_complex', `${a.filter};[aout]ebur128[z]`, '-map', '[z]', '-f', 'null', '-']), I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(out.slice(out.lastIndexOf('Summary:')))[1]); expect(Math.abs(I - TARGET_MUSIC_ONLY)).toBeLessThan(1);
}, 60000);
test('a gentle track is chosen before a shrill one', () => { const k = { mid: -3, rise: 2, drop: null, low: 0.1 }; expect(storyScore({ ...k, sting: -20 })).toBe(storyScore(k)); expect(storyScore({ ...k, sting: -7 })).toBe(storyScore(k) - 8); });
