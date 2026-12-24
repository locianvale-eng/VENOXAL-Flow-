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
