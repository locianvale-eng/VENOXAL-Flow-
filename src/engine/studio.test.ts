import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampAndSnapTextPosition,
  createHistory,
  evaluateCameraCurve,
  evaluateClipTransform,
  evaluateSpeedMultiplier,
  formatShortTime,
  formatTimecode,
  pushHistory,
  redoHistory,
  SPEED_CURVE_PRESETS,
  splitClipAtTime,
  trimClip,
  undoHistory,
} from './timelineEngine';
import { buildCanvasFilterString, DEFAULT_ADJUSTMENTS, DEFAULT_EFFECTS } from './colorGrading';
import { estimateExportMetrics, getCanvasDimensions } from './exportEstimator';
import { createInitialProject } from './initialProject';

test('formatTimecode formats 24fps and 60fps timecodes accurately', () => {
  assert.equal(formatTimecode(0, 24), '00:00:00:00');
  assert.equal(formatTimecode(84.5, 24), '00:01:24:12');
  assert.equal(formatTimecode(180, 24), '00:03:00:00');
  assert.equal(formatTimecode(1.5, 60), '00:00:01:30');
  assert.equal(formatShortTime(84.5), '00:01:24');
});

test('splitClipAtTime splits clip cleanly at playhead and rejects out-of-bounds splits', () => {
  const project = createInitialProject();
  const mainClip = project.tracks[0].clips[0];

  // Out of bounds / too close to edge
  assert.equal(splitClipAtTime(mainClip, 0.1), null);
  assert.equal(splitClipAtTime(mainClip, 17.9), null);

  // Valid split at 5.5s
  const split = splitClipAtTime(mainClip, 5.5, 'test');
  assert.ok(split);
  const [left, right] = split;
  assert.equal(left.startTime, 0);
  assert.equal(left.duration, 5.5);
  assert.equal(right.startTime, 5.5);
  assert.equal(right.duration, 12.5);
  assert.equal(right.mediaOffset, 5.5);
  assert.equal(left.keyframes.length, 1); // kf at 1.5s
  assert.equal(right.keyframes.length, 2); // kfs at 6.0s -> 0.5s, 12.0s -> 6.5s
  assert.equal(right.keyframes[0].time, 0.5);
});

test('trimClip clamps minimum duration and updates mediaOffset', () => {
  const project = createInitialProject();
  const mainClip = project.tracks[0].clips[0];

  const trimmed = trimClip(mainClip, 2.0, 8.0);
  assert.equal(trimmed.startTime, 2.0);
  assert.equal(trimmed.duration, 8.0);
  assert.equal(trimmed.mediaOffset, 2.0);

  const clamped = trimClip(mainClip, -3, 0.05);
  assert.equal(clamped.startTime, 0);
  assert.equal(clamped.duration, 0.25);
});

test('evaluateClipTransform and evaluateCameraCurve interpolate smoothly', () => {
  const project = createInitialProject();
  const mainClip = project.tracks[0].clips[0];
  const midTransform = evaluateClipTransform(mainClip, 3.75);
  assert.ok(midTransform.scale > 1.0 && midTransform.scale < 1.06);

  const camTrack = project.tracks.find((t) => t.type === 'camera');
  const startVal = evaluateCameraCurve(camTrack?.cameraNodes, 0);
  const midVal = evaluateCameraCurve(camTrack?.cameraNodes, 6.25);
  assert.equal(startVal, 0.55);
  assert.ok(midVal > 0.32 && midVal < 0.72);
});

test('evaluateSpeedMultiplier respects base speed and ramp curve', () => {
  const linear = evaluateSpeedMultiplier(2.0, SPEED_CURVE_PRESETS.Linear, 0.5);
  assert.equal(linear, 2.0);

  const bulletMid = evaluateSpeedMultiplier(1.0, SPEED_CURVE_PRESETS['Bullet Time'], 0.5);
  assert.equal(bulletMid, 0.3);
});

test('undoHistory and redoHistory manage state branching cleanly', () => {
  let h = createHistory(1);
  h = pushHistory(h, 2);
  h = pushHistory(h, 3);
  assert.equal(h.present, 3);
  assert.equal(h.past.length, 2);

  h = undoHistory(h);
  assert.equal(h.present, 2);
  assert.equal(h.future.length, 1);

  h = redoHistory(h);
  assert.equal(h.present, 3);

  h = undoHistory(h);
  h = pushHistory(h, 99);
  assert.equal(h.present, 99);
  assert.equal(h.future.length, 0);
});

