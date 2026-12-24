import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { FetchLike } from './freeAssets';
import { creditsText, readCredits } from './freeAssets';
import { downloadStock, filterResults, interleave, orientationOf, parsePexelsPhoto, parsePexelsVideo, parsePixabayPhoto, parsePixabayVideo, pickFile, searchStock } from './stockMedia';
import { downloadMusic, filterTracks, parseFreesoundTrack, musicQuery, parseOpenverseTrack, searchMusic } from './musicLibrary';

process.env.VENOXAL_ASSET_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-assets-'));

const pexelsVideo = {
  id: 857195,
  width: 1080,
  height: 1920,
  duration: 12,
  url: 'https://www.pexels.com/video/people-walking-on-a-busy-street-857195/',
  image: 'https://images.pexels.com/videos/857195/thumb.jpeg',
  user: { name: 'Asha Rao', url: 'https://www.pexels.com/@asha' },
  video_files: [
    { id: 1, quality: 'sd', file_type: 'video/mp4', width: 540, height: 960, link: 'https://videos.pexels.com/sd.mp4' },
    { id: 2, quality: 'hd', file_type: 'video/mp4', width: 1080, height: 1920, link: 'https://videos.pexels.com/hd.mp4' },
    { id: 3, quality: 'uhd', file_type: 'video/mp4', width: 2160, height: 3840, link: 'https://videos.pexels.com/uhd.mp4' },
  ],
};
const pexelsPhoto = {
  id: 2014422,
  width: 3024,
  height: 3024,
  url: 'https://www.pexels.com/photo/chai-2014422/',
  photographer: 'Ravi K',
  photographer_url: 'https://www.pexels.com/@ravi',
  alt: 'Masala chai in a cup',
  src: { original: 'https://images.pexels.com/photos/2014422/a.jpeg', large2x: 'https://images.pexels.com/photos/2014422/a.jpeg?w=940&dpr=2', medium: 'https://m.jpg' },
};
const pixabayVideo = {
  id: 125,
  pageURL: 'https://pixabay.com/videos/id-125/',
  tags: 'india, festival, lights',
  duration: 20,
  user: 'Coverr-Free-Footage',
  user_id: 1281706,
  videos: {
    large: { url: 'https://cdn.pixabay.com/large.mp4', width: 1920, height: 1080, size: 6615235, thumbnail: 'https://cdn.pixabay.com/l.jpg' },
    medium: { url: 'https://cdn.pixabay.com/medium.mp4', width: 1280, height: 720, size: 3562083, thumbnail: 'https://cdn.pixabay.com/m.jpg' },
    small: { url: '', width: 0, height: 0, size: 0 },
  },
};
const pixabayPhoto = {
  id: 195893,
  pageURL: 'https://pixabay.com/en/blossom-bloom-flower-195893/',
  tags: 'blossom, bloom, flower',
  previewURL: 'https://cdn.pixabay.com/p.jpg',
  webformatURL: 'https://pixabay.com/get/w_640.jpg',
  webformatWidth: 640,
  webformatHeight: 360,
  largeImageURL: 'https://pixabay.com/get/l_1280.jpg',
  imageWidth: 4000,
  imageHeight: 2250,
  user: 'Josch13',
  user_id: 48777,
};
const openverseTrack = {
  id: '8624ba61-57f1-4f98-8a85-ece206c319cf',
  title: 'Sunny Morning',
  foreign_landing_url: 'https://www.jamendo.com/track/1/sunny-morning',
  url: 'https://prod-1.storage.jamendo.com/?trackid=1&format=mp31',
  creator: 'Ankit',
  creator_url: 'https://www.jamendo.com/artist/1',
  license: 'by',
  license_version: '3.0',
  license_url: 'https://creativecommons.org/licenses/by/3.0/',
  source: 'jamendo',
  filetype: 'mp3',
  duration: 125400,
  genres: ['pop'],
  tags: [{ name: 'happy' }, { name: 'guitar' }],
};

function fakeFetch(routes: Record<string, unknown>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0), headers: { get: () => null } };
    const body = routes[key];
    return {
      ok: true,
      status: 200,
      json: async () => body,
      arrayBuffer: async () => new TextEncoder().encode(typeof body === 'string' ? body : 'data').buffer as ArrayBuffer,
      headers: { get: () => null },
    };
  };
}

