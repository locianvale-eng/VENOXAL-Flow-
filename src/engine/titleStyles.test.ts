import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createInitialProject } from './initialProject';
import { HINDI_FONTS, hasDevanagari } from './hindiFonts';
import { addStyledTitle, describeTitleStyles, restyleTextClips, TITLE_STYLES } from './titleStyles';

test('every title style uses a bundled Hindi font at a bundled weight', () => {
  for (const s of TITLE_STYLES) {
    const font = HINDI_FONTS.find((f) => f.family === s.fontFamily);
    assert.ok(font, `${s.id}: ${s.fontFamily} is not bundled`);
    assert.ok(font!.weights.includes(s.fontWeight), `${s.id}: weight ${s.fontWeight}`);
  }
});

test('every bundled font weight has a Devanagari and a Latin @font-face file installed', () => {
  const loader = fs.readFileSync(path.join(import.meta.dirname, 'fontLoader.ts'), 'utf8');
  for (const f of HINDI_FONTS) {
    const pkg = f.family.toLowerCase().replace(/ /g, '-');
    for (const w of f.weights) {
      for (const subset of ['devanagari', 'latin']) {
        const imp = `@fontsource/${pkg}/${subset}-${w}.css`;
        assert.ok(loader.includes(imp), `fontLoader.ts does not import ${imp}`);
        assert.ok(fs.existsSync(path.join('node_modules', imp)), `${imp} is not installed`);
      }
    }
  }
});

test('addStyledTitle puts a Hindi title on a text track with the preset look', () => {
  const p = createInitialProject();
  const { project, clip } = addStyledTitle(p, { text: 'नमस्ते दोस्तों', styleId: 'bollywood-gold', startTime: 1, idSeed: 't1' });
  assert.equal(clip.id, 'clip_title_t1');
  assert.equal(clip.textStyle?.fontFamily, 'Rozha One');
  assert.equal(clip.textStyle?.fontWeight, 400);
  assert.equal(clip.textStyle?.animation, 'scale-pop');
  assert.equal(clip.startTime, 1);
  assert.ok(hasDevanagari(clip.textStyle!.content));
  const track = project.tracks.find((t) => t.clips.some((c) => c.id === clip.id))!;
  assert.equal(track.type, 'text');
  assert.ok(project.duration >= clip.startTime + clip.duration);
});

test('overrides change font (snapping weight), colour, animation and position', () => {
  const { clip } = addStyledTitle(createInitialProject(), {
    text: 'Hello',
    styleId: 'desi-pop',
    fontFamily: 'kalam',
    color: '#00FF00',
    animation: 'glow',
    y: 120,
    idSeed: 't2',
  });
  assert.equal(clip.textStyle?.fontFamily, 'Kalam');
  assert.equal(clip.textStyle?.fontWeight, 700);
  assert.equal(clip.textStyle?.color, '#00FF00');
  assert.equal(clip.textStyle?.animation, 'glow');
  assert.equal(clip.textStyle?.y, 100);
});

test('addStyledTitle rejects unknown styles and empty text', () => {
  assert.throws(() => addStyledTitle(createInitialProject(), { text: 'x', styleId: 'nope' }), /Unknown title style/);
  assert.throws(() => addStyledTitle(createInitialProject(), { text: '  ', styleId: 'desi-pop' }), /empty/);
});

test('restyleTextClips keeps positions and reports what it skipped', () => {
  const base = addStyledTitle(createInitialProject(), { text: 'एक', styleId: 'clean-subtitle', y: 30, idSeed: 'a' }).project;
  const r = restyleTextClips(base, ['clip_title_a', 'missing'], 'reel-caption');
  assert.deepEqual(r.restyled, ['clip_title_a']);
  assert.deepEqual(r.skipped, ['missing']);
  const c = r.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'clip_title_a')!;
  assert.equal(c.textStyle?.fontFamily, 'Mukta');
  assert.equal(c.textStyle?.animation, 'word-by-word');
  assert.equal(c.textStyle?.y, 30);
  const all = restyleTextClips(base, 'all', 'devotional');
  assert.ok(all.restyled.includes('clip_title_a'));
  assert.equal(restyleTextClips(base, ['missing'], 'devotional').project, base);
});

test('describeTitleStyles lists styles and fonts', () => {
  const d = describeTitleStyles();
  assert.equal(d.styles.length, TITLE_STYLES.length);
  assert.equal(d.fonts.length, HINDI_FONTS.length);
});

test('English-first: the first title styles suit English titles, Hindi ones stay available', () => {
  assert.deepEqual(TITLE_STYLES.slice(0, 3).map((s) => s.id), ['clean-title', 'reel-caption', 'clean-subtitle']);
  assert.ok(TITLE_STYLES.some((s) => s.id === 'bollywood-gold'));
  assert.ok(!TITLE_STYLES.find((s) => s.id === 'clean-subtitle')!.use.includes('Hindi'));
});
