import { expect, test } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { readStory } from './lib/storyfile.mjs';
import { pinnedQuestion, placesOf, sourcesOf, thumbLines, thumbPlan, TITLE_MAX, uploadPack, uploadTitles } from './lib/pack.mjs';

const job = (o = {}) => ({ project: { title: 'How one *shot* started a world war', duration: 20 }, about: { recipe: 'war', places: ['Austria', 'Serbia', 'Sarajevo'], sources: [] }, scenes: [
  { start: 0, use: 'hook.border', narration: 'In 1914, one gunshot pulled Europe into a war. How?' }, { start: 6, use: 'map.route', narration: 'Austria marched on Serbia.' }, { start: 12, use: 'chart.bars', narration: 'Would you have kept the promise?' }], ...o });

test('three different titles, each under 60 characters with one hashtag, the place in the first', () => {
  for (const j of [job(), job({ project: { title: 'x', duration: 9 } }), job({ about: { recipe: 'border', places: ['Democratic Republic of the Congo', 'Central African Republic'], sources: [] }, project: { title: 'The very long story of a river that two countries share and nobody wants', duration: 9 } }), job({ about: { places: [] }, scenes: [] })]) {
    const t = uploadTitles(j); expect(new Set(t).size).toBe(t.length); expect(t.length).toBeGreaterThan(0);
    for (const x of t) { expect(x.length).toBeLessThan(TITLE_MAX); expect(x.match(/#/g)).toHaveLength(1); expect(x).not.toContain('*'); }
  }
  const t = uploadTitles(job()); expect(t).toHaveLength(3); expect(t[0]).toMatch(/Austria/); expect(t[0]).toMatch(/#history$/);
  expect(uploadTitles(job({ upload: { titles: ['{places} at war'] } }))[0]).toBe('Austria, Serbia, Sarajevo at war #history');
});
test('description: sources, credits, places, hashtags; a story with numbers and no source is told so', () => {
  const p = uploadPack(job({ about: { recipe: 'war', places: ['Austria'], sources: ['Britannica, https://example.org'] } }), { lines: ['"Song" by B (CC BY)'], notes: [] });
  expect(p.description).toContain('Sources:\n- Britannica'); expect(p.description).toContain('Credits:\n"Song"'); expect(p.description).toContain('In this video: Austria'); expect(p.hashtags).toContain('#shorts'); expect(p.tags.join(',').length).toBeLessThan(500); expect(p.notes).toHaveLength(0);
  expect(uploadPack(job()).notes[0]).toMatch(/sources/);
});
test('the pinned question is about this video', () => {
  expect(pinnedQuestion(job())).toMatch(/^Would you have kept the promise\?/); expect(pinnedQuestion(job({ scenes: [] }))).toMatch(/Austria and Serbia/); expect(pinnedQuestion(job({ about: { recipe: 'island', places: ['Tristan da Cunha'] }, scenes: [] }))).toMatch(/Tristan da Cunha/);
});
test('places and sources come from the story', () => {
  expect(placesOf([{ use: 'map.route', from: 'Vienna', to: 'Belgrade' }, { use: 'map.border', a: 'Austria', b: 'Serbia' }, { use: 'map.place', place: [1, 2] }, { use: 'chart.bars', from: 'zero' }])).toEqual(['Austria', 'Serbia', 'Vienna', 'Belgrade']);
  expect(sourcesOf({ sources: ['UN 2024'], scenes: [{ source: 'World Bank' }, { source: 'usgs' }, { overlay: [{ type: 'source', text: 'NASA' }] }] })).toEqual(['UN 2024', 'World Bank', 'NASA']);
});
test('thumbnail: few big words on a picture, not on a chart', () => {
  expect(thumbLines('How one shot started a world war').length).toBeLessThanOrEqual(3); expect(Math.max(...thumbLines('How one shot started a world war').map((l) => l.length))).toBeLessThanOrEqual(13);
  const p = thumbPlan(job(), { data: { title: 'How one shot started a world war', hook: { text: 'One *gunshot*?' } } }); expect(p.text).toBe('ONE\nGUNSHOT?'); expect(p.at).toBeLessThan(12);
});
test('files named in a story are found next to the story file', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'story-')); fs.writeFileSync(path.join(d, 'voice.m4a'), 'x'); fs.writeFileSync(path.join(d, 's.json'), JSON.stringify({ voice: 'voice.m4a', music: 'epic', scenes: [{ say: 'Nothing.png', image: 'gone.png' }] }));
  const s = readStory(path.join(d, 's.json')); expect(s.voice).toBe(path.join(d, 'voice.m4a')); expect(s.music).toBe('epic'); expect(s.scenes[0].image).toBe('gone.png'); fs.rmSync(d, { recursive: true });
});
