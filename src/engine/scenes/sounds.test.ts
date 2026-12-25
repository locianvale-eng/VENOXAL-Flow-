import test from 'node:test';
import assert from 'node:assert/strict';
import { expandScene, sceneSounds, SCENES, ELEMENTS } from './presets';

test('every map element and every scene has a sound', () => {
  for (const [type, e] of Object.entries(ELEMENTS)) { const spec = expandScene({ use: 'map.country', place: 'India', elements: [{ type, ...e.example, t: 1.1 }] } as never, 6) as { elements: unknown[]; camera: unknown[] }; const only = sceneSounds({ scene: 'map', elements: spec.elements }, 6); assert.ok(only.length, type); }
  const quiet = Object.entries(SCENES as Record<string, { example?: Record<string, unknown> }>).filter(([use, s]) => !use.startsWith('cut.') && !use.startsWith('shot.') && !sceneSounds(expandScene({ use, ...(s.example ?? {}) } as never, 5), 5).length).map(([u]) => u);
  assert.deepEqual(quiet.filter((u) => !['background', 'end.loop', 'map.loop'].includes(u)), []);
});
