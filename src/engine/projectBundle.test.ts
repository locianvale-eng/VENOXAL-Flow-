import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { inspectProjectBundle, summarizeProjectBundle } from './projectBundle';

test('summarizes project clips, map scenes and bundled assets without restoring them', () => {
  const summary = summarizeProjectBundle({
    title: 'Geography film',
    category: 'video',
    duration: 42,
    exportSettings: { aspectRatio: '16:9', resolution: '1080p', frameRate: 30 },
    tracks: [
      { clips: [{ scene: { spec: { scene: 'map' } } }, { scene: { spec: { scene: 'text.title' } } }] },
      { clips: [{ assetId: 'video-1' }] },
    ],
  }, {
    assets: [{ file: 'media/1.mp4' }, { file: 'media/2.png' }],
    models: [{ file: 'models/a.glb' }],
  });

  assert.deepEqual(summary, {
    title: 'Geography film',
    category: 'video',
    durationSec: 42,
    clipCount: 3,
    mapSceneCount: 1,
    mediaCount: 2,
    modelCount: 1,
    aspectRatio: '16:9',
    resolution: '1080p',
    frameRate: 30,
  });
});

test('inspects a project zip without importing it and rejects unreadable bundles', async () => {
  const zip = zipSync({
    'project.json': strToU8(JSON.stringify({
      title: 'Backup project',
      duration: 9,
      tracks: [{ clips: [{ scene: { spec: { scene: 'map' } } }] }],
    })),
    'media.json': strToU8(JSON.stringify({ version: 1, assets: [], models: [] })),
  });
  const summary = await inspectProjectBundle(new Blob([zip]));
  assert.equal(summary.title, 'Backup project');
  assert.equal(summary.mapSceneCount, 1);

  await assert.rejects(inspectProjectBundle(new Blob(['not a project'])), /not a readable Venoxal Flow project backup/);
});
