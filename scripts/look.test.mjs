import { test, expect } from 'bun:test';
import { PictureMeter, gather, placementProblems, sharpness, textLines, unseenPlaces } from './lib/look.mjs';
import { groundAt, needsOf } from '../src/engine/scenes/probe.ts';

const T = (text, x, y, w = 0.3, o = {}) => ({ text, x, y, w, h: 0.03, size: 0.035, a: 1, caption: false, ...o }), F = (texts, models = [], n = 5) => Array.from({ length: n }, (_, i) => ({ t: i * 0.2, texts: structuredClone(texts), models })), kinds = (r) => r.map((p) => p.kind);
const O = { step: 0.2 };
test('texts on each other are found; words of one line, glow copies and faint or quick texts are not', () => {
  expect(kinds(placementProblems(F([T('Berlin', 0.3, 0.4), T('Warsaw', 0.4, 0.41)]), O))).toEqual(['overlap']);
  expect(placementProblems(F([T('Berlin', 0.3, 0.4, 0.2), T('Wall', 0.51, 0.4, 0.1), T('Berlin', 0.3, 0.4, 0.2)]), O)).toEqual([]);
  expect(textLines([T('Berlin', 0.3, 0.4, 0.2), T('Wall', 0.51, 0.4, 0.1)])).toMatchObject([{ text: 'Berlin Wall' }]);
  expect(placementProblems(F([T('Berlin', 0.3, 0.4), T('Warsaw', 0.4, 0.41, 0.3, { a: 0.3 })]), O)).toEqual([]);
  expect(placementProblems(F([T('Berlin', 0.3, 0.4), T('Warsaw', 0.4, 0.41)], [], 1), O)).toEqual([]);
});
test('names on a model, ships on land, cars on water, cut texts, captions under the Shorts buttons', () => {
  const ship = { name: 'ship', x: 0.3, y: 0.38, w: 0.2, h: 0.1, a: 1, needs: 'sea', on: 'sea' };
  expect(kinds(placementProblems(F([T('Suez', 0.3, 0.42)], [ship]), O))).toEqual(['text on model']);
  expect(kinds(placementProblems(F([], [{ ...ship, on: 'land' }]), O))).toEqual(['wrong ground']); expect(placementProblems(F([], [{ ...ship, on: 'coast' }]), O)).toEqual([]);
  expect(kinds(placementProblems(F([], [{ ...ship, name: 'car', needs: 'land' }]), O))).toEqual(['wrong ground']);
  expect(kinds(placementProblems(F([T('A long title', 0.8, 0.2, 0.4)]), O))).toEqual(['cut off']);
  expect(kinds(placementProblems(F([T('words', 0.3, 0.9, 0.3, { caption: true })]), O))).toEqual(['caption zone']); expect(placementProblems(F([T('words', 0.3, 0.9, 0.3, { caption: true })]), { ...O, portrait: false })).toEqual([]);
});
test('ground: only clear cases, every vehicle knows where it belongs', () => {
  const W = 10, H = 10, g = new Uint8Array(100).fill(1); for (let y = 0; y < 10; y++) for (let x = 5; x < 10; x++) g[y * W + x] = 0;
  expect([groundAt(g, W, H, [-90, 0]), groundAt(g, W, H, [90, 0]), groundAt(g, W, H, [1, 0])]).toEqual(['sea', 'land', 'coast']); expect(['ship', 'plane', 'truck'].map(needsOf)).toEqual(['sea', 'any', 'land']);
});
test('spoken places that are never on the picture', () => {
  const say = 'So Austria blamed Serbia, not Reading.'.split(' ').map((text, i) => ({ text, t: i * 0.4 })), known = (n) => ({ Austria: { name: 'Austria', main: true }, Serbia: { name: 'Serbia', main: true } })[n];
  const r = unseenPlaces(say, F([T('AUSTRIA', 0.3, 0.3), T('Austria blamed Serbia', 0.2, 0.6, 0.5, { caption: true })]), known); expect(r.map((p) => p.text)).toEqual(['"Serbia" is spoken, but its name is not on the picture']);
});
test('pictures: standing still, nearly empty and one-frame jumps, but no alarm for a normal pan', () => {
  const w = 48, h = 80, pic = (f) => { const b = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.fill(f(x, y), (y * w + x) * 3, (y * w + x) * 3 + 3); return b; }, tex = (s, add = 0) => pic((x, y) => 90 + 60 * Math.sin((x + s) / 4) * Math.cos(y / 5) + add);
  const run = (f, n = 60) => { const m = new PictureMeter(w, h, 30); for (let i = 0; i < n; i++) m.add(f(i)); return kinds(m.problems()); };
  expect(run((i) => tex(i * 0.3))).toEqual([]); expect(run(() => tex(0))).toEqual(['frozen']); expect(run((i) => pic(() => 100 + (i % 2)))).toContain('nearly empty'); expect(run((i) => tex(i * 0.1, i === 30 ? 60 : 0))).toEqual(['flicker']);
});
test('sharpness tells an enlarged picture from a sharp one, and flat pictures give no answer', () => {
  const w = 240, h = 240, r = (x, y) => ((Math.imul(x * 73856093 ^ y * 19349663, 0x5bd1e995) >>> 16) & 255), sharp = new Uint8Array(w * h), soft = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { sharp[y * w + x] = r(x >> 1, y >> 1); const X = Math.floor(x / 12), Y = Math.floor(y / 12), a = (x % 12) / 12, b = (y % 12) / 12; soft[y * w + x] = (r(X, Y) * (1 - a) + r(X + 1, Y) * a) * (1 - b) + (r(X, Y + 1) * (1 - a) + r(X + 1, Y + 1) * a) * b; }
  expect(sharpness(sharp, w, h)).toBeGreaterThan(0.45); expect(sharpness(soft, w, h)).toBeLessThan(0.296); expect(sharpness(new Uint8Array(w * h), w, h)).toBe(null); expect(gather([], 0.1, 1)).toEqual([]);
});
test('flags on each other, a name on a flag and a flag cut off by the edge are errors; a filled country may carry its own name', () => {
  const fl = (name, x, y, o = {}) => ({ name, kind: 'pole', x, y, w: 0.12, h: 0.05, a: 1, ...o }), G = (flags, texts = []) => F(texts).map((f) => ({ ...f, flags }));
  expect(kinds(placementProblems(G([fl('Denmark', 0.4, 0.4), fl('Sweden', 0.45, 0.41)]), O))).toEqual(['flags overlap']); expect(placementProblems(G([fl('Denmark', 0.4, 0.4), fl('Sweden', 0.6, 0.41)]), O)).toEqual([]);
  expect(kinds(placementProblems(G([fl('Denmark', 0.4, 0.4)], [T('Oslo', 0.42, 0.41)]), O))).toEqual(['flags overlap']); expect(kinds(placementProblems(G([fl('Denmark', 0.95, 0.4)]), O))).toEqual(['cut off']);
  const cap = T('words here', 0.2, 0.62, 0.6, { caption: true, h: 0.08 }), at = (y, more) => placementProblems(G([fl('Egypt', 0.4, y, { w: 0.2, h: 0.1, ...more })], [cap]), O).map((p) => `${p.kind} ${p.level}`);
  expect(at(0.61, { kind: 'fill', said: true })).toEqual(['under captions bad']); expect(at(0.61, { kind: 'area', said: true })).toEqual(['under captions bad']); expect(at(0.61, { kind: 'area' })).toEqual([]); expect(at(0.61, { kind: 'fill' })).toEqual(['under captions note']); expect(at(0.3, { kind: 'fill', said: true })).toEqual([]);
  expect(placementProblems(G([fl('Denmark', 0.3, 0.3, { kind: 'fill', w: 0.4, h: 0.3 })], [T('Denmark', 0.35, 0.4)]), O)).toEqual([]);
});