test('stock parsers read Pexels and Pixabay results', () => {
  const v = parsePexelsVideo(pexelsVideo);
  assert.equal(v.id, 'pexels-video-857195');
  assert.equal(v.title, 'people walking on a busy street');
  assert.equal(v.creator, 'Asha Rao');
  assert.equal(orientationOf(v.width, v.height), 'portrait');
  assert.equal(pickFile(v, 'hd')?.url, 'https://videos.pexels.com/hd.mp4');
  assert.equal(pickFile(v, 'sd')?.url, 'https://videos.pexels.com/sd.mp4');
  assert.equal(pickFile(v, '4k')?.url, 'https://videos.pexels.com/uhd.mp4');

  const p = parsePexelsPhoto(pexelsPhoto);
  assert.equal(p.id, 'pexels-photo-2014422');
  assert.equal(p.title, 'Masala chai in a cup');
  assert.equal(pickFile(p, 'hd')?.url, pexelsPhoto.src.large2x);
  assert.equal(p.files[0].url, pexelsPhoto.src.original);

  const xv = parsePixabayVideo(pixabayVideo);
  assert.equal(xv.files.length, 2, 'empty size entries are dropped');
  assert.equal(xv.thumbnailUrl, 'https://cdn.pixabay.com/m.jpg');
  assert.equal(xv.creatorUrl, 'https://pixabay.com/users/Coverr-Free-Footage-1281706/');
  assert.equal(pickFile(xv, 'sd')?.url, 'https://cdn.pixabay.com/medium.mp4');

  const xp = parsePixabayPhoto(pixabayPhoto);
  assert.equal(xp.files[0].width, 1280);
  assert.equal(xp.files[0].height, 720);
});

test('filterResults applies orientation and duration; interleave mixes providers', () => {
  const items = [parsePexelsVideo(pexelsVideo), parsePixabayVideo(pixabayVideo)];
  assert.deepEqual(filterResults(items, { query: 'x', kind: 'video', orientation: 'portrait' }).map((i) => i.provider), ['pexels']);
  assert.deepEqual(filterResults(items, { query: 'x', kind: 'video', minDurationSec: 15 }).map((i) => i.provider), ['pixabay']);
  assert.deepEqual(interleave([[1, 3, 5], [2]], 4), [1, 2, 3, 5]);
});

test('searchStock explains the free key setup when no key is set', async () => {
  delete process.env.PEXELS_API_KEY;
  delete process.env.PIXABAY_API_KEY;
  await assert.rejects(searchStock({ query: 'chai', kind: 'photo' }, fakeFetch({})), /PEXELS_API_KEY=.*\.env.*Never ask for the key in chat/);
});

test('searchStock queries both providers with their keys and downloads with credits', async () => {
  process.env.PEXELS_API_KEY = 'pk';
  process.env.PIXABAY_API_KEY = 'xk';
  const calls: string[] = [];
  const f = fakeFetch(
    {
      'api.pexels.com/videos/search': { videos: [pexelsVideo] },
      'pixabay.com/api/videos/': { hits: [pixabayVideo] },
      'videos.pexels.com/hd.mp4': 'MP4DATA',
    },
    calls
  );
  const res = await searchStock({ query: 'street', kind: 'video', count: 5 }, f);
  assert.deepEqual(res.results.map((r) => r.id), ['pexels-video-857195', 'pixabay-video-125']);
  assert.ok(calls.some((c) => c.includes('pixabay.com/api/videos/?key=xk&q=street')));

  const d = await downloadStock('pexels-video-857195', 'hd', f);
  assert.ok(d.filePath.endsWith('.mp4'));
  assert.equal(fs.readFileSync(d.filePath, 'utf8'), 'MP4DATA');
  const credits = readCredits();
  assert.equal(credits[0].id, 'pexels-video-857195');
  assert.equal(credits[0].attributionRequired, false);
  assert.match(creditsText(credits), /Video by Asha Rao on Pexels/);
  // Second download reuses the file.
  const before = calls.length;
  await downloadStock('pexels-video-857195', 'hd', f);
  assert.equal(calls.length, before);
});

