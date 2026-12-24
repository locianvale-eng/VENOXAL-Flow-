import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import type { StudioProject } from '../../types/studio';
import { applySeriesStyle, fillTemplate, fitMusicClip, newSeriesStyle, seriesSlug, SERIES_TRACK_LABEL } from './seriesStyle';

const INITIAL_PROJECT: StudioProject = createInitialProject();
const style = newSeriesStyle({ name: 'Daily AI Tips', gradeId: 'original', intro: { text: '{series}', subtitle: 'Episode {n}', seconds: 2 }, outro: { text: 'Follow for part {n}', seconds: 2 } });

test('slug and title template', () => {
  assert.equal(seriesSlug('  Daily AI Tips! '), 'daily-ai-tips');
  assert.throws(() => seriesSlug('!!'));
  assert.equal(fillTemplate(style.episodeTitleFormat, { series: 'S', n: 3, title: 'T' }), 'S #3: T');
});

test('cards overlay the first and last seconds, keep the length, and are replaced on a second run', () => {
  const p = { ...INITIAL_PROJECT, duration: 20 };
  const one = applySeriesStyle(p, style, { episodeNumber: 3, episodeTitle: 'Free tools' });
  const two = applySeriesStyle(one.project, style, { episodeNumber: 4, episodeTitle: 'More' });
  for (const r of [one, two]) {
    const cards = r.project.tracks.filter((t) => t.label === SERIES_TRACK_LABEL).flatMap((t) => t.clips);
    assert.equal(cards.length, 2);
    assert.deepEqual(cards.map((c) => [c.startTime, c.duration]), [[0, 2], [18, 2]]);
    assert.equal(r.project.duration, 20);
    assert.equal(r.project.exportSettings.aspectRatio, '9:16');
  }
  assert.equal(two.title, 'Daily AI Tips #4: More');
  assert.match(two.project.tracks.flatMap((t) => t.clips).find((c) => c.id.endsWith('intro'))!.textStyle!.content, /Episode 4/);
});

test('music is looped to the video length', () => {
  const track = INITIAL_PROJECT.tracks.find((t) => t.type === 'audio')!;
  const clip = { ...track.clips[0], id: 'm', sourceDuration: 8, duration: 8 };
  const p = { ...INITIAL_PROJECT, tracks: [{ ...track, clips: [clip] }] };
  const out = fitMusicClip(p, 'm', 20, 0.2).tracks[0].clips;
  assert.deepEqual(out.map((c) => [c.startTime, c.duration]), [[0, 8], [8, 8], [16, 4]]);
  assert.throws(() => fitMusicClip(p, 'x', 20, 0.2));
});
