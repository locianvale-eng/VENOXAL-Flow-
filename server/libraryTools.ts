/**
 * The asset library (library/index.json: 3D models, music, sounds, pictures, voices) for the app and for Claude,
 * and whole story videos (scripts/make.mjs) started from Claude.
 *   GET /api/library            what is there, with the credit line of each file
 *   GET /api/library/file/:id   one file of it (only files listed in the index)
 *   POST /api/library/used/:id  notes its credit for the video
 */
import type { Express } from 'express';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { Library } from '../scripts/lib/library.mjs';
import { readRun, timeLeft } from '../scripts/lib/runs.mjs';
import { mimeFromName } from '../src/engine/mediaImport';
import type { LibraryItem, LibraryKind } from '../src/engine/libraryItems';
import { callBrowser } from './browserBridge';
import { recordCredit, safeFileName } from './freeAssets';
import { serveMediaFile } from './mediaFiles';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const libraryRoot = () => path.resolve(process.env.VENOXAL_LIBRARY_DIR || path.join(ROOT, 'library'));
const KINDS = ['3d', 'music', 'sfx', 'voice', 'image', 'video'] as const;

interface Raw { id: string; type: string; title?: string; file: string; tags?: string[]; creator?: string; license?: string; source_url?: string; attribution?: string; attribution_required?: boolean; risk?: string; duration?: number; pose?: { kind?: string } }
function kindOf(i: Raw): LibraryKind | null {
  if (i.type === 'model3d') return '3d'; if (i.type === 'image') return 'image'; if (i.type === 'video') return 'video'; if (i.type !== 'audio') return null;
  const has = (t: string) => i.tags?.includes(t) || i.file.split('/').includes(t);
  return has('voice') ? 'voice' : has('music') ? 'music' : 'sfx';
}
const cleanTitle = (i: Raw) => String(i.title || i.id).replace(/\.(fbx|obj|glb|gltf|ogg|opus|mp3|wav|webp|png|jpe?g)$/i, '');
const creditOf = (i: Raw) => i.attribution || `"${cleanTitle(i)}"${i.creator ? ` by ${i.creator}` : ''} (${i.license ?? 'licence unknown'})`;
const inside = (root: string, f: string) => { const r = path.relative(root, f); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };

/** the files of the library that are on this computer; blocked licences are never listed */
export function readLibrary(root = libraryRoot()): (LibraryItem & { path: string })[] {
  const lib = new Library(root);
  return (lib.items as Raw[]).flatMap((i) => {
    const kind = kindOf(i), file = path.resolve(root, i.file ?? ''); if (!kind || i.risk === 'blocked' || !inside(root, file)) return [];
    let size = 0; try { size = fs.statSync(file).size; } catch { return []; }
    return [{ id: i.id, kind, title: cleanTitle(i), fileName: path.basename(file), tags: [...new Set([...(i.tags ?? []), ...(i.pose?.kind && i.pose.kind !== 'other' ? [i.pose.kind] : [])])], credit: creditOf(i), creditNeeded: !!i.attribution_required, shareAlike: i.risk === 'share-alike', license: i.license ?? '', creator: i.creator, sourceUrl: i.source_url, durationSec: i.duration, sizeBytes: size, path: file }];
  });
}
export function searchLibrary(items: LibraryItem[], query = '', kind?: LibraryKind): LibraryItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => (!kind || i.kind === kind) && words.every((w) => [i.title, i.id, i.creator ?? '', ...i.tags].join(' ').toLowerCase().includes(w)));
}

export function registerLibraryRoutes(app: Express): void {
  app.get('/api/library', (_req, res) => { try { res.json({ items: readLibrary().map(({ path: _p, ...i }) => i) }); } catch (e) { res.status(500).json({ error: `The library list could not be read: ${e instanceof Error ? e.message : e}` }); } });
  app.get('/api/library/file/:id', (req, res) => {
    const it = readLibrary().find((i) => i.id === req.params.id); if (!it) { res.status(404).json({ error: 'This file is not in the library.' }); return; }
    res.sendFile(it.path, { dotfiles: 'allow', headers: { 'Content-Type': it.kind === '3d' ? 'model/gltf-binary' : mimeFromName(it.fileName) } });
  });
  app.post('/api/library/used/:id', (req, res) => { const it = readLibrary().find((i) => i.id === req.params.id); if (!it) { res.status(404).json({ error: 'This file is not in the library.' }); return; } creditLibrary(it); res.json({ ok: true }); });
}