test('music: mood query, Openverse parsing, safe-license filter and credits', async () => {
  assert.equal(musicQuery({ mood: 'happy' }), 'happy cheerful');
  assert.equal(musicQuery({ mood: 'indian', query: 'flute' }), 'flute indian');
  assert.throws(() => musicQuery({ mood: 'nope' }), /Unknown mood/);

  const t = parseOpenverseTrack(openverseTrack);
  assert.equal(t.id, 'openverse-8624ba61-57f1-4f98-8a85-ece206c319cf');
  assert.equal(t.license, 'CC BY 3.0');
  assert.equal(t.durationSec, 125.4);
  assert.equal(t.attributionRequired, true);
  assert.match(t.attribution, /"Sunny Morning" by Ankit \(CC BY 3.0/);
  assert.equal(filterTracks([t], { noAttribution: true }).length, 0);
  assert.equal(filterTracks([t], { maxDurationSec: 60 }).length, 0);

  const calls: string[] = [];
  const f = fakeFetch(
    {
      'api.openverse.org/v1/audio/?': { results: [openverseTrack, { ...openverseTrack, id: 'x', filetype: 'mid' }] },
      'storage.jamendo.com': 'MP3DATA',
    },
    calls
  );
  const res = await searchMusic({ mood: 'happy', count: 5 }, f);
  assert.equal(res.results.length, 1, 'unplayable file types are dropped');
  assert.ok(calls[0].includes('license=cc0,pdm,by') && calls[0].includes('category=music'));
  assert.equal('audioUrl' in res.results[0], false);

  const d = await downloadMusic(t.id, f);
  assert.ok(d.filePath.endsWith('.mp3'));
  assert.match(creditsText(readCredits()), /Credits \(required by the license\):\n- "Sunny Morning" by Ankit/);
});

test('music lookup refuses licenses that are not safe for every video', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const f = fakeFetch({ [`api.openverse.org/v1/audio/${id}/`]: { ...openverseTrack, id, license: 'by-nc' } });
  await assert.rejects(downloadMusic(`openverse-${id}`, f), /not safe/);
});

test('music falls back to Freesound when Openverse is over its limit, with safe licenses only and no key in the address', async () => {
  const before = process.env.FREESOUND_API_KEY;
  const sound = (id: number, license: string) => ({
    id, name: `Loop ${id}`, username: 'maker', url: `https://freesound.org/s/${id}/`, duration: 61.23, tags: ['music'],
    license, previews: { 'preview-hq-mp3': `https://cdn.freesound.org/${id}.mp3` },
  });
  const urls: string[] = [];
  const f = async (url: string, init?: { headers?: Record<string, string> }) => {
    urls.push(url);
    const limited = url.includes('openverse');
    if (!limited) assert.equal(init?.headers?.Authorization, 'Token secret-key');
    const body = { results: [sound(1, 'http://creativecommons.org/publicdomain/zero/1.0/'), sound(2, 'https://creativecommons.org/licenses/by/4.0/'), sound(3, 'https://creativecommons.org/licenses/by-nc/4.0/')] };
    return { ok: !limited, status: limited ? 429 : 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0), headers: { get: () => null } };
  };
  try {
    delete process.env.FREESOUND_API_KEY;
    await assert.rejects(searchMusic({ mood: 'calm' }, f), /FREESOUND_API_KEY/);
    process.env.FREESOUND_API_KEY = 'secret-key';
    const res = await searchMusic({ mood: 'calm' }, f);
    assert.deepEqual(res.results.map((t) => [t.id, t.license, t.attributionRequired]), [['freesound-1', 'CC0', false], ['freesound-2', 'CC BY 4.0', true]]);
    assert.match(res.note, /Freesound/);
    assert.ok(urls.every((u) => !u.includes('secret-key')));
    assert.equal(parseFreesoundTrack(sound(2, 'https://creativecommons.org/licenses/by/4.0/')).durationSec, 61.2);
  } finally {
    if (before === undefined) delete process.env.FREESOUND_API_KEY; else process.env.FREESOUND_API_KEY = before;
  }
});
