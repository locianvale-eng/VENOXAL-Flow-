/**
 * MCP tools to upload a finished video to the owner's YouTube channel with
 * their own Google sign-in (free YouTube Data API). Two steps on purpose:
 * prepare_youtube_upload shows exactly what will be posted and gives a code;
 * upload_to_youtube needs that code, after the person has said yes.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import type { Express } from 'express';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { creditsText, readCredits } from '../freeAssets';
import { localOnly } from '../localOnly';
import { findClientFile, finishLogin, forgetToken, readClient, readToken, startLogin, youtubeDir } from './auth';
import { buildMetadata, watchUrl, YT_CATEGORY_NAMES, YT_PRIVACY, type CleanMetadata } from './metadata';
import { uploadVideo, videoMime } from './upload';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});
const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

const SETUP_DOC = 'docs/youtube.md';
const PRIVATE_NOTE =
  'Google locks videos uploaded through a new, unaudited Google Cloud project to private, whatever privacy you ask for. The owner can watch them in YouTube Studio. To post public or unlisted videos through this tool, the project needs Google\'s free API audit (see docs/youtube.md); or upload as private here and publish by uploading the same file in YouTube Studio.';

let appOrigin = `http://127.0.0.1:${Number(process.env.PORT) || 3000}`;
/** server.ts tells us the real port after it starts listening. */
export function setYouTubeAppPort(port: number): void {
  appOrigin = `http://127.0.0.1:${port}`;
}