/** keeps the credit of a library file that is used in a video (get_credits, CREDITS.txt) */
function creditLibrary(it: ReturnType<typeof readLibrary>[number]): void {
  recordCredit({ id: `library-${it.id}`, provider: 'library', kind: it.kind, title: it.title, creator: it.creator ?? '', pageUrl: it.sourceUrl ?? '', license: it.license, attribution: it.credit, attributionRequired: it.creditNeeded, file: it.path, addedAt: new Date().toISOString() });
}

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] });
const run = (args: string[], timeout: number) => new Promise<string>((ok, no) => execFile(process.execPath, args, { cwd: ROOT, timeout, maxBuffer: 1 << 24 }, (e, out, err) => (e ? no(new Error((err || out || e.message).trim().slice(-3000))) : ok(out))));

/** folder of a story video inside the exports folder */
export const storyFolder = (exportDir: string, name: string) => { const n = safeFileName(name.trim().toLowerCase().replace(/\s+/g, '-')).replace(/^[.\-_]+/, ''); if (!n) throw new Error('Give the video a name with letters or numbers.'); return path.join(exportDir, n); };
/** where a story video is, in words Claude can pass on */
export function storyStatus(dir: string) {
  const r = readRun(dir) as null | { running: boolean; step?: string; percent?: number; start?: number; stepStart?: number; code?: number; end?: number };
  const files = ['video.mp4', 'sheet.png', 'upload.txt', 'credits.txt', 'thumbnail.png'].map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f));
  if (!r) return { state: 'not started', files };
  if (r.running) { const s = r.stepStart && r.percent ? ((Date.now() - r.stepStart) / 1000) * (100 / r.percent - 1) : null; return { state: 'running', step: r.step, percent: r.percent ?? null, thisStep: timeLeft(s), files }; }
  let summary = ''; try { summary = fs.readFileSync(path.join(dir, 'logs', 'make.log'), 'utf8').slice(-2500); } catch { /* started by hand */ }
  return { state: r.end && !r.code ? 'finished' : 'stopped (run it again, it goes on)', files, summary };
}

