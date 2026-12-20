import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { brandPayload, copyIntoBrand, readBrandKit, writeBrandKit } from './brandKit';
import { saveSrtFiles, translateCaptionsTo } from './translationTools';
import { DEFAULT_BRAND_KIT, mergeBrandKit } from '../src/engine/brand/brandKit';
import { findCaptionLanguage, type ModelChoice } from '../src/engine/translation/captionTranslation';

const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `venoxal-${name}-`));

test('brand kit files are copied under fixed names and sent as base64', () => {
  const src = tmp('brand-src');
  const dir = tmp('brand');
  const logoSrc = path.join(src, 'My Logo.PNG');
  fs.writeFileSync(logoSrc, Buffer.from([137, 80, 78, 71]));
  assert.equal(copyIntoBrand(logoSrc, 'logo', { '.png': 'image/png' }, dir), 'logo.png');
  // A new logo with another extension replaces the old copy.
  const jpg = path.join(src, 'logo2.jpg');
  fs.writeFileSync(jpg, 'jpg');
  assert.equal(copyIntoBrand(jpg, 'logo', { '.png': 'image/png', '.jpg': 'image/jpeg' }, dir), 'logo.jpg');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['logo.jpg']);
  assert.throws(() => copyIntoBrand(path.join(src, 'missing.png'), 'logo', { '.png': 'image/png' }, dir), /not found/);
  const txt = path.join(src, 'notes.txt');
  fs.writeFileSync(txt, 'x');
  assert.throws(() => copyIntoBrand(txt, 'logo', { '.png': 'image/png' }, dir), /not a supported logo/);

  assert.equal(readBrandKit(dir), null);
  const kit = mergeBrandKit(DEFAULT_BRAND_KIT, { logo: { file: 'logo.jpg' }, watermark: { file: 'gone.png' } }, 7);
  writeBrandKit(kit, dir);
  const back = readBrandKit(dir)!;
  assert.equal(back.logo!.file, 'logo.jpg');
  assert.equal(back.updatedAt, 7);
  const payload = brandPayload(back, dir);
  assert.equal(payload.files['logo.jpg'].mimeType, 'image/jpeg');
  assert.equal(Buffer.from(payload.files['logo.jpg'].base64, 'base64').toString(), 'jpg');
  assert.deepEqual(payload.missing, ['gone.png']);
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});

const captions = [
  { clipId: 'c1', start: 0, end: 2, text: 'Welcome back to the channel', lines: 2 },
  { clipId: 'c2', start: 2, end: 4, text: 'Today we cook rice', lines: 1 },
];

test('translateCaptionsTo uses the model, your own lines, the glossary and wraps the result', async () => {
  const calls: { texts: string[]; choice: ModelChoice }[] = [];
  const fake = async (texts: string[], choice: ModelChoice) => {
    calls.push({ texts, choice });
    return texts.map((t) => `ES ${t} venoxal`);
  };
  const res = await translateCaptionsTo(captions, findCaptionLanguage('es')!, {
    engine: 'auto',
    aspect: '16:9',
    glossary: { venoxal: 'Venoxal' },
    ownLines: new Map([['c2', 'Hoy cocinamos arroz']]),
    translate: fake,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].texts, ['Welcome back to the channel']);
  assert.equal(calls[0].choice.model, 'Xenova/opus-mt-en-es');
  assert.equal(res.captions[0].text.replace(/\n/g, ' '), 'ES Welcome back to the channel Venoxal');
  assert.equal(res.captions[1].text, 'Hoy cocinamos arroz');
  assert.equal(res.fromYou, 1);
  assert.equal(res.engine, 'opus');

  // All lines given: no model at all.
  const own = await translateCaptionsTo(captions, findCaptionLanguage('hi')!, {
    engine: 'auto',
    aspect: '9:16',
    ownLines: new Map([
      ['c1', 'चैनल पर वापस स्वागत है'],
      ['c2', 'आज हम चावल बनाते हैं'],
    ]),
    translate: async () => {
      throw new Error('should not be called');
    },
  });
  assert.equal(own.engine, 'your own lines');
});

test('translateCaptionsTo falls back from Opus-MT to M2M100 when a model cannot load, and warns about English output', async () => {
  const tried: string[] = [];
  const res = await translateCaptionsTo(captions, findCaptionLanguage('hi')!, {
    engine: 'auto',
    aspect: '16:9',
    translate: async (texts, choice) => {
      tried.push(choice.engine);
      if (choice.engine === 'opus') throw new Error('fetch failed. offline');
      return texts; // came back untranslated
    },
  });
  assert.deepEqual(tried, ['opus', 'm2m100']);
  assert.equal(res.engine, 'm2m100');
  assert.ok(res.warnings.some((w) => /used Xenova\/m2m100_418M instead/.test(w)));
  assert.ok(res.warnings.some((w) => /unchanged/.test(w)));
  // A chosen engine does not fall back.
  await assert.rejects(
    translateCaptionsTo(captions, findCaptionLanguage('hi')!, {
      engine: 'opus',
      aspect: '16:9',
      translate: async () => {
        throw new Error('offline');
      },
    }),
    /offline/
  );
  // NLLB carries a licence warning.
  const nllb = await translateCaptionsTo(captions, findCaptionLanguage('te')!, { engine: 'auto', aspect: '16:9', translate: async (t) => t.map(() => 'తెలుగు') });
  assert.ok(nllb.warnings.some((w) => /non-commercial/.test(w)));
});

test('saveSrtFiles writes one SRT per language', () => {
  const dir = tmp('srt');
  const out = saveSrtFiles(dir, 'My Video!', [
    { language: 'en', captions: [{ start: 0, end: 1, text: 'Hi' }] },
    { language: 'hi', captions: [{ start: 0, end: 1, text: 'नमस्ते' }] },
  ], 123);
  assert.equal(path.basename(out.en), '123_captions_my-video_en.srt');
  assert.equal(fs.readFileSync(out.hi, 'utf8'), '1\n00:00:00,000 --> 00:00:01,000\nनमस्ते\n');
  fs.rmSync(dir, { recursive: true, force: true });
});
