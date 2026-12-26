// The start of a track is chosen so that strong beats fall on the big moments.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dipGain } from './lib/audio.mjs';
import { beatTrack, biggest, bigMoments, BREATH, BREATH_EDGE, fitMusic, fitStart, onBeat } from './lib/musicfit.mjs';

const R = 11025;
/** a soft tone with drum hits at these seconds */
const track = (dur, hits) => { const b = Buffer.alloc(dur * R * 2); for (let i = 0; i < dur * R; i++) b.writeInt16LE(Math.round(900 * Math.sin(i * 0.3)), i * 2); for (const h of hits) for (let i = 0; i < R * 0.18; i++) { const p = Math.round(h * R) + i; if (p < dur * R) b.writeInt16LE(Math.round(15000 * Math.exp(-i / (R * 0.05)) * Math.sin(i * 0.06)), p * 2); } return beatTrack(b); };

test('beats are found where they are', () => { const { beat } = track(20, [3, 7.5, 12.25]); for (const h of [3, 7.5, 12.25]) assert.equal(onBeat(beat, 0, [{ t: h }]), 1, `${h}`); assert.equal(onBeat(beat, 0, [{ t: 5 }, { t: 9 }]), 0); });
test('the start that puts the beats on the moments wins', () => {
  const t = track(60, [2, 9, 17.3, 21.1, 26.8, 40]), moments = [{ t: 4, w: 2 }, { t: 7.8, w: 3 }, { t: 13.5, w: 1.6 }], r = fitStart(t, 20, moments, moments[1]); assert.ok(Math.abs(r.offset - 13.3) < 0.08, String(r.offset)); assert.equal(r.on, 3); assert.equal(r.before, 0);
  assert.ok(fitStart(t, 55, moments, null).offset <= 5, 'the track still lasts to the end');
});
test('big moments: hits and cuts, one per half second; the biggest is the strongest, late rather than early', () => {
  const m = bigMoments([{ t: 2, kind: 'pop' }, { t: 6, kind: 'hit' }, { t: 6.2, kind: 'ding' }, { t: 14, kind: 'hit' }, { t: 10, kind: 'move:l', land: 11 }], [0, 9], 20); assert.deepEqual(m.map((x) => x.t), [6, 9, 11, 14]); assert.equal(biggest(m, 20).t, 14); assert.equal(biggest([{ t: 1, w: 3 }], 20), null);
});
test('music entries: begin and breath are set, the choice of the person stays', () => {
  const read = () => track(60, [13.3 + 4, 13.3 + 7.8]), ev = [{ t: 4, kind: 'cut' }, { t: 7.8, kind: 'hit' }], one = () => [{ role: 'voice', file: 'v' }, { role: 'music', file: 'm', start: 0, loop: true }], a = one(), said = [];
  fitMusic(a, { events: ev, total: 12, read, log: (x) => said.push(x) }); assert.ok(Math.abs(a[1].offset - 13.3) < 0.08); assert.equal(a[1].loop, false); assert.deepEqual([a[1].dips[0].from, a[1].dips[0].why], [+(7.8 - BREATH + BREATH_EDGE).toFixed(3), 'breath']); assert.ok(a[1].dips[0].to < 7.8); assert.equal(a[0].dips, undefined); assert.match(said.join('\n'), /2 of 2 big moments/);
  const b = one(); b[1].offset = 5; fitMusic(b, { events: ev, total: 12, read, parts: [{ from: 5, breath: false }] }); assert.equal(b[1].offset, 5); assert.equal(b[1].dips, undefined);
  const c = one(); fitMusic(c, { events: ev, total: 12, read, big: 4 }); assert.equal(c[1].dips[0].from, 3.55);
});
test('the breath is a step back, not a drop-out: never under 0.35, faded over 0.15 s or more', () => {
  const a = [{ role: 'music', file: 'm', start: 0 }]; fitMusic(a, { events: [{ t: 7.8, kind: 'hit' }], total: 12, read: () => track(60, [20]) }); const d = a[0].dips[0], g = (t) => dipGain(a[0].dips, t);
  assert.ok(d.gain >= 0.35 && d.edge >= 0.15); let least = 1; for (let t = 0; t < 12; t += 0.01) { least = Math.min(least, g(t)); assert.ok(Math.abs(g(t + 0.01) - g(t)) < 0.05); } assert.ok(least >= 0.35); assert.equal(g(7.8), 1); assert.equal(g(6), 1);
});
test('the twist lies in the last third, and the natural build of the track lands on it', () => {
  assert.equal(biggest([{ t: 8, w: 3 }, { t: 14, w: 1.6 }], 20).t, 14, 'a cut in the last third beats an early boom'); assert.equal(biggest([{ t: 9, w: 3 }], 20).t, 9);
  const b = Buffer.alloc(90 * R * 2); for (let i = 0; i < 90 * R; i++) b.writeInt16LE(Math.round((i < 50 * R ? 1200 + 60 * (i / R) : 12000) * Math.sin(i * 0.3)), i * 2); const t = beatTrack(b);
  const r = fitStart(t, 30, [{ t: 5, w: 1.6 }], null, { twist: 20 }); assert.ok(Math.abs(r.offset + 20 - 50) < 1, String(r.offset)); assert.ok(r.build > 6);
  const e = [{ role: 'music', file: 'm', start: 0 }]; fitMusic(e, { total: 30, read: () => t }); assert.ok(Math.abs(e[0].offset + 21 - 50) < 1, 'nothing stands out: it still grows towards the last third');
});
