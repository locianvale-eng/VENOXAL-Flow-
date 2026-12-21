import { test, expect } from 'bun:test';
import { sourceKey, memberAt, nativeResAt, maxZoomOf, isBlurry, normMember } from '../src/engine/sources.js';
import { blurRanges } from './lib/resguard.mjs';

const chain = { chain: [{ source: 'eox', maxLat: 82.8 }, { source: 'img_qeq' }, { source: 'gibs', date: '2021-07-12' }] };
const reg = { img_qeq: { nativeRes: 30, maxZoom: 14, bounds: [-31.2, 83.55, -30.2, 83.8] } };

test('chain key is stable and parameter-sensitive', () => {
  expect(sourceKey(chain)).toBe(sourceKey(JSON.parse(JSON.stringify(chain))));
  expect(sourceKey(chain)).toMatch(/^chain_/);
  expect(sourceKey({ chain: [{ source: 'eox', maxLat: 82.7 }, ...chain.chain.slice(1)] })).not.toBe(sourceKey(chain));
  expect(sourceKey({ source: 'gibs' })).toBe(sourceKey({ source: 'gibs', date: '2021-07-12', layer: 'MODIS_Terra_CorrectedReflectance_TrueColor' }));
  expect(sourceKey({ source: 'eox' })).toBe('eox');
});
test('the member that governs a point follows maxLat and mosaic bounds', () => {
  expect(memberAt(chain, -30.7, 80, reg).source).toBe('eox');
  expect(memberAt(chain, -30.7, 83.68, reg).source).toBe('img_qeq');
  expect(memberAt(chain, 10, 84.5, reg).source).toBe('gibs');          // outside the mosaic, above EOX
  expect(nativeResAt(chain, -30.7, 83.68, reg)).toBe(30);
  expect(nativeResAt(chain, 10, 84.5, reg)).toBe(250);
  expect(maxZoomOf(chain, reg)).toBe(14);
  expect(normMember('gibs').level).toBe(9);
});
test('resolution guard: blurry ranges are merged and reported', () => {
  expect(isBlurry(20, 250)).toBe(true); expect(isBlurry(200, 250)).toBe(false);
  const s = [0, 0.5, 1, 1.5, 2, 2.5, 3].map((t) => ({ t, mpp: t < 1.2 ? 300 : 300 / (t * 4), nativeRes: 250, blurry: t >= 1.2 && 250 > 1.5 * 300 / (t * 4), source: 'gibs_x' }));
  const r = blurRanges(s);
  expect(r.length).toBe(1);
  expect(r[0].from).toBe(1.5); expect(r[0].to).toBe(3);
  expect(r[0].worstMag).toBeGreaterThan(9);
});
