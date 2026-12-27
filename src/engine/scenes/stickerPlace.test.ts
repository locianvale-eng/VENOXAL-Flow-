import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { autoSize, saneSize, settle, standBox, STAY, type PlaceItem } from './stickerPlace';
import { personOf, PEOPLE, peopleCredits } from './people';
import { facesRight, fileOf, findSticker, REAL, STICKER_NAMES, stickerProblem } from './stickers';

const frame = { x: 20, y: 200, w: 1040, h: 1200 }, at = (x: number, y: number, h = 200, w = 200) => ({ x, y, w, h });
const hits = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test('a sticker with room stays exactly where the story puts it', () => { assert.deepEqual(settle([{ at: [at(500, 800)] }], [[]], frame, 10), [STAY]); });
test('a sticker goes off a name, and the name stays free at every moment', () => {
  const s = [at(500, 800), at(560, 840)], names = [[{ x: 380, y: 690, w: 260, h: 60 }], [{ x: 440, y: 730, w: 260, h: 60 }]], [m] = settle([{ at: s }], names, frame, 10);
  assert.ok(m.dx || m.dy); s.forEach((q, i) => assert.ok(!hits(standBox(q, m), names[i][0])));
});
test('stickers at one place move apart, also with labels, and stay in the picture', () => {
  const items: PlaceItem[] = Array.from({ length: 5 }, () => ({ at: [{ ...at(150, 420), label: { w: 180, h: 60 } }] })), m = settle(items, [[]], frame, 8), b = m.map((x, i) => standBox(items[i].at[0]!, x));
  b.forEach((x, i) => { assert.ok(x.x >= 19 && x.y >= 199 && x.x + x.w <= 1061 && x.y + x.h <= 1401, JSON.stringify(x)); b.slice(i + 1).forEach((y) => assert.ok(!hits(x, y))); });
});
test('what travels or is fixed is not moved: the others make room', () => { const [a, b] = settle([{ at: [at(500, 800)] }, { fixed: true, at: [at(500, 800)] }], [[]], frame, 8); assert.deepEqual(b, STAY); assert.ok(a.dx || a.dy); });
test('stickers that are never there together may use the same place; the choice is always the same', () => {
  const it: PlaceItem[] = [{ at: [at(500, 800), null] }, { at: [null, at(500, 800)] }]; assert.deepEqual(settle(it, [[], []], frame, 8), [STAY, STAY]);
  const x: PlaceItem[] = [{ at: [at(500, 800)] }, { at: [at(520, 810)] }]; assert.deepEqual(settle(x, [[]], frame, 8), settle(x, [[]], frame, 8));
});
test('sizes: big when alone, smaller among many, never too small to see', () => { assert.ok(autoSize(1) > autoSize(2) && autoSize(3) > autoSize(7)); assert.equal(saneSize(0.2), 0.75); assert.equal(saneSize(1.3), 1.3); });

test('every realistic picture has its file, its name and an entry in the source list', () => {
  const list = JSON.parse(fs.readFileSync('scripts/stickers/real/list.json', 'utf8')), photos = JSON.parse(fs.readFileSync('scripts/stickers/real/photos.json', 'utf8')); assert.ok(REAL.size >= 60);
  for (const n of REAL) { assert.ok(STICKER_NAMES.includes(n), n); assert.ok(fs.statSync(`public/stickers/real/${n}.webp`).size > 2000, n); assert.ok(list[n]?.own || /^(ph|ob):/.test(list[n]?.from) || /^(CC0|Public domain)$/.test(photos[n]?.licence), n); }
  for (const n of STICKER_NAMES) assert.ok(REAL.has(n) || fs.existsSync(`public/stickers/${n}.svg`), n);
  assert.match(fileOf({ name: 'cannon' }).url, /real\/cannon\.webp$/); assert.match(fileOf({ name: 'cannon', drawn: true }).url, /stickers\/cannon\.svg$/); assert.equal(fileOf({ name: 'question' }).kind, 'drawn'); assert.equal(findSticker('knight'), 'knight'); assert.ok(facesRight('train') && !facesRight('train', true));
});
test('famous people come as old paintings with their source', () => {
  assert.ok(PEOPLE.length >= 50); for (const p of PEOPLE) { assert.ok(fs.existsSync(`public/people/${p.id}.webp`), p.id); assert.match(p.page, /^commons\.wikimedia\.org\/wiki\/File:/); }
  assert.equal(personOf('Mehmed the Conqueror')?.name, 'Mehmed II'); assert.equal(personOf('Sultan Mehmed II')?.name, 'Mehmed II'); assert.equal(personOf('Simon Bolivar')?.name, 'Simón Bolívar'); assert.equal(personOf('Peter'), null); assert.equal(personOf(''), null); assert.equal(stickerProblem('Napoleon'), '');
  assert.equal(fileOf({ name: 'Napoleon' }).kind, 'photo'); const c = peopleCredits([{ elements: [{ type: 'banner', name: 'Mehmed II' }, { type: 'sticker', name: 'crown' }, { type: 'banner', name: 'Napoleon', image: 'own.jpg' }] }]); assert.equal(c.length, 1); assert.match(c[0], /Gentile Bellini, 1480\. Public domain/);
});

test('an overlay lying at the top pushes the sticker below the arrow, not under the overlay', () => {
  const wave = { x: 170, y: 302, w: 128, h: 77 }, arrow = [80, 120, 160, 200, 240, 280].map((x) => ({ x, y: 245, w: 40, h: 40 })), tag = { x: 30, y: 88, w: 235, h: 62 }, frame = { x: 9, y: 88, w: 415, h: 365 };
  const [m] = settle([{ at: [wave] }], [[...arrow, tag]], frame, 4), b = standBox(wave, m);
  assert.ok(b.y > tag.y + tag.h, JSON.stringify(b)); assert.ok(b.y + b.h <= frame.y + frame.h + 1);
});
