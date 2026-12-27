// node scripts/make-geo-example.mjs  -> examples/geo-india.job.json  (map explainer demo)
import './lib/brief.mjs';
import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync('examples/shrine.job.json', 'utf8'));
const vtrack = j.project.tracks.find((t) => t.type === 'video');
const base = vtrack.clips[0];
const spec = {
  projection: 'naturalEarth', theme: 'paper',
  camera: [{ t: 0, center: [20, 20], zoom: 1 }, { t: 2.2, center: 'India', zoom: 4.2, ease: 'inOut' }, { t: 8, center: [80, 22], zoom: 3.4, ease: 'inOut' }],
  countries: [{ name: 'India', t: 0.8, dur: 0.8, label: true, flag: true }, { name: 'Pakistan', t: 3, color: '#3b82f6', label: true }, { name: 'China', t: 3.4, color: '#10b981', label: true }],
  routes: [{ points: ['India', [55, 25], 'Egypt'], t: 4.5, dur: 2.5, label: 'Trade route', dashed: true }],
  pins: [{ at: [77.2, 28.6], t: 2.6, label: 'New Delhi' }, { at: [72.8, 19.0], t: 3.2, label: 'Mumbai' }],
};
j.assets = { geo: { id: 'geo', name: 'Geo scene', kind: 'procedural-geo', duration: 10, spec } };
j.project.title = 'Geo demo - India';
j.project.duration = 10;
j.project.filterIntensity = 0;
j.project.effects = { blur: 0, glow: 0, glitch: 0, vignette: 0, grain: 0 };
vtrack.clips = [{ ...base, id: 'clip_geo', assetId: 'geo', name: 'Geo', startTime: 0, duration: 10, sourceDuration: 10, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none' }];
for (const t of j.project.tracks) if (t.type !== 'video') t.clips = [];
fs.writeFileSync('examples/geo-india.job.json', JSON.stringify(j, null, 2));
console.log('wrote examples/geo-india.job.json');
