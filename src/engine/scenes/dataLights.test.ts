import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { flowAt, flowsProblem, peopleIn, threads } from './dataLights';
const read = (n: string, w: number, h: number) => { const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', `public/maps/${n}.webp`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 }); assert.equal(raw.length, w * h * 4); return raw; };
test('the monsoon blows from the south-west in July and from the north-east in January', () => {
  const d = read('flows', 360, 2080), jul = flowAt(d, 6, 65, 12)!, jan = flowAt(d, 0, 65, 12)!; assert.ok(jul[0] > 5 && jul[1] > 2); assert.ok(jan[0] < -1 && jan[1] < -2); assert.equal(flowAt(d, 12, 78, 23), null, 'no sea current in the middle of India'); assert.ok(flowAt(d, 6, 80, -50)![0] > 4);
  const l = threads(d, 6, [40, -5, 100, 35], 60, 80); assert.ok(l.length > 60); assert.deepEqual(l, threads(d, 6, [40, -5, 100, 35], 60, 80)); for (const x of l) for (const p of x.p) assert.ok(p.every(Number.isFinite));
});
test('people: 7.8 billion on Earth, the most in Asia, none in the sea', () => {
  const d = read('people', 3600, 1450), sum = (b: [number, number, number, number]) => peopleIn(d, b, 10).reduce((a, x) => a + x.people, 0); const all = sum([-180, -60, 180, 85]); assert.ok(all > 7.5e9 && all < 8.2e9, String(all)); assert.ok(sum([60, 0, 150, 55]) > all * 0.5); assert.equal(sum([-150, 20, -130, 28]), 0);
});
test('what is not there is said', () => { assert.match(flowsProblem({ what: 'flights' }), /no free data/); assert.match(flowsProblem({ what: 'wind', month: 13 }), /1 to 12/); assert.equal(flowsProblem({}), ''); });
