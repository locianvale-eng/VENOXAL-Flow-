import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildMetadata, cleanTags, tagsLength, watchUrl } from './metadata';
import { accessToken, finishLogin, readClient, readToken, saveToken, startLogin, type GoogleEndpoints } from './auth';
import { uploadVideo } from './upload';
import { latestExport } from './tools';

const EP: GoogleEndpoints = { auth: 'https://auth.test/o', token: 'https://token.test/t', api: 'https://api.test/v3', upload: 'https://up.test/v3' };

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yt-'));
}

function withClient(dir: string, kind: 'installed' | 'web' = 'installed') {
  fs.writeFileSync(path.join(dir, 'client_secret_123.apps.googleusercontent.com.json'), JSON.stringify({ [kind]: { client_id: 'cid', client_secret: 'csec' } }));
}

test('metadata: limits, brackets, credits and tags budget', () => {
  const long = 'x'.repeat(130);
  const { metadata, warnings } = buildMetadata({
    title: `My <best> video ${long}`,
    description: 'First line',
    tags: ['#travel', 'Travel', 'street food', 'a,b', ...Array.from({ length: 60 }, (_, i) => `tag number ${i}`)],
    madeForKids: false,
    credits: 'Music: Song by Someone (CC BY)',
  });
  assert.equal(Array.from(metadata.snippet.title).length, 100);
  assert.ok(!/[<>]/.test(metadata.snippet.title));
  assert.match(metadata.snippet.description, /First line\n\nMusic: Song/);
  assert.equal(metadata.snippet.tags[0], 'travel');
  assert.ok(!metadata.snippet.tags.includes('Travel'), 'duplicate dropped');
  assert.ok(metadata.snippet.tags.includes('a b'));
  assert.ok(tagsLength(metadata.snippet.tags) <= 500);
  assert.equal(metadata.status.privacyStatus, 'private');
  assert.equal(metadata.status.selfDeclaredMadeForKids, false);
  assert.equal(metadata.snippet.categoryId, '22');
  assert.ok(warnings.some((w) => /Tags left out/.test(w)));
  assert.throws(() => buildMetadata({ title: ' <> ', madeForKids: false }), /title is empty/);
});

test('metadata: description cut by bytes (Hindi safe), schedule forces private', () => {
  const hindi = 'नमस्ते '.repeat(400);
  const { metadata } = buildMetadata({ title: 't', description: hindi, madeForKids: true, privacy: 'public', publishAt: new Date(Date.now() + 3600_000).toISOString(), category: 'education' });
  assert.ok(Buffer.byteLength(metadata.snippet.description) <= 5000);
  assert.ok(!metadata.snippet.description.includes('\uFFFD'));
  assert.equal(metadata.status.privacyStatus, 'private');
  assert.ok(metadata.status.publishAt);
  assert.equal(metadata.snippet.categoryId, '27');
  assert.throws(() => buildMetadata({ title: 't', madeForKids: false, publishAt: 'tomorrow' }), /not a date/);
  assert.equal(cleanTags(['"quoted"']).tags[0], 'quoted');
  assert.equal(watchUrl('abc', true), 'https://www.youtube.com/shorts/abc');
});

test('client file: desktop client read, web client refused with a clear message', () => {
  const dir = tmpDir();
  assert.equal(readClient(dir), null);
  withClient(dir);
  assert.deepEqual({ ...readClient(dir)!, file: '' }, { clientId: 'cid', clientSecret: 'csec', file: '' });
  const web = tmpDir();
  withClient(web, 'web');
  assert.throws(() => readClient(web), /Desktop app/);
});

