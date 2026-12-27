import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILMS, checkFilm, expandFilm, flySeconds, isFilm } from './film';

test('film scenes: every example is right, wrong fields are named', () => {
  for (const [use, d] of Object.entries(FILMS)) assert.equal(checkFilm({ use, ...(d as any).example } as any), '', use);
  assert.ok(isFilm('film.beach') && !isFilm('map.route'));
  assert.match(checkFilm({ use: 'film.beach', actions: [{ do: 'explode', word: 'x' }] } as any), /vanish/);
  assert.match(checkFilm({ use: 'film.flight', keys: [{ at: 'Jamaica', km: 9000 }] } as any), /km/);
});
test('film flight: a longer way takes longer, all numbers are real', () => {
  assert.ok(flySeconds(8) > flySeconds(2) && flySeconds(1, 9) > flySeconds(1));
  const r: any = expandFilm({ use: 'film.flight', keys: [{ at: 'Jamaica', km: 2000 }, { at: 'Jamaica', km: 300, t: 1 }] } as any, 6 as any); assert.ok(!/null|NaN/.test(JSON.stringify(r)));
});
