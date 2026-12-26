import { test, expect } from 'bun:test';
import { imageryProblems, imageryCredits, IMAGERY } from './lib/imagery.mjs';
import { validateJob } from './validate.mjs';
import { creditProblems } from './lib/credits.mjs';
const job = (source, extra = {}) => ({ project: { duration: 1, tracks: [] }, assets: { m: { kind: 'procedural-geo', spec: { basemap: { source, ...extra } } } } });
test('A8: only the 2016 EOX data is allowed, newer years are NC', () => {
  expect(imageryProblems(job('eox'))).toEqual([]);
  for (let y = 2018; y <= 2025; y++) expect(imageryProblems(job('eox' + y))[0]).toMatch(/CC BY-NC-SA.*not allowed/);
  expect(IMAGERY.eox2021.commercial).toBe(false);
  expect(validateJob(job('eox2021')).join()).toMatch(/NC-SA/);
  expect(creditProblems(job('eox2021'), { items: [], get: () => null, filePath: () => '' }).join()).toMatch(/NC-SA/);
  expect(imageryCredits(job('eox'))[0]).toMatch(/2016.*CC BY 4.0/);
});
test('A8: MapTiler, Google and Esri are refused as a name, a link and a Blender drape', () => {
  for (const s of ['maptiler', 'google', 'esri']) expect(imageryProblems(job(s))[0]).toMatch(/not allowed/);
  expect(imageryProblems(job(undefined, { url: 'https://server.arcgisonline.com/x/tile/1/2/3' }))[0]).toMatch(/Esri/);
  expect(imageryProblems({ assets: { b: { spec: { objects: [{ kind: 'place', drape: { source: 'eox2020' } }] } } } })[0]).toMatch(/2020/);
  expect(imageryProblems(job('eoz'))[0]).toMatch(/did you mean "eox"/);
});
test('B10: Sentinel-2 squares, sharp zoom, best source, credit year, no blurry close-ups', async () => {
  const { s2Square, sharpZoom, sourcesAt, tooClose } = await import('./lib/imagery.mjs');
  expect([s2Square(77.2, 28.6), s2Square(44.8, 41.7), s2Square(2.35, 48.86), s2Square(178.4, -18.1), s2Square(-179.0, -17.0)]).toEqual(['43RGM', '38TMM', '31UDQ', '60KXE', '1KBB']);
  expect(sharpZoom('s2', 0)).toBe(14.9); expect(sharpZoom('s2', 60)).toBe(13.9); expect(sharpZoom('usgs', 40)).toBe(17); expect(sharpZoom('naip', 36)).toBe(18.4);
  expect(sourcesAt(-74, 40.7).slice(0, 2)).toEqual(['naip', 'usgs']); expect(sourcesAt(77.2, 28.6)[0]).toBe('s2'); expect(sourcesAt(-79.4, 43.7, { inUS: false })[0]).toBe('s2'); expect(sourcesAt(20, 85)).toEqual(['landsat', 'gibs']);
  const spec = (zoom, more) => ({ basemap: { source: 's2' }, camera: [{ t: 0, center: [77.2, 28.6], zoom }], ...more });
  expect(tooClose(spec(14))).toEqual([]); expect(tooClose(spec(17))[0]).toMatch(/10 m per dot.*3D scene/); expect(tooClose(spec(17, { inserts: [{}] }))).toEqual([]);
  expect(imageryCredits({ assets: { m: { spec: spec(12) } } })[0]).toMatch(/Copernicus Sentinel data 20\d\d/);
  expect(imageryCredits({ assets: { m: { spec: { scene: 'map', camera: [{ t: 0, at: 'Delhi', zoom: 11 }] } } } })[0]).toMatch(/Copernicus/);
  expect(imageryCredits({ assets: { m: { spec: { scene: 'map', view: 'dive', camera: [{ t: 0, at: 'Delhi' }, { t: 3, at: 'Delhi', zoom: 13 }] } } } })[0]).toMatch(/Copernicus/);
});
