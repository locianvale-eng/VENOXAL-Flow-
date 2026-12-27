import assert from 'node:assert/strict';
import test from 'node:test';
import { auditGeoClaims, geoAuditInputSchema, projectMapScenes } from './geographyAudit';

test('audits evidence, data year, and map-place coverage without claiming truth verification', () => {
  const report = auditGeoClaims({
    claims: [
      {
        id: 'population',
        text: 'India had X residents in 2024.',
        kind: 'statistic',
        startSec: 2,
        endSec: 5,
        dataAsOfYear: 2024,
        mapPlaces: ['India'],
        sources: [{
          title: 'Population table',
          publisher: 'Example Statistics Office',
          url: 'https://example.org/population',
          evidence: 'The 2024 estimate is X.',
          publishedYear: 2025,
        }],
      },
    ],
    scenes: [{ startSec: 1, endSec: 6, visiblePlaces: ['India'] }],
  });

  assert.deepEqual(report.summary, {
    claims: 1,
    citedClaims: 1,
    claimsWithMapTargets: 1,
    mapMatchedClaims: 1,
    unmatchedMapTargets: 0,
    statisticsWithoutYear: 0,
    needsAttention: 0,
    warnings: 0,
  });
  assert.equal(report.citations[0].url, 'https://example.org/population');
  assert.match(report.limitation, /does not fetch sources or independently verify/);
});

test('flags missing citations, evidence, data year, and a place absent during the narration', () => {
  const report = auditGeoClaims({
    claims: [
      {
        id: 'route',
        text: 'A route crosses the Himalayas.',
        kind: 'route',
        startSec: 8,
        endSec: 10,
        mapPlaces: ['Himalayas', 'Delhi'],
        sources: [{
          title: 'Route notes',
          publisher: 'Atlas',
          url: 'https://example.org/routes',
        }],
      },
      {
        id: 'population',
        text: 'The population increased.',
        kind: 'statistic',
        startSec: 12,
        endSec: 14,
        mapPlaces: [],
        sources: [],
      },
    ],
    scenes: [
      { startSec: 0, endSec: 8, visiblePlaces: ['Delhi'] },
      { startSec: 9, endSec: 11, visiblePlaces: ['Himalayas'] },
    ],
  });

  assert.deepEqual(
    report.issues.map((issue) => [issue.claimId, issue.code]),
    [
      ['route', 'missing_evidence'],
      ['route', 'map_target_not_visible'],
      ['population', 'missing_source'],
      ['population', 'missing_data_year'],
      ['population', 'missing_map_target'],
    ],
  );
  assert.equal(report.summary.unmatchedMapTargets, 1);
});

test('requires positive time ranges and safe web source URLs', () => {
  const base = {
    claims: [{
      id: 'fact',
      text: 'A claim.',
      kind: 'other' as const,
      startSec: 4,
      endSec: 3,
      sources: [{
        title: 'Source',
        publisher: 'Publisher',
        url: 'javascript:alert(1)',
      }],
    }],
  };
  assert.equal(geoAuditInputSchema.safeParse(base).success, false);
  assert.equal(geoAuditInputSchema.safeParse({
    claims: [{ ...base.claims[0], endSec: 5, sources: [{ ...base.claims[0].sources[0], url: 'https://example.org' }] }],
  }).success, true);
});

test('reads declared places and timeline ranges from visible map scenes in a project', () => {
  const scenes = projectMapScenes({
    tracks: [
      {
        visible: true,
        clips: [{
          startTime: 8,
          duration: 6,
          scene: {
            spec: {
              scene: 'map',
              camera: [{ fit: ['India', 'Nepal'] }],
              highlights: [{ place: 'Himalayas', t: 2 }],
              routes: [{ points: ['Delhi', 'Kathmandu'] }],
            },
          },
        }],
      },
      {
        visible: false,
        clips: [{
          startTime: 1,
          duration: 3,
          scene: { spec: { scene: 'map', pins: [{ at: 'Hidden place' }] } },
        }],
      },
      {
        visible: true,
        clips: [{
          startTime: 2,
          duration: 5,
          scene: { spec: { scene: 'text.title' } },
        }],
      },
    ],
  });

  assert.deepEqual(scenes, [{
    startSec: 8,
    endSec: 14,
    visiblePlaces: ['India', 'Nepal', 'Himalayas', 'Delhi', 'Kathmandu'],
  }]);
});

test('rejects an invalid project when current-project scene checking is requested', () => {
  assert.throws(() => projectMapScenes({ clips: [] }), /valid project with tracks/);
});
