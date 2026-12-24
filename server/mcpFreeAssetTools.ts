/**
 * MCP tools for free assets: stock clips and photos (Pexels, Pixabay),
 * copyright-safe music by mood (Openverse), the credits file, and Hindi title
 * styles with bundled free fonts.
 */
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { mimeFromName, mediaKindFromName } from '../src/engine/mediaImport';
import { TEXT_ANIMATION_IDS } from '../src/engine/textAnimation';
import { describeTitleStyles, TITLE_STYLE_IDS } from '../src/engine/titleStyles';
import { callBrowser } from './browserBridge';
import { creditsText, readCredits } from './freeAssets';
import { serveMediaFile } from './mediaFiles';
import { downloadMusic, MUSIC_MOOD_IDS, MUSIC_MOODS, searchMusic } from './musicLibrary';
import { configuredProviders, downloadStock, NO_KEY_HELP, searchStock } from './stockMedia';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

const MINUTE = 60_000;

/** Hands downloaded files to the open editor the same way import_media does. */
function filesForBrowser(paths: string[]) {
  return paths.map((p) => {
    const name = path.basename(p);
    const kind = mediaKindFromName(name);
    if (!kind) throw new Error(`Downloaded file "${name}" is not a media file the editor can open.`);
    return {
      url: serveMediaFile({ path: p, name, kind, mimeType: mimeFromName(name), sizeBytes: 0 }),
      name,
      mimeType: mimeFromName(name),
    };
  });
}

const placementSchema = {
  track: z
    .enum(['auto', 'video', 'overlay'])
    .default('auto')
    .describe('auto/video: one after another on the main video track. overlay: picture-in-picture layer.'),
  startTime: z.number().min(0).optional().describe('Timeline seconds for the first item. Default: end of the video track.'),
  imageDuration: z.number().min(0.5).max(60).default(3).describe('Seconds each photo stays on screen.'),
  replace: z.boolean().default(false).describe('Clear the timeline (demo clips too) first. Use only on the first import.'),
};

