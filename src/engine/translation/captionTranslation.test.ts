import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import { applyAutoCaptions } from '../review/captionCues';
import type { StudioProject, TimelineClip } from '../../types/studio';
import {
  applyTranslatedCaptions,
  CAPTION_LANGUAGES,
  captionLanguageNow,
  captionsToSrt,
  chooseModel,
  cleanTranslation,
  collectCaptions,
  fallbackModel,
  findCaptionLanguage,
  readingSpeedWarnings,
  restoreOriginalCaptions,
  wrapTranslated,
  M2M100_MODEL,
  NLLB_MODEL,
} from './captionTranslation';

const clips = (p: StudioProject): TimelineClip[] => p.tracks.flatMap((t) => t.clips);

function withCaptions(): StudioProject {
  const base = createInitialProject();
  return applyAutoCaptions(base, [
    { start: 0.5, end: 2, text: 'Welcome back to\nthe channel' },
    { start: 2.2, end: 4, text: 'Today we cook rice' },
  ]);
}

test('findCaptionLanguage takes codes and English names', () => {
  assert.equal(findCaptionLanguage('hi')?.name, 'Hindi');
  assert.equal(findCaptionLanguage('Spanish')?.code, 'es');
  assert.equal(findCaptionLanguage(' HINDI ')?.code, 'hi');
  assert.equal(findCaptionLanguage('tagalog')?.code, 'fil');
  assert.equal(findCaptionLanguage('klingon'), undefined);
  // Every language can be translated by some model.
  for (const l of CAPTION_LANGUAGES) assert.ok(chooseModel(l).model, l.code);
});

test('chooseModel prefers small Opus-MT, then M2M100, and NLLB only when asked or needed', () => {
  const hi = findCaptionLanguage('hi')!;
  assert.deepEqual(chooseModel(hi), { engine: 'opus', model: 'Xenova/opus-mt-en-hi' });
  assert.deepEqual(chooseModel(hi, 'm2m100'), { engine: 'm2m100', model: M2M100_MODEL, srcLang: 'en', tgtLang: 'hi' });
  assert.deepEqual(chooseModel(hi, 'nllb'), { engine: 'nllb', model: NLLB_MODEL, srcLang: 'eng_Latn', tgtLang: 'hin_Deva' });
  assert.equal(chooseModel(findCaptionLanguage('pt')!).engine, 'm2m100');
  assert.equal(chooseModel(findCaptionLanguage('te')!).engine, 'nllb');
  assert.equal(fallbackModel(hi, chooseModel(hi))?.engine, 'm2m100');
  assert.equal(fallbackModel(hi, chooseModel(hi, 'm2m100')), null);
});

test('collectCaptions picks auto captions, joins lines, and reports unknown ids', () => {
  const p = withCaptions();
  const { captions } = collectCaptions(p);
  assert.equal(captions.length, 2);
  assert.equal(captions[0].text, 'Welcome back to the channel');
  assert.equal(captions[0].lines, 2);
  assert.equal(captions[0].start, 0.5);
  assert.equal(captions[0].end, 2);
  const id = captions[1].clipId;
  const picked = collectCaptions(p, [id, 'nope']);
  assert.deepEqual(picked.captions.map((c) => c.clipId), [id]);
  assert.deepEqual(picked.unknown, ['nope']);
  // Without auto captions, every visible text clip counts.
  const plain = collectCaptions(createInitialProject());
  assert.ok(plain.captions.length >= 1);
});

test('cleanTranslation tidies spaces and applies the glossary', () => {
  assert.equal(cleanTranslation('  नमस्ते  ,  दोस्तों ! '), 'नमस्ते, दोस्तों!');
  assert.equal(cleanTranslation('Bienvenido a venoxal flow', { 'venoxal flow': 'Venoxal Flow' }), 'Bienvenido a Venoxal Flow');
  assert.equal(cleanTranslation('a.b (x)', { '(x)': '[y]' }), 'a.b [y]');
});

test('wrapTranslated keeps two lines, widening a little before adding a third', () => {
  const es = findCaptionLanguage('es')!;
  const long = 'Bienvenidos de nuevo al canal, hoy vamos a cocinar arroz con verduras frescas';
  const out = wrapTranslated(long, es, '16:9');
  assert.ok(out.split('\n').length <= 2, out);
  const zh = findCaptionLanguage('zh')!;
  const z = wrapTranslated('欢迎回到频道今天我们来做米饭和新鲜的蔬菜', zh, '9:16');
  assert.ok(z.split('\n').length <= 2, z);
  assert.equal(z.replace(/\n/g, ''), '欢迎回到频道今天我们来做米饭和新鲜的蔬菜');
  assert.equal(wrapTranslated('', es, '16:9'), '');
});