test('buildCanvasFilterString encodes grading adjustments and effects', () => {
  const neutral = buildCanvasFilterString(DEFAULT_ADJUSTMENTS, DEFAULT_EFFECTS, false);
  assert.equal(neutral, 'brightness(1.000) contrast(1.000) saturate(1.000)');

  const graded = buildCanvasFilterString(
    { ...DEFAULT_ADJUSTMENTS, exposure: 20, temperature: 25 },
    { ...DEFAULT_EFFECTS, blur: 10 },
    true
  );
  assert.ok(graded.includes('sepia('));
  assert.ok(graded.includes('blur(1.4px)'));
});

test('estimateExportMetrics and getCanvasDimensions compute accurate export values', () => {
  const project = createInitialProject();
  const estH264 = estimateExportMetrics(project.exportSettings, 60, project.preferences);
  const estH265 = estimateExportMetrics(
    { ...project.exportSettings, codec: 'H.265' },
    60,
    project.preferences
  );
  assert.ok(estH265.fileSizeMb < estH264.fileSizeMb);

  const vertical = getCanvasDimensions('1080p', '9:16');
  assert.equal(vertical.width, 1080);
  assert.equal(vertical.height, 1920);

  const anamorphic = getCanvasDimensions('1080p', '2.39:1');
  assert.equal(anamorphic.height, 1080);
  assert.ok(anamorphic.width > 2500);
});

test('duplicateClip, trimClipEdgeToPlayhead, snapTimeToTargets, and splitClipOnBeats work accurately', async () => {
  const {
    duplicateClip,
    trimClipEdgeToPlayhead,
    snapTimeToTargets,
    splitClipOnBeats,
  } = await import('./timelineEngine');
  const project = createInitialProject();
  const mainClip = project.tracks[0].clips[0];

  const copy = duplicateClip(mainClip, 'dup1');
  assert.equal(copy.startTime, mainClip.startTime + mainClip.duration);
  assert.equal(copy.duration, mainClip.duration);
  assert.notEqual(copy.id, mainClip.id);

  const trimStart = trimClipEdgeToPlayhead(mainClip, 4.0, 'start');
  assert.ok(trimStart);
  assert.equal(trimStart.startTime, 4.0);
  assert.equal(trimStart.duration, 14.0);

  const trimEnd = trimClipEdgeToPlayhead(mainClip, 10.0, 'end');
  assert.ok(trimEnd);
  assert.equal(trimEnd.duration, 10.0);

  // Out-of-bounds trim rejected
  assert.equal(trimClipEdgeToPlayhead(mainClip, 17.9, 'start'), null);

  // Magnetic snapping
  assert.equal(snapTimeToTargets(3.42, [0, 3.5, 8.0], 0.15), 3.5);
  assert.equal(snapTimeToTargets(5.0, [0, 3.5, 8.0], 0.15), 5.0);

  // Auto Beat-Cut every 3s across 18s -> 6 segments
  const beats = splitClipOnBeats(mainClip, 3.0);
  assert.equal(beats.length, 6);
  assert.equal(beats[0].startTime, 0);
  assert.equal(beats[5].startTime, 15);
  assert.equal(beats[1].transitionIn, 'flash-cut');
});

test('buildCanvasFilterString scales adjustments by filterIntensity', () => {
  const zeroIntensity = buildCanvasFilterString(
    { ...DEFAULT_ADJUSTMENTS, exposure: 50, saturation: 40 },
    DEFAULT_EFFECTS,
    false,
    0
  );
  assert.equal(zeroIntensity, 'brightness(1.000) contrast(1.000) saturate(1.000)');

  const halfIntensity = buildCanvasFilterString(
    { ...DEFAULT_ADJUSTMENTS, exposure: 40 },
    DEFAULT_EFFECTS,
    false,
    50
  );
  assert.ok(halfIntensity.includes('brightness(1.120)'));
});

test('encodePcmToWav and synthesizeAudioSamples produce valid 16-bit RIFF WAVE buffers', async () => {
  const { encodePcmToWav, synthesizeAudioSamples } = await import('./mediaGenerators');
  const { samples, waveform } = synthesizeAudioSamples('shrine-koto', 4, 110, 8000);
  assert.equal(samples.length, 32000);
  assert.equal(waveform.length, 72);
  assert.ok(waveform.every((v) => v >= 0.14 && v <= 1));

  const wav = encodePcmToWav(samples, 8000);
  assert.equal(wav.byteLength, 44 + samples.length * 2);
  const bytes = new Uint8Array(wav);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
});

