import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTS, actsOf, characterProblem, standOf } from './character';

test('what it does and when: the first act from the start, the next ones on their words', () => {
  assert.deepEqual(actsOf({ type: 'character', t: 1 } as any).map((a) => a.do), ['look']);
  const l = actsOf({ type: 'character', t: 1, do: 'sleep', to: 'France', acts: [{ do: 'push', t: 3 }, { do: 'pull', to: 'Spain', t: 4 }] } as any);
  assert.deepEqual(l.map((a) => [a.do, a.t, a.to]), [['sleep', 1, 'France'], ['push', 3, 'France'], ['pull', 4, 'Spain']]);
});
test('wrong acts are named, pushing needs a neighbour', () => {
  assert.match(characterProblem({ type: 'character', do: 'fly' } as any), /look, push/); assert.match(characterProblem({ type: 'character', do: 'push' } as any), /needs "to"/);
  assert.equal(characterProblem({ type: 'character', acts: [{ do: 'pull', to: 'France' }] } as any), '');
});
test('every act is the same on every render and stays near its place', () => {
  for (const act of ACTS) for (let s = 0; s < 6; s += 0.13) {
    const q = standOf(act, s, [1, 0], 0.4); assert.deepEqual(q, standOf(act, s, [1, 0], 0.4)); for (const n of [q.x, q.y, q.sx, q.sy]) assert.ok(Number.isFinite(n), act);
    assert.ok(Math.hypot(q.x, q.y) < 0.4 && Math.abs(q.sx - 1) < 0.25 && Math.abs(q.sy - 1) < 0.25, `${act} at ${s}`);
  }
  assert.ok(standOf('push', 1, [1, 0], 0).x > 0 && standOf('pull', 1, [1, 0], 0).x < 0);
});