test('replace mode shows the translation in place and keeps the original for restore', () => {
  const p = withCaptions();
  const { captions } = collectCaptions(p);
  const tr = captions.map((c, i) => ({ clipId: c.clipId, start: c.start, end: c.end, text: i === 0 ? 'चैनल पर\nवापस स्वागत है' : 'आज हम चावल बनाते हैं' }));
  const out = applyTranslatedCaptions(p, { language: 'hi', captions: tr, mode: 'replace' });
  const c0 = clips(out).find((c) => c.id === captions[0].clipId)!;
  assert.equal(c0.textStyle!.content, 'चैनल पर\nवापस स्वागत है');
  assert.equal(c0.textStyle!.originalText, 'Welcome back to\nthe channel');
  assert.equal(c0.textStyle!.language, 'hi');
  assert.deepEqual(captionLanguageNow(out), { inPlace: 'hi', dual: undefined });
  // Translating again starts from English, never from the Hindi.
  assert.equal(collectCaptions(out).captions[0].text, 'Welcome back to the channel');
  const es = applyTranslatedCaptions(out, { language: 'es', captions: tr.map((t) => ({ ...t, text: 'hola' })), mode: 'replace' });
  const e0 = clips(es).find((c) => c.id === captions[0].clipId)!;
  assert.equal(e0.textStyle!.originalText, 'Welcome back to\nthe channel');
  assert.equal(e0.textStyle!.content, 'hola');
  const back = restoreOriginalCaptions(es);
  const b0 = clips(back).find((c) => c.id === captions[0].clipId)!;
  assert.equal(b0.textStyle!.content, 'Welcome back to\nthe channel');
  assert.equal(b0.textStyle!.originalText, undefined);
  assert.equal(b0.textStyle!.language, undefined);
  assert.equal(restoreOriginalCaptions(back), back);
});

test('dual mode adds a smaller translated line above each caption, without stacking on reruns', () => {
  const p = withCaptions();
  const { captions } = collectCaptions(p);
  const tr = captions.map((c) => ({ clipId: c.clipId, start: c.start, end: c.end, text: 'hola amigos' }));
  const once = applyTranslatedCaptions(p, { language: 'es', captions: tr, mode: 'dual' });
  const added = clips(once).filter((c) => c.id.startsWith('clip_tr_'));
  assert.equal(added.length, 2);
  const src = clips(once).find((c) => c.id === captions[0].clipId)!;
  assert.ok(added[0].textStyle!.y < src.textStyle!.y);
  assert.ok(added[0].textStyle!.fontSize < src.textStyle!.fontSize);
  assert.equal(added[0].startTime, src.startTime);
  assert.equal(src.textStyle!.content, 'Welcome back to\nthe channel');
  const twice = applyTranslatedCaptions(once, { language: 'es', captions: tr, mode: 'dual' });
  assert.equal(clips(twice).filter((c) => c.id.startsWith('clip_tr_')).length, 2);
  assert.equal(twice.tracks.filter((t) => t.label === 'Translated captions').length, 1);
  assert.deepEqual(captionLanguageNow(twice), { inPlace: undefined, dual: 'es' });
  const restored = restoreOriginalCaptions(twice);
  assert.equal(clips(restored).filter((c) => c.id.startsWith('clip_tr_')).length, 0);
  assert.equal(restored.tracks.some((t) => t.label === 'Translated captions'), false);
});

test('SRT and reading speed checks', () => {
  const srt = captionsToSrt([{ start: 1.5, end: 3, text: 'नमस्ते\nदोस्तों' }]);
  assert.equal(srt, '1\n00:00:01,500 --> 00:00:03,000\nनमस्ते\nदोस्तों\n');
  const warn = readingSpeedWarnings([
    { clipId: 'a', start: 0, end: 1, text: 'this is far too much text for one second' },
    { clipId: 'b', start: 0, end: 3, text: 'fine' },
  ]);
  assert.equal(warn.length, 1);
  assert.match(warn[0], /^a /);
});

test('karaoke captions show the translation as plain text and get their words back on restore', () => {
  const p = withCaptions();
  const first = clips(p).find((c) => c.id.startsWith('clip_autocap_'))!;
  const words = [{ text: 'Welcome', start: 0.5, end: 1 }];
  const kp: StudioProject = {
    ...p,
    tracks: p.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === first.id ? { ...c, textStyle: { ...c.textStyle!, animation: 'karaoke' as const, words } } : c)),
    })),
  };
  const tr = [{ clipId: first.id, start: first.startTime, end: first.startTime + first.duration, text: 'स्वागत है' }];
  const out = applyTranslatedCaptions(kp, { language: 'hi', captions: tr, mode: 'replace' });
  const s = clips(out).find((c) => c.id === first.id)!.textStyle!;
  assert.equal(s.words, undefined);
  assert.notEqual(s.animation, 'karaoke');
  const back = clips(restoreOriginalCaptions(out)).find((c) => c.id === first.id)!.textStyle!;
  assert.equal(back.animation, 'karaoke');
  assert.deepEqual(back.words, words);
  const dual = applyTranslatedCaptions(kp, { language: 'hi', captions: tr, mode: 'dual' });
  assert.equal(clips(dual).find((c) => c.id.startsWith('clip_tr_'))!.textStyle!.words, undefined);
});