export function registerFreeAssetTools(server: McpServer): void {
  // ------------------------------------------------------------ stock media
  server.registerTool(
    'search_stock_media',
    {
      title: 'Search free stock media',
      description:
        'Searches free stock videos or photos on Pexels and Pixabay (free to use in any video, no credit required). ' +
        'Search in English with concrete words ("mumbai street night", "chai pouring slow motion", "mountain sunrise drone"). ' +
        'Returns ids, size, orientation, length, creator and a thumbnailUrl you can look at. Then add_stock_media with the ids you pick. ' +
        'For a 9:16 reel ask for orientation "portrait".',
      inputSchema: {
        query: z.string().min(1).max(100),
        kind: z.enum(['video', 'photo']).default('video'),
        provider: z.enum(['all', 'pexels', 'pixabay']).default('all'),
        orientation: z.enum(['any', 'landscape', 'portrait', 'square']).default('any'),
        minDurationSec: z.number().min(0).optional().describe('Videos only.'),
        maxDurationSec: z.number().min(1).optional().describe('Videos only.'),
        count: z.number().int().min(1).max(30).default(8),
      },
    },
    async (args) => {
      try {
        return text(await searchStock(args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'add_stock_media',
    {
      title: 'Add stock media',
      description:
        'Downloads stock videos/photos found with search_stock_media (once; saved in media/stock/) and puts them on the timeline in the order given, as one undo step. ' +
        'Their licenses are recorded in media/credits.json. Returns the new clip ids, like import_media.',
      inputSchema: {
        ids: z.array(z.string()).min(1).max(20).describe('Ids from search_stock_media, e.g. "pexels-video-123".'),
        quality: z.enum(['sd', 'hd', 'full_hd', '4k']).default('hd').describe('hd = up to 1080p (good default); sd = 720p (faster); 4k = biggest files.'),
        ...placementSchema,
      },
    },
    async ({ ids, quality, track, startTime, imageDuration, replace }) => {
      try {
        const downloads = [];
        for (const id of ids) downloads.push(await downloadStock(id, quality));
        const res = await callBrowser(
          'import_media',
          { files: filesForBrowser(downloads.map((d) => d.filePath)), placement: { track, startTime, imageDuration, replace } },
          Math.max(2 * MINUTE, ids.length * 30_000)
        );
        return text({
          ...(res as object),
          downloaded: downloads.map((d) => ({ id: d.item.id, file: d.credit.file, width: d.file.width, height: d.file.height, credit: d.credit.attribution })),
          license: 'Free to use, no credit required. Credits are kept in media/CREDITS.txt anyway.',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  // ------------------------------------------------------------ music
  server.registerTool(
    'search_music',
    {
      title: 'Search free music',
      description:
        'Finds copyright-safe music by mood on Openverse (Jamendo, Free Music Archive, ccMixter, Wikimedia...). No key needed (Freesound is used when Openverse is over its daily limit and FREESOUND_API_KEY is set). ' +
        'Only CC0, public domain and CC BY tracks are returned, which are allowed in any video, also monetised ones; CC BY needs the artist credited in the description. ' +
        `Moods: ${MUSIC_MOODS.map((m) => `${m.id} (${m.label})`).join(', ')}. ` +
        'Add a query for more detail ("piano", "flute", "female vocal"). Then add_music with the id you pick.',
      inputSchema: {
        mood: z.enum(MUSIC_MOOD_IDS).optional(),
        query: z.string().max(80).optional().describe('Extra words, in English.'),
        minDurationSec: z.number().min(0).optional().describe('E.g. the length of the video.'),
        maxDurationSec: z.number().min(1).optional(),
        noAttribution: z.boolean().default(false).describe('Only tracks that need no credit (CC0 / public domain). Fewer results.'),
        count: z.number().int().min(1).max(20).default(6),
      },
    },
    async (args) => {
      try {
        return text(await searchMusic(args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'add_music',
    {
      title: 'Add music',
      description:
        'Downloads a track from search_music (once; saved in media/music/), keeps its license in media/credits.json and puts it on an audio track. ' +
        'Returns the clip id, and the credit line to use when attributionRequired is true. beat_sync and apply_template follow this music.',
      inputSchema: {
        id: z.string().describe('Id from search_music, e.g. "openverse-…".'),
        startTime: z.number().min(0).default(0),
        volume: z.number().min(0).max(2).optional().describe('0-2; 0.3-0.5 keeps music under speech or a voiceover.'),
      },
    },
    async ({ id, startTime, volume }) => {
      try {
        const { track, filePath, credit } = await downloadMusic(id);
        const res = (await callBrowser(
          'import_media',
          { files: filesForBrowser([filePath]), placement: { track: 'audio', startTime } },
          3 * MINUTE
        )) as { imported?: Array<{ clipId: string }> };
        const clipId = res.imported?.[0]?.clipId;
        if (clipId && volume !== undefined) {
          await callBrowser('apply_edits', { edits: [{ type: 'set_volume', clipId, volume, reason: 'Music level' }] });
        }
        return text({
          ...res,
          music: { id: track.id, title: track.title, creator: track.creator, durationSec: track.durationSec, license: track.license },
          attributionRequired: credit.attributionRequired,
          credit: credit.attribution,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'get_credits',
    {
      title: 'Get credits',
      description:
        'Lists every stock clip, photo and music track used so far with its license, plus ready-to-paste credit text for the video description. Also saved as media/CREDITS.txt.',
      inputSchema: {},
    },
    async () => {
      const credits = readCredits();
      return text({
        descriptionText: creditsText(credits),
        items: credits,
        stockProvidersReady: configuredProviders(),
        stockSetup: configuredProviders().length ? undefined : NO_KEY_HELP,
      });
    }
  );

  // ------------------------------------------------------------ title styles
  server.registerTool(
    'list_title_styles',
    {
      title: 'List title styles',
      description:
        'Lists the ready-made animated title designs (Clean Title, Reel Caption, Clean Subtitle, Bold Impact, Lower Third, Quote Card... and Hindi-flavoured ones like Bollywood Gold and Festival) ' +
        'and the free bundled fonts (English and Devanagari letters), with what each suits.',
      inputSchema: {},
    },
    async () => text(describeTitleStyles())
  );

  server.registerTool(
    'add_title',
    {
      title: 'Add styled title',
      description:
        'Adds an animated title in one of the title styles, as one undo step. Titles are in English by default ("clean-title" is a good default style); ' +
        'only for a Hindi video write Hindi in Devanagari ("नमस्ते दोस्तों"). Use \\n for a second line. ' +
        'Check the look with capture_frame (a moment after startTime, once the animation has played).',
      inputSchema: {
        text: z.string().min(1).max(160),
        styleId: z.enum(TITLE_STYLE_IDS),
        startTime: z.number().min(0).default(0),
        duration: z.number().min(0.5).max(30).optional().describe("Seconds on screen. Default: the style's own."),
        fontFamily: z.string().optional().describe('Swap the font for another one from list_title_styles.'),
        fontSize: z.number().min(12).max(200).optional(),
        color: z.string().optional().describe('Text colour, e.g. "#FFD24A".'),
        animation: z.enum(TEXT_ANIMATION_IDS).optional(),
        x: z.number().min(0).max(100).optional().describe('Horizontal centre, % of width.'),
        y: z.number().min(0).max(100).optional().describe('Vertical centre, % of height.'),
      },
    },
    async (args) => {
      try {
        return text(await callBrowser('add_title', args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'style_text',
    {
      title: 'Restyle text',
      description:
        'Gives existing text clips (captions, template titles, auto captions) a title style, as one undo step. Each clip keeps its own position unless x/y are given. ' +
        'clipIds "all" restyles every text clip on unlocked tracks, e.g. to make all captions "reel-caption" style.',
      inputSchema: {
        clipIds: z.union([z.array(z.string()).min(1).max(200), z.literal('all')]),
        styleId: z.enum(TITLE_STYLE_IDS),
        fontFamily: z.string().optional(),
        fontSize: z.number().min(12).max(200).optional(),
        color: z.string().optional(),
        animation: z.enum(TEXT_ANIMATION_IDS).optional(),
        x: z.number().min(0).max(100).optional(),
        y: z.number().min(0).max(100).optional(),
      },
    },
    async (args) => {
      try {
        return text(await callBrowser('style_text', args));
      } catch (err) {
        return fail(err);
      }
    }
  );
}
