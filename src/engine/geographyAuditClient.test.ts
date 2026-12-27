import assert from 'node:assert/strict';
import test from 'node:test';
import { geographyMapSceneOrder, type GeographyClaim } from './geographyAuditClient';

const claim = (overrides: Partial<GeographyClaim> = {}): GeographyClaim => ({
  id: 'claim',
  text: 'A geography claim.',
  kind: 'place',
  startSec: 1,
  endSec: 4,
  mapPlaces: ['India'],
  ...overrides,
});

test('suggests a single-place map scene for a single missing target', () => {
  assert.deepEqual(geographyMapSceneOrder(claim()), { use: 'map.place', place: 'India' });
});

test('suggests a route scene for route claims and preserves intermediate waypoints', () => {
  assert.deepEqual(
    geographyMapSceneOrder(claim({ kind: 'route', mapPlaces: ['Mumbai', 'Goa', 'Dubai'] })),
    { use: 'map.route', from: 'Mumbai', to: 'Dubai', via: ['Goa'] },
  );
});

test('suggests a tour for multiple non-route places and rejects empty targets', () => {
  assert.deepEqual(
    geographyMapSceneOrder(claim({ mapPlaces: ['Delhi', 'Kathmandu'] })),
    { use: 'map.tour', places: ['Delhi', 'Kathmandu'] },
  );
  assert.throws(() => geographyMapSceneOrder(claim({ mapPlaces: [] })), /needs at least one map place/);
});
