import { expect, test } from 'bun:test';
import { blenderSpecProblems } from './lib/speccheck.mjs';
import { CITY_PRESETS, bboxFromCenter, buildSampleCityGeoJSON } from './lib/osm3d.mjs';
import { buildAssSubtitles, extractWordsFromJob, hexToAssColor } from './lib/polish.mjs';

test('blenderSpecProblems accepts Mist, Defocus, terrain_cutaway, route3d, border3d, and osm_city', () => {
  const spec = {
    duration: 4,
    mist: { start: 120, depth: 2000, falloff: 'QUADRATIC', strength: 0.3, color: '#bfd6ea' },
    defocus: { fstop: 2.8, maxBlur: 8, focusDistance: 'auto' },
    bloom: true,
    camera: [{ t: 0, pos: [0, 120, 420], look: [0, 40, 0], fov: 42 }],
    objects: [
      { kind: 'terrain_cutaway', size: 800, amp: 90, floor: -85, strataSteps: 12, segments: 90 },
      { kind: 'route3d', from: [-200, 0, -100], to: [200, 0, 100], arcHeight: 110, width: 3, glow: 4.5, dashed: true, t: 0.2, dur: 2.0 },
      { kind: 'border3d', points: [[-150, -120], [0, -140], [150, -90]], color: '#ffd60a', width: 2.2, glow: 3.5 },
      { kind: 'osm_city', osm: 'los-angeles-sample' },
    ],
  };
  expect(blenderSpecProblems(spec)).toEqual([]);
});

test('osm3d presets, bboxFromCenter, and buildSampleCityGeoJSON produce valid structures', () => {
  expect(CITY_PRESETS['los-angeles'].label).toContain('Los Angeles');
  expect(CITY_PRESETS['mumbai'].lat).toBeGreaterThan(18);
  const [w, s, e, n] = bboxFromCenter(-118.25, 34.05, 500);
  expect(e).toBeGreaterThan(w);
  expect(n).toBeGreaterThan(s);
  const gj = buildSampleCityGeoJSON(-118.25, 34.05);
  expect(gj.type).toBe('FeatureCollection');
  expect(gj.features.filter((f) => f.properties.kind === 'building').length).toBe(36);
  expect(gj.features.filter((f) => f.properties.kind === 'road').length).toBe(8);
});

test('polish builds valid ASS karaoke word-highlighted subtitles from job', () => {
  expect(hexToAssColor('#FFD60A')).toBe('&H000AD6FF');
  const job = {
    project: {
      exportSettings: { aspectRatio: '9:16' },
      tracks: [
        {
          id: 'track_text_subtitles',
          type: 'text',
          visible: true,
          clips: [
            {
              startTime: 0.5,
              duration: 1.5,
              textStyle: {
                words: [
                  { text: 'Bridge', start: 0.5, end: 0.9 },
                  { text: 'across', start: 0.9, end: 1.3 },
                  { text: 'oceans', start: 1.3, end: 1.9 },
                ],
              },
            },
          ],
        },
      ],
    },
  };
  const words = extractWordsFromJob(job);
  expect(words.length).toBe(3);
  const ass = buildAssSubtitles(words, { W: 1080, H: 1920 });
  expect(ass).toContain('PlayResX: 1080');
  expect(ass).toContain('{\\kf40}Bridge');
  expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:00.90,Venoxal');
  expect(ass).toContain('Dialogue: 0,0:00:00.90,0:00:01.90,Venoxal');
});
