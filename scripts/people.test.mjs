import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { attachPeople, movesOf, need, readyPerson } from './lib/people.mjs';
import { fetchSteps, workspace } from './lib/repos.mjs';
const lib = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-')), man = path.join(dir, 'assets/people/man'); fs.mkdirSync(man, { recursive: true }); fs.mkdirSync(path.join(dir, 'assets/grounds')); const clips = {}; for (const m of ['walk', 'run', 'idle', 'wave']) for (const c of [10, 50]) { clips[`${m}-${c}`] = { loop: 1 }; for (let i = 0; i < 16; i++) fs.writeFileSync(path.join(man, `${m}-${c}-${String(i).padStart(2, '0')}.avif`), ''); }
  fs.writeFileSync(path.join(man, 'people.json'), JSON.stringify({ sides: 16, cams: [10, 50], clips })); fs.writeFileSync(path.join(dir, 'assets/grounds/grounds.json'), JSON.stringify({ snow: { file: 'snow.webp', u: 1 } })); return dir; };
test('a scene gets only the moves it shows, read where they are', () => {
  const dir = lib(), s = attachPeople({ scene: 'cutout', model: 'farmer', acts: [{ t: 0, do: 'wave' }], ground: 'snow' }, [dir]); expect(Object.keys(s.who.files)).toEqual(['wave-10', 'wave-50', 'idle-10', 'idle-50']); expect(s.who.files['wave-10'][3]).toBe(path.join(dir, 'assets/people/man/wave-10-03.avif')); expect(s.picture).toMatchObject({ image: path.join(dir, 'assets/grounds/snow.webp'), u: 1 });
  expect(movesOf({ from: 'A', to: 'B' })).toEqual(['idle', 'walk', 'run']); const m = attachPeople({ scene: 'map', elements: [{ type: 'flag', at: 'India' }, { type: 'person', at: 'India' }] }, [dir]); expect(m.elements[0].who).toBeUndefined(); expect(Object.keys(m.elements[1].who.files)).toHaveLength(2);
});
test('a person without ready pictures: one clear line names who is shown instead, never another person in silence', () => {
  const dir = lib(), heard = [], who = (w, d = [dir]) => readyPerson(w, d, (l) => heard.push(l)).name; expect(who('young indian man')).toBe('man'); expect(heard).toHaveLength(1); expect(heard[0]).toMatch(/no ready pictures of "young indian man" yet, "man" is shown instead.*shot\.walk/); who('tourist'); expect(heard[1]).toMatch(/"tourist" yet, "man" is shown instead/);
  fs.cpSync(path.join(dir, 'assets/people/man'), path.join(dir, 'assets/people/youngindianman'), { recursive: true }); heard.length = 0; expect(who('young indian man')).toBe('youngindianman'); expect(who('man')).toBe('man'); expect(heard).toEqual([]); expect(() => readyPerson('man', [])).toThrow(/npm run repos/);
});
test('a small copy of the library fetches pictures when they are needed', () => {
  const dir = lib(), f = 'assets/people/man/talk-10-00.avif', asked = []; const git = (d, ...a) => { asked.push(a.join(' ')); if (a[0] === 'config') return { stdout: 'true\n', status: 0 }; fs.writeFileSync(path.join(dir, f), ''); return { status: 0 }; };
  expect(need(dir, [f], git)).toBe(1); expect(asked[1]).toBe('sparse-checkout add /assets/people/man/talk-10-*.avif'); expect(need(dir, [f], git)).toBe(0); expect(() => need(dir, ['x.avif'], () => ({ stdout: '', status: 0 }))).toThrow(/missing/);
  expect(fetchSteps(workspace().library, '/x').map((s) => s.join(' ')).join('\n')).toMatch(/filter=blob:none[\s\S]*!\/assets\/people/);
});
test('"oldman" and "old man" are the same person, and the list names people with the words that work', () => {
  const dir = lib(), man = path.join(dir, 'assets/people/man'), old = path.join(dir, 'assets/people/oldman'); fs.cpSync(man, old, { recursive: true }); expect(['oldman', 'old man', 'grandpa'].map((w) => readyPerson(w, [dir]).name)).toEqual(['oldman', 'oldman', 'oldman']); expect(() => readyPerson('camel', [dir])).toThrow(/only of: man, old man\./);
});
