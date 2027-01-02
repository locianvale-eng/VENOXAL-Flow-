import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Library } from './lib/library.mjs';
import { checkSound, chosenSfx, KIND, sfxEntries, soundMarks } from './lib/sfx.mjs';

const root = path.resolve(import.meta.dirname, '../library'), lib = new Library(root), NEW = ['heartbeat', 'siren', 'scream', 'laugh', 'skid', 'brake', 'breathing'], db = (x) => 20 * Math.log10(x);
test('seven new sounds, each with several recordings that are equally loud', () => {
  for (const k of NEW) { const all = chosenSfx(lib, k); expect(all.length).toBeGreaterThan(2); expect(checkSound(lib, k)).toBe(''); for (const i of all) { expect(i.license).toBe('cc0'); expect(i.tags).toEqual(['sfx', k]); expect(Math.abs(db(soundMarks(lib, i).loud) + 16)).toBeLessThan(2.5); } }
});
test('in a video they play as loud as each other, and as long as asked', () => {
  const got = sfxEntries(lib, NEW.map((kind, i) => ({ t: i * 8, kind, own: true }))); expect(got.map((e) => e.kind)).toEqual(NEW); const levels = got.map((e) => db(e.volume * soundMarks(lib, lib.get(e.id)).loud)); expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(3);
  const [h] = sfxEntries(lib, [{ t: 1, kind: 'heartbeat', own: true, dur: 9 }], { seed: 1 }); expect(h.duration ?? 9).toBeLessThanOrEqual(9); expect(h.loop).toBe(undefined);
});
test('only a recording under one second is repeated', () => {
  const one = (sec) => { const l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'snd-'))), file = path.join(l.root, 'a.wav'); Bun.spawnSync(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', `sine=d=${sec}`, file]); l.add({ id: 'a', type: 'audio', title: 'a', file: 'a.wav', license: 'cc0', source: 't', tags: ['sfx', 'skid'], kinds: ['skid'] }); return l; };
  const s = sfxEntries(one(0.5), [{ t: 1, kind: 'skid', own: true, dur: 2 }]); expect(s[0]).toMatchObject({ loop: true, duration: 2 }); const l = sfxEntries(one(1.5), [{ t: 1, kind: 'skid', own: true, dur: 4 }]); expect(l[0].loop).toBe(undefined);
  expect(sfxEntries(one(0.5), [{ t: 1, kind: 'skid' }, { t: 2, kind: 'skid' }]).length).toBe(2); expect(sfxEntries(one(1.5), [{ t: 1, kind: 'skid' }, { t: 2, kind: 'skid' }]).length).toBe(1);
});
test('a pack of the person comes before ours, and nothing sounds by itself', () => {
  const l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'snd-'))), ours = chosenSfx(lib, 'siren')[0]; fs.copyFileSync(lib.filePath(ours), path.join(l.root, 'o.ogg')); fs.copyFileSync(lib.filePath(ours), path.join(l.root, 'p.ogg'));
  l.items.push({ ...ours, file: 'o.ogg', starter: true }, { ...ours, id: 'mine', file: 'p.ogg', kinds: undefined, starter: undefined }); expect(sfxEntries(l, [{ t: 0, kind: 'siren', own: true }])[0].id).toBe('mine'); expect(NEW.every((k) => KIND[k].asked)).toBe(true);
  for (const [k, v] of Object.entries(KIND)) if (!NEW.includes(k)) expect(v.tags.some((t) => NEW.includes(t))).toBe(false);
});