export function registerLibraryTools(server: McpServer, exportDir: string): void {
  server.registerTool('search_library', {
    title: 'Search the asset library', description: 'Searches the files of the own library: 3D models, music, sound effects, voices, pictures, videos, each with licence and credit. Look here before searching online. Then add_library_item with the id, or use the id in a story (model, music, sfx).',
    inputSchema: { query: z.string().max(80).default('').describe('Words from the title or tags, e.g. "ship", "whoosh", "tense".'), kind: z.enum(KINDS).optional(), limit: z.number().int().min(1).max(100).default(20) },
  }, async ({ query, kind, limit }) => { try {
    const all = readLibrary(), hits = searchLibrary(all, query, kind);
    return text({ found: hits.length, items: hits.slice(0, limit).map((i) => ({ id: i.id, kind: i.kind, title: i.title, ...(i.durationSec ? { seconds: Math.round(i.durationSec * 10) / 10 } : {}), ...(i.tags.length ? { tags: i.tags.slice(0, 6).join(' ') } : {}), ...(i.creditNeeded ? { credit: i.credit } : {}), ...(i.shareAlike ? { warning: 'share-alike licence' } : {}) })), ...(hits.length ? {} : { tip: all.length ? 'Nothing fits. Fewer words, or another kind. "node scripts/packs.mjs need story.json" names files of the owner\'s Drive library.' : 'The library is empty on this computer.' }) });
  } catch (e) { return fail(e); } });

  server.registerTool('add_library_item', {
    title: 'Add a library file to the timeline', description: 'Puts one file from search_library on the open timeline (a 3D model becomes a turning 3D clip) and keeps its credit for get_credits.',
    inputSchema: { id: z.string(), startTime: z.number().min(0).optional().describe('Timeline seconds. Default: sound at 0, pictures after the last clip.'), track: z.enum(['auto', 'overlay']).default('auto').describe('overlay: on top of the picture, 3D models without a background.'), volume: z.number().min(0).max(2).optional() },
  }, async ({ id, startTime, track, volume }) => { try {
    const it = readLibrary().find((i) => i.id === id); if (!it) throw new Error(`"${id}" is not in the library. Use search_library.`);
    const audio = it.kind === 'music' || it.kind === 'sfx' || it.kind === 'voice', name = it.fileName;
    const res = (await callBrowser('import_media', { files: [{ url: serveMediaFile({ path: it.path, name }), name, mimeType: it.kind === '3d' ? 'model/gltf-binary' : mimeFromName(name), ...(audio ? { audioRole: it.kind } : {}) }], placement: { track: audio ? 'audio' : track, startTime: startTime ?? (audio ? 0 : undefined) } }, 180_000)) as { imported?: { clipId: string }[] };
    const clipId = res.imported?.[0]?.clipId; if (clipId && volume !== undefined) await callBrowser('apply_edits', { edits: [{ type: 'set_volume', clipId, volume, reason: 'Level' }] });
    creditLibrary(it);
    return text({ ...res, ...(it.creditNeeded ? { credit: it.credit } : {}) });
  } catch (e) { return fail(e); } });

  server.registerTool('make_story_video', {
    title: 'Make a whole video from a story', description: 'Renders a whole finished video from one story (same format as story.json: {"title","look" or "theme","voice","music","scenes":[{"use":"map.route",...,"say":"..."}]} or {"recipe","data"}): voice, scenes, satellite and Blender 3D, captions, sound, checks, credits, upload text, thumbnail. Works without the editor. First call with previewOnly: true and look at the sheet; then call again without it. It runs in the background: ask story_video_status. Same name again after a stop goes on where it was.',
    inputSchema: { name: z.string().min(1).max(60).describe('Short name of the video; its folder in exports.'), story: z.record(z.string(), z.any()).optional().describe('The story. Leave out to go on with the story saved under this name.'), previewOnly: z.boolean().default(false).describe('Only one picture with a frame of every scene (minutes, not the video).') },
  }, async ({ name, story, previewOnly }) => { try {
    const dir = storyFolder(exportDir, name), file = path.join(dir, 'story.json'); if (!story && !fs.existsSync(file)) throw new Error(`There is no story "${name}" yet. Give "story".`);
    const now = readRun(dir) as null | { running: boolean }; if (now?.running) return text({ name, ...storyStatus(dir), note: 'This video is already being made; the new story was not used.' });
    fs.mkdirSync(dir, { recursive: true }); if (story) fs.writeFileSync(file, JSON.stringify(story, null, 1));
    if (previewOnly) {
      await run([path.join(ROOT, 'scripts/make.mjs'), file, dir, '--sheet-only'], 30 * 60_000); const sheet = path.join(dir, 'sheet.png');
      return { content: [{ type: 'image' as const, data: fs.readFileSync(path.join(dir, 'sheet-small.jpg')).toString('base64'), mimeType: 'image/jpeg' }, { type: 'text' as const, text: `Preview of "${name}" (large: ${sheet}). If it is right, call make_story_video with the same name and no story.` }] };
    }
    await run([path.join(ROOT, 'scripts/make.mjs'), file, dir, '--background'], 60_000);
    return text({ name, folder: dir, state: 'started', next: 'story_video_status shows percent and time left. The finished video also shows on the /exports page.' });
  } catch (e) { return fail(e); } });

  server.registerTool('story_video_status', { title: 'How far is a story video', description: 'Percent, step and time left of a video started with make_story_video; when finished, its files and what needs fixing.', inputSchema: { name: z.string() } }, async ({ name }) => { try { return text({ name, ...storyStatus(storyFolder(exportDir, name)) }); } catch (e) { return fail(e); } });

  server.registerTool('search_free_catalog', {
    title: 'Search keyless 3D/SFX/music catalogs',
    description: 'Searches 30,000+ free CC0/CC-BY 3D models, SFX, and documentary music across kenney, toxsam, mint3d, freesfx, uisfx, cc0music, and venoxal3d without API keys. Returns compact matches + ids.',
    inputSchema: {
      source: z.enum(['kenney', 'quaternius', 'nasa3d', 'toxsam', 'mint3d', 'freesfx', 'uisfx', 'cc0music', 'venoxal3d']).default('venoxal3d'),
      query: z.string().min(1).max(80),
      limit: z.number().int().min(1).max(25).default(8),
    },
  }, async ({ source, query, limit }) => {
    try {
      const { venoxalSources } = await import('../scripts/lib/venoxalSources.mjs');
      type CatalogItem = { id: string; type: string; title: string; license: string; download_url?: string };
      const fn = venoxalSources[source] as (arg: { query: string; limit: number }) => Promise<CatalogItem[]>;
      const items = await fn({ query, limit });
      return text({ source, found: items.length, items: items.map((i) => ({ id: i.id, type: i.type, title: i.title, license: i.license, url: i.download_url })) });
    } catch (e) { return fail(e); }
  });

  server.registerTool('make_3d_shape', {
    title: 'Make a 3D model from a ready shape',
    description: 'Makes a GLB for Blender scenes and puts it in the library (CC0). sdf: boulder, caisson, chamfer_cube, hollow_frame, twisted_torus, arch_gateway. cad: deep_pier, ocean_bridge, arch_bridge, column, pedestal, dome_pavilion. Needs the connected repositories (npm run repos).',
    inputSchema: {
      kind: z.enum(['sdf', 'cad']),
      shape: z.string().regex(/^[a-z_]+$/),
      seed: z.number().int().min(1).max(9999).optional().describe('Another boulder for every number.'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      id: z.string().regex(/^[a-z0-9-]+$/).optional().describe('Name in the library.'),
    },
  }, ({ kind, shape, seed, color, id }) => new Promise((done) => {
    const more = Object.entries({ seed, color, id }).flatMap(([k, v]) => (v === undefined ? [] : [`--${k}`, String(v)]));
    execFile(process.execPath, [path.join(ROOT, 'scripts/model.mjs'), kind, shape, ...more], { cwd: ROOT, timeout: 300000 }, (e, out, err) => done(e ? fail(new Error(err.trim() || e.message)) : text(out.trim())));
  }));

  server.registerTool('blender_help', {
    title: 'Blender know-how and tools',
    description: 'For a question like "underwater light": the best skill files (blender-skills, read the named file) and the best add-ons or free sources (awesome-blender).',
    inputSchema: { query: z.string().min(1).max(80), limit: z.number().int().min(1).max(10).default(4) },
  }, async ({ query, limit }) => {
    try { const { blenderHelp } = await import('../scripts/lib/repos.mjs'); return text(blenderHelp(query, { limit })); } catch (e) { return fail(e); }
  });

  server.registerTool('qa_3d_render', {
    title: 'QA check a Blender/3D render',
    description: 'Inspects rendered PNGs, frame folders, or MP4/MOV clips for all-black unlit frames, blown-out exposure, empty camera frustums, or frozen 3D animation.',
    inputSchema: {
      target: z.string().min(1).describe('Path to a rendered image, frames folder, or video file.'),
      fps: z.number().min(1).max(120).optional(),
      expectMotion: z.boolean().default(true),
    },
  }, async ({ target, fps, expectMotion }) => {
    try {
      const { inspectBlenderOutput } = await import('../scripts/lib/blenderqa.mjs');
      const res = await inspectBlenderOutput(target, { ...(fps ? { fps } : {}), expectMotion });
      return text(res);
    } catch (e) { return fail(e); }
  });
}