function openInBrowser(url: string): boolean {
  try {
    const [cmd, args] =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]]
        : process.platform === 'darwin'
          ? ['open', [url]]
          : ['xdg-open', [url]];
    const child = spawn(cmd as string, args as string[], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Newest MP4/MOV/WebM in the exports folder. */
export function latestExport(exportDir: string): string | null {
  if (!fs.existsSync(exportDir)) return null;
  const files = fs
    .readdirSync(exportDir)
    .filter((f) => /\.(mp4|mov|webm|m4v)$/i.test(f))
    .map((f) => ({ f: path.join(exportDir, f), t: fs.statSync(path.join(exportDir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files[0]?.f ?? null;
}

interface PreparedUpload {
  file: string;
  metadata: CleanMetadata;
  thumbnail?: string;
  short: boolean;
  createdAt: number;
}
const prepared = new Map<string, PreparedUpload>();
const PREPARED_TTL = 30 * 60_000;

/** For tests. */
export function preparedUploads(): Map<string, PreparedUpload> {
  return prepared;
}

export function registerYouTubeRoutes(app: Express): void {
  app.use('/api/youtube', localOnly);
  app.get('/api/youtube/callback', async (req, res) => {
    const page = (title: string, body: string) =>
      res
        .type('html')
        .send(
          `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;background:#0f1115;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:520px;text-align:center"><h2>${title}</h2><p>${body}</p></div></body>`
        );
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    if (req.query.error) {
      page('YouTube not connected', `Google said: ${esc(String(req.query.error))}. You can close this tab and ask Claude to try again.`);
      return;
    }
    try {
      const token = await finishLogin(String(req.query.state ?? ''), String(req.query.code ?? ''));
      page(
        'YouTube connected ✓',
        `${token.channel ? `Channel: <b>${esc(token.channel.title)}</b>. ` : ''}You can close this tab. Claude will still ask you before every upload.`
      );
    } catch (err) {
      res.status(400);
      page('YouTube not connected', esc(err instanceof Error ? err.message : String(err)));
    }
  });
}

export function registerYouTubeTools(server: McpServer, exportDir: string): void {
  server.registerTool(
    'youtube_status',
    {
      title: 'YouTube status',
      description: 'Shows whether YouTube upload is set up on this computer (Google client file, sign-in, channel name) and what to do next.',
      inputSchema: {},
    },
    async () => {
      try {
        const clientFile = findClientFile();
        let clientProblem: string | undefined;
        try {
          readClient();
        } catch (err) {
          clientProblem = err instanceof Error ? err.message : String(err);
        }
        const token = readToken();
        const next = !clientFile
          ? `One-time setup by the person (about 10 minutes, free): follow ${SETUP_DOC} to make a Google Cloud OAuth client of type "Desktop app" and put its JSON file in ${youtubeDir()}. Never ask them to paste keys or passwords into the chat.`
          : clientProblem
            ? clientProblem
            : !token
              ? 'Run youtube_connect; the person signs in with Google in their browser.'
              : 'Ready. To upload: export_video, then prepare_youtube_upload, show the person the preview and wait for their yes, then upload_to_youtube.';
        return text({
          clientFile: clientFile ?? undefined,
          connected: Boolean(token),
          channel: token?.channel,
          folder: youtubeDir(),
          next,
          note: PRIVATE_NOTE,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'youtube_connect',
    {
      title: 'Connect YouTube',
      description:
        'Opens Google sign-in in the person\'s browser so this app may upload to their YouTube channel (their own Google Cloud client, set up once per docs/youtube.md). The sign-in token is saved only on this computer. Returns the link too, in case no browser opened. Afterwards check with youtube_status.',
      inputSchema: {},
    },
    async () => {
      try {
        const client = readClient();
        if (!client) {
          return fail(
            new Error(`No Google client file in ${youtubeDir()}. The person needs the one-time setup in ${SETUP_DOC} first (free). Do not ask them to paste keys into the chat.`)
          );
        }
        const { url } = startLogin(client, appOrigin);
        const opened = openInBrowser(url);
        return text({
          opened,
          signInUrl: url,
          tell:
            'A Google sign-in page opened in the browser. Choose the channel\'s Google account, allow upload access, then come back. ' +
            'If Google warns "Google hasn\'t verified this app", that is the person\'s own app: click Advanced, then Go to (app name).',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'youtube_disconnect',
    {
      title: 'Disconnect YouTube',
      description: 'Deletes the saved YouTube sign-in from this computer.',
      inputSchema: {},
    },
    async () => text({ removed: forgetToken() })
  );

  server.registerTool(
    'prepare_youtube_upload',
    {
      title: 'Prepare YouTube upload',
      description:
        'Step 1 of 2. Checks the video file and the title, description and tags you wrote against YouTube\'s limits and returns exactly what will be posted plus a confirmCode. Nothing is uploaded. ' +
        'Write a clear, searchable title (under 70 characters reads best), a description whose first two lines sell the video, and 5-15 tags; English unless the user asks otherwise. ' +
        'Then SHOW the person the title, description, tags, privacy and file, and ask whether to upload. Only after they clearly say yes in this conversation, call upload_to_youtube with the code.',
      inputSchema: {
        file: z.string().optional().describe('Video file to upload. Default: the newest export in the exports folder.'),
        title: z.string().min(1).max(200),
        description: z.string().max(6000).default(''),
        tags: z.array(z.string()).max(60).default([]),
        category: z.enum(YT_CATEGORY_NAMES).default('people').describe('YouTube category.'),
        privacy: z.enum(YT_PRIVACY).default('private').describe('Default private; the person can make it public later.'),
        madeForKids: z.boolean().describe('Is the video made for children? YouTube requires an answer; ask the person if unsure.'),
        short: z.boolean().default(false).describe('A vertical video under 3 minutes: adds #Shorts and returns a Shorts link.'),
        thumbnail: z.string().optional().describe('PNG/JPG made with make_thumbnail (the 1280x720 one), under 2 MB. Not used for Shorts.'),
        includeCredits: z.boolean().default(true).describe('Append the credits of free music and footage used (get_credits).'),
        publishAt: z.string().optional().describe('Schedule: ISO date-time to go public automatically, e.g. 2026-12-24T18:30:00+05:30.'),
      },
    },
    async (args) => {
      try {
        const file = args.file ? path.resolve(args.file) : latestExport(exportDir);
        if (!file) throw new Error(`No video file given and nothing in ${exportDir}. Run export_video first.`);
        if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
        videoMime(file);
        const sizeMb = fs.statSync(file).size / 1024 / 1024;
        let thumbnail: string | undefined;
        if (args.thumbnail && !args.short) {
          thumbnail = path.resolve(args.thumbnail);
          if (!fs.existsSync(thumbnail)) throw new Error(`Thumbnail not found: ${thumbnail}`);
        }
        const credits = args.includeCredits ? readCredits() : [];
        let description = args.description;
        if (args.short && !/#shorts\b/i.test(`${args.title} ${description}`)) description = `${description}\n\n#Shorts`.trim();
        const { metadata, warnings } = buildMetadata({
          title: args.title,
          description,
          tags: args.tags,
          category: args.category,
          privacy: args.privacy,
          madeForKids: args.madeForKids,
          credits: credits.length ? creditsText(credits) : undefined,
          publishAt: args.publishAt,
        });
        for (const [k, v] of prepared) if (Date.now() - v.createdAt > PREPARED_TTL) prepared.delete(k);
        const confirmCode = crypto.randomBytes(3).toString('hex');
        prepared.set(confirmCode, { file, metadata, thumbnail, short: args.short, createdAt: Date.now() });
        const token = readToken();
        return text({
          confirmCode,
          willUpload: {
            file,
            sizeMb: Number(sizeMb.toFixed(1)),
            title: metadata.snippet.title,
            description: metadata.snippet.description,
            tags: metadata.snippet.tags,
            category: args.category,
            privacy: metadata.status.privacyStatus,
            publishAt: metadata.status.publishAt,
            madeForKids: metadata.status.selfDeclaredMadeForKids,
            thumbnail,
            channel: token?.channel?.title,
          },
          warnings: warnings.length ? warnings : undefined,
          connected: Boolean(token),
          next: token
            ? 'Show this to the person and ask "Upload this to YouTube?". Only on a clear yes, call upload_to_youtube with the confirmCode. The code works once and for 30 minutes.'
            : 'YouTube is not connected yet: run youtube_connect first (the code stays valid for 30 minutes).',
          note: PRIVATE_NOTE,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'upload_to_youtube',
    {
      title: 'Upload to YouTube',
      description:
        'Step 2 of 2. Uploads exactly what prepare_youtube_upload showed. ONLY call this after the person has seen that preview and clearly said yes to uploading in this conversation, never on your own initiative and never to retry with changed details without asking again. Large files can take several minutes.',
      inputSchema: {
        confirmCode: z.string().describe('The code from prepare_youtube_upload.'),
      },
    },
    async ({ confirmCode }) => {
      try {
        const job = prepared.get(confirmCode.trim());
        if (!job || Date.now() - job.createdAt > PREPARED_TTL) {
          throw new Error('Unknown or expired confirmCode. Run prepare_youtube_upload again and show the person the preview.');
        }
        prepared.delete(confirmCode.trim());
        const res = await uploadVideo(job.file, job.metadata, { thumbnail: job.thumbnail });
        return text({
          uploaded: true,
          videoId: res.videoId,
          url: watchUrl(res.videoId, job.short),
          studioUrl: `https://studio.youtube.com/video/${res.videoId}/edit`,
          privacy: res.privacyStatus,
          processing: res.uploadStatus,
          thumbnail: res.thumbnail,
          note: res.privacyStatus === 'private' && job.metadata.status.privacyStatus !== 'private' ? PRIVATE_NOTE : 'YouTube needs a few minutes to process the video before it plays in HD.',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );
}