test('sign-in: PKCE link, code exchange, token saved with channel, refresh later', async () => {
  const dir = tmpDir();
  withClient(dir);
  const prev = process.env.VENOXAL_YOUTUBE_DIR;
  process.env.VENOXAL_YOUTUBE_DIR = dir;
  try {
    const { url, state, redirectUri } = startLogin(readClient(dir)!, 'http://127.0.0.1:3000', EP);
    const u = new URL(url);
    assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:3000/api/youtube/callback');
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(u.searchParams.get('access_type'), 'offline');
    assert.match(u.searchParams.get('scope')!, /youtube\.upload/);

    const calls: { url: string; body?: string }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url === EP.token) {
        const p = new URLSearchParams(String(init?.body));
        if (p.get('grant_type') === 'authorization_code') {
          assert.equal(p.get('code'), 'the-code');
          assert.equal(p.get('redirect_uri'), redirectUri);
          assert.ok(p.get('code_verifier')!.length >= 43);
          return Response.json({ access_token: 'a1', refresh_token: 'r1', expires_in: 3600 });
        }
        assert.equal(p.get('refresh_token'), 'r1');
        return Response.json({ access_token: 'a2', expires_in: 3600 });
      }
      if (url.startsWith(`${EP.api}/channels`)) return Response.json({ items: [{ id: 'UC1', snippet: { title: 'Venoxal' } }] });
      throw new Error(`unexpected ${url}`);
    };
    const token = await finishLogin(state, 'the-code', fetcher, EP, dir);
    assert.deepEqual(token.channel, { id: 'UC1', title: 'Venoxal' });
    await assert.rejects(finishLogin(state, 'again', fetcher, EP, dir), /old or was not started/);
    assert.equal(await accessToken(fetcher, EP, dir), 'a1');
    saveToken({ ...readToken(dir)!, expires_at: Date.now() - 1 }, dir);
    assert.equal(await accessToken(fetcher, EP, dir), 'a2');
    assert.equal(readToken(dir)!.refresh_token, 'r1', 'refresh token kept');
  } finally {
    if (prev === undefined) delete process.env.VENOXAL_YOUTUBE_DIR;
    else process.env.VENOXAL_YOUTUBE_DIR = prev;
  }
});

test('upload: resumable start with metadata, file bytes streamed, thumbnail set', async () => {
  const dir = tmpDir();
  withClient(dir);
  saveToken({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 3600_000 }, dir);
  const video = path.join(dir, 'clip.mp4');
  fs.writeFileSync(video, Buffer.alloc(200_000, 7));
  const thumb = path.join(dir, 'thumb.png');
  fs.writeFileSync(thumb, Buffer.from([137, 80, 78, 71]));
  const { metadata } = buildMetadata({ title: 'Hello', madeForKids: false, tags: ['a'] });
  let uploadedBytes = 0;
  const fetcher = async (url: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    assert.equal(h.get('authorization'), 'Bearer tok');
    if (url.startsWith(`${EP.upload}/videos?uploadType=resumable`)) {
      assert.equal(h.get('x-upload-content-length'), '200000');
      assert.equal(h.get('x-upload-content-type'), 'video/mp4');
      assert.equal(JSON.parse(String(init?.body)).snippet.title, 'Hello');
      return new Response(null, { status: 200, headers: { location: 'https://up.test/session/1' } });
    }
    if (url === 'https://up.test/session/1') {
      uploadedBytes = (await new Response(init?.body as BodyInit).arrayBuffer()).byteLength;
      return Response.json({ id: 'vid123', status: { privacyStatus: 'private', uploadStatus: 'uploaded' } });
    }
    if (url.startsWith(`${EP.upload}/thumbnails/set?videoId=vid123`)) return Response.json({});
    throw new Error(`unexpected ${url}`);
  };
  const res = await uploadVideo(video, metadata, { thumbnail: thumb, fetcher, endpoints: EP, dir });
  assert.equal(uploadedBytes, 200_000);
  assert.deepEqual(res, { videoId: 'vid123', privacyStatus: 'private', uploadStatus: 'uploaded', thumbnail: 'set' });
});

test('upload: quota error explained in plain words', async () => {
  const dir = tmpDir();
  withClient(dir);
  saveToken({ access_token: 'tok', expires_at: Date.now() + 3600_000 }, dir);
  const video = path.join(dir, 'clip.mov');
  fs.writeFileSync(video, Buffer.alloc(10));
  const { metadata } = buildMetadata({ title: 'Hello', madeForKids: false });
  const fetcher = async () => Response.json({ error: { message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 });
  await assert.rejects(uploadVideo(video, metadata, { fetcher, endpoints: EP, dir }), /daily YouTube upload quota/);
  await assert.rejects(uploadVideo(path.join(dir, 'x.avi'), metadata, { fetcher, endpoints: EP, dir }), /not a video/);
});

test('latestExport picks the newest video file', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'a.mp4'), '1');
  fs.writeFileSync(path.join(dir, 'thumb.png'), '1');
  const later = path.join(dir, 'b.mov');
  fs.writeFileSync(later, '1');
  fs.utimesSync(later, new Date(), new Date(Date.now() + 5000));
  assert.equal(latestExport(dir), later);
  assert.equal(latestExport(path.join(dir, 'missing')), null);
});