test('analyzeProjectTimeline computes pacing, brightness, beats, and recommendations', async () => {
  const { analyzeProjectTimeline } = await import('./mediaGenerators');
  const project = createInitialProject();
  const report = analyzeProjectTimeline(project);
  assert.equal(report.sourceName, project.title);
  assert.equal(report.fps, 24);
  assert.ok(report.detectedBeats.length >= 4);
  assert.ok(report.brightnessScore >= 18 && report.brightnessScore <= 95);
  assert.ok(report.recommendations.length >= 1);
});

test('createStarterProjects, hydrateProject, and formatBytes work reliably', async () => {
  const { createStarterProjects, hydrateProject, formatBytes } = await import('./projectStorage');
  const starters = createStarterProjects();
  assert.equal(starters.length, 3);
  assert.equal(starters[2].category, '3d');
  assert.ok(starters[2].scene3D.props.some((p) => p.kind === 'sakura-tree'));

  const hydrated = hydrateProject({ id: 'legacy_1', title: 'Legacy_Cut' });
  assert.equal(hydrated.scene3D.shadingMode, 'rendered');
  assert.equal(hydrated.scene3D.showGrid, true);
  assert.equal(hydrated.category, 'video');

  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB');
});

test('SFX_CATALOG and synthesizeSfxSamples generate valid finite audio & WAV across all 24 SFX presets', async () => {
  const { SFX_CATALOG, synthesizeSfxSamples } = await import('./sfxLibrary');
  const { encodePcmToWav } = await import('./mediaGenerators');
  assert.ok(SFX_CATALOG.length >= 24);

  for (const sfx of SFX_CATALOG) {
    const { samples, waveform, durationSec } = synthesizeSfxSamples(sfx.id, 8000);
    assert.ok(durationSec > 0, `duration positive for ${sfx.id}`);
    assert.ok(samples.length > 0, `samples non-empty for ${sfx.id}`);
    assert.equal(waveform.length, 64, `waveform 64 bars for ${sfx.id}`);
    assert.ok(
      samples.every((v) => Number.isFinite(v) && v >= -1 && v <= 1),
      `samples bounded for ${sfx.id}`
    );
    const wav = encodePcmToWav(samples, 8000);
    assert.equal(wav.byteLength, 44 + samples.length * 2);
  }
});

test('BLENDER_CATALOG includes characters, clothing & modeling primitives and serializeObject3DToObj outputs valid Wavefront OBJ', async () => {
  const THREE = await import('three');
  const { BLENDER_CATALOG, serializeObject3DToObj } = await import('./blenderMeshes');

  assert.ok(BLENDER_CATALOG.filter((i) => i.category === 'characters').length >= 4);
  assert.ok(BLENDER_CATALOG.filter((i) => i.category === 'clothing').length >= 6);
  assert.ok(BLENDER_CATALOG.filter((i) => i.category === 'modeling').length >= 8);

  const root = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xff4d33 })
  );
  box.name = 'TestCube';
  root.add(box);

  const obj = serializeObject3DToObj(root, 'My_Custom_Design');
  assert.ok(obj.includes('o My_Custom_Design'));
  assert.ok(obj.includes('g TestCube'));
  assert.ok(obj.includes('\nv '));
  assert.ok(obj.includes('\nf '));
});

test('clampAndSnapTextPosition clamps bounds and snaps magnetically to canvas center', () => {
  const topLeft = clampAndSnapTextPosition(-15, -10);
  assert.equal(topLeft.x, 5);
  assert.equal(topLeft.y, 5);
  assert.equal(topLeft.snappedX, false);
  assert.equal(topLeft.snappedY, false);

  const bottomRight = clampAndSnapTextPosition(120, 140);
  assert.equal(bottomRight.x, 95);
  assert.equal(bottomRight.y, 95);

  const nearCenter = clampAndSnapTextPosition(51.4, 48.6, 2.2);
  assert.equal(nearCenter.x, 50);
  assert.equal(nearCenter.y, 50);
  assert.equal(nearCenter.snappedX, true);
  assert.equal(nearCenter.snappedY, true);

  const movedUp = clampAndSnapTextPosition(32.4, 18.2, 2.2);
  assert.equal(movedUp.x, 32.4);
  assert.equal(movedUp.y, 18.2);
  assert.equal(movedUp.snappedX, false);
  assert.equal(movedUp.snappedY, false);
});



