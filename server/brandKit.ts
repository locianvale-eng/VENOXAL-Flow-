/**
 * Brand kit storage and MCP tools. The kit (brand/brand-kit.json) and copies of
 * the logo, watermark and font files live in the brand folder (VENOXAL_BRAND_DIR,
 * default ./brand), so it is set once and used for every video and thumbnail.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  BRAND_POSITIONS,
  DEFAULT_BRAND_KIT,
  mergeBrandKit,
  WATERMARK_POSITIONS,
  type BrandKit,
  type BrandKitUpdate,
} from '../src/engine/brand/brandKit';
import { callBrowser } from './browserBridge';
import { expandHome } from './mediaFiles';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});
const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif' };
const FONT_TYPES: Record<string, string> = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const MAX_BYTES = 20 * 1024 * 1024;

export function brandDir(): string {
  return path.resolve(expandHome(process.env.VENOXAL_BRAND_DIR || path.join(process.cwd(), 'brand')));
}

const kitPath = (dir = brandDir()) => path.join(dir, 'brand-kit.json');

export function readBrandKit(dir = brandDir()): BrandKit | null {
  try {
    const raw = JSON.parse(fs.readFileSync(kitPath(dir), 'utf8')) as Partial<BrandKit>;
    return mergeBrandKit(DEFAULT_BRAND_KIT, raw as BrandKitUpdate, raw.updatedAt ?? 0);
  } catch {
    return null;
  }
}

export function writeBrandKit(kit: BrandKit, dir = brandDir()): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(kitPath(dir), JSON.stringify(kit, null, 2));
}

/**
 * Copies a file the person points to into the brand folder under a fixed name
 * (logo.png, watermark.png, heading-font.ttf...) and returns that name.
 */
export function copyIntoBrand(source: string, role: string, types: Record<string, string>, dir = brandDir()): string {
  const abs = path.resolve(expandHome(source.trim()));
  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`File not found: ${abs}`);
  }
  if (!stat.isFile()) throw new Error(`Not a file: ${abs}`);
  const ext = path.extname(abs).toLowerCase();
  if (!types[ext]) throw new Error(`"${path.basename(abs)}" is not a supported ${role} file. Use: ${Object.keys(types).join(', ')}.`);
  if (stat.size > MAX_BYTES) throw new Error(`"${path.basename(abs)}" is larger than 20 MB.`);
  fs.mkdirSync(dir, { recursive: true });
  // Remove an older copy with another extension.
  for (const f of fs.readdirSync(dir)) if (f.startsWith(`${role}.`)) fs.rmSync(path.join(dir, f), { force: true });
  const name = `${role}${ext}`;
  fs.copyFileSync(abs, path.join(dir, name));
  return name;
}

export interface BrandFilePayload {
  name: string;
  mimeType: string;
  base64: string;
}

/** The kit plus its files as base64, for the browser. Missing files are left out and reported. */
export function brandPayload(kit: BrandKit, dir = brandDir()): { kit: BrandKit; files: Record<string, BrandFilePayload>; missing: string[] } {
  const files: Record<string, BrandFilePayload> = {};
  const missing: string[] = [];
  const add = (name: string | undefined, types: Record<string, string>) => {
    if (!name || files[name]) return;
    const p = path.join(dir, path.basename(name));
    const mimeType = types[path.extname(name).toLowerCase()];
    if (!mimeType || !fs.existsSync(p)) {
      missing.push(name);
      return;
    }
    files[name] = { name, mimeType, base64: fs.readFileSync(p).toString('base64') };
  };
  add(kit.logo?.file, IMAGE_TYPES);
  add(kit.watermark?.file, IMAGE_TYPES);
  add(kit.fonts.heading.file, FONT_TYPES);
  add(kit.fonts.body.file, FONT_TYPES);
  return { kit, files, missing };
}

/** Applies the saved kit to the open project when it is set to apply automatically. Returns a note, or undefined. */
export async function autoApplyBrand(skip = false): Promise<unknown> {
  if (skip) return undefined;
  const kit = readBrandKit();
  if (!kit || !kit.autoApply) return undefined;
  const payload = brandPayload(kit);
  const res = await callBrowser<Record<string, unknown>>('apply_brand_kit', { ...payload, preview: false }, 60_000);
  return { brandApplied: res.report ?? res, missingFiles: payload.missing.length ? payload.missing : undefined };
}

const fontInput = z
  .object({
    family: z.string().optional().describe('Font name: a bundled font (e.g. "Baloo 2", "Mukta", "Teko", "Martel" - see list_title_styles) or the name to give an uploaded font file.'),
    weight: z.number().int().min(100).max(900).optional(),
    filePath: z.string().optional().describe('Path to the brand\'s own .ttf/.otf/.woff/.woff2 file on this computer (copied into the brand folder).'),
  })
  .optional();

export function registerBrandTools(server: McpServer): void {
  server.registerTool(
    'set_brand_kit',
    {
      title: 'Set brand kit',
      description:
        'Saves the person\'s brand once: logo, watermark (text like "@channel" or an image), colours and fonts. Files are copied into the brand folder, so the originals can move. ' +
        'Only the fields you pass change; pass logo: null or watermark: null to remove one. With autoApply on (default), export_video puts the brand on every video first, and make_thumbnail uses the brand font, colours and logo. ' +
        'Use apply_brand_kit to see it on the open video now.',
      inputSchema: {
        name: z.string().max(60).optional().describe('Brand or channel name.'),
        logo: z
          .object({
            filePath: z.string().optional().describe('Path to the logo image (PNG with a transparent background looks best; also JPG, WebP, SVG).'),
            position: z.enum(BRAND_POSITIONS).optional().describe('Corner, default top-right.'),
            size: z.number().min(3).max(40).optional().describe('Longest side of the logo in % of the frame\'s shorter side (default 14).'),
            opacity: z.number().min(0.05).max(1).optional().describe('0.05-1 (default 0.9).'),
            margin: z.number().min(0).max(20).optional().describe('Gap to the edge, % of the shorter side (default 4).'),
          })
          .nullable()
          .optional(),
        watermark: z
          .object({
            text: z.string().max(60).optional().describe('Text watermark, e.g. "@mychannel".'),
            filePath: z.string().optional().describe('Or an image watermark file.'),
            position: z.enum(WATERMARK_POSITIONS).optional().describe('Default bottom-right.'),
            opacity: z.number().min(0.05).max(1).optional().describe('Default 0.45: visible but quiet.'),
            size: z.number().min(3).max(60).optional().describe('Text: font size (22 default, 36 = caption size). Image: % of the shorter side.'),
          })
          .nullable()
          .optional(),
        colors: z
          .object({
            primary: z.string().optional().describe('Titles, e.g. "#FFD400".'),
            secondary: z.string().optional().describe('Outlines, e.g. "#111111".'),
            accent: z.string().optional().describe('Highlighted words on thumbnails.'),
            text: z.string().optional().describe('Caption text colour.'),
            captionBackground: z.string().optional().describe('Box behind captions, e.g. "rgba(0,0,0,0.6)" or "transparent".'),
          })
          .optional(),
        headingFont: fontInput.describe('Font for titles and thumbnails.'),
        bodyFont: fontInput.describe('Font for captions and the text watermark.'),
        apply: z
          .object({
            logo: z.boolean().optional(),
            watermark: z.boolean().optional(),
            captions: z.boolean().optional(),
            titles: z.boolean().optional(),
            thumbnails: z.boolean().optional(),
          })
          .optional()
          .describe('Which parts are used (all on by default).'),
        autoApply: z.boolean().optional().describe('Put the brand on every video before export_video (default true).'),
      },
    },
    async (args) => {
      try {
        const dir = brandDir();
        const current = readBrandKit(dir) ?? DEFAULT_BRAND_KIT;
        const updates: BrandKitUpdate = {
          name: args.name,
          colors: args.colors,
          apply: args.apply,
          autoApply: args.autoApply,
        };
        if (args.logo === null) updates.logo = null;
        else if (args.logo) {
          const { filePath, ...rest } = args.logo;
          const file = filePath ? copyIntoBrand(filePath, 'logo', IMAGE_TYPES, dir) : current.logo?.file;
          if (!file) throw new Error('Give logo.filePath: the path to the logo image on this computer.');
          updates.logo = { ...rest, file };
        }
        if (args.watermark === null) updates.watermark = null;
        else if (args.watermark) {
          const { filePath, ...rest } = args.watermark;
          updates.watermark = filePath ? { ...rest, file: copyIntoBrand(filePath, 'watermark', IMAGE_TYPES, dir) } : rest;
        }
        const font = (role: 'heading' | 'body', f: z.infer<NonNullable<typeof fontInput>> | undefined) => {
          if (!f) return undefined;
          const file = f.filePath ? copyIntoBrand(f.filePath, `${role}-font`, FONT_TYPES, dir) : undefined;
          const family = f.family?.trim() || (file ? `Brand ${role === 'heading' ? 'Heading' : 'Body'}` : undefined);
          return { family, weight: f.weight, file };
        };
        const heading = font('heading', args.headingFont);
        const body = font('body', args.bodyFont);
        if (heading || body) updates.fonts = { heading, body };
        const kit = mergeBrandKit(current, updates);
        writeBrandKit(kit, dir);
        return text({
          saved: kitPath(dir),
          kit,
          next: 'Run apply_brand_kit to see it on the open video (it returns a frame), or just export: autoApply puts it on every export.',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'get_brand_kit',
    {
      title: 'Get brand kit',
      description: 'Shows the saved brand kit (logo, watermark, colours, fonts, what is applied) and the logo image, or says none is set.',
      inputSchema: {},
    },
    async () => {
      const kit = readBrandKit();
      if (!kit) return text({ brandKit: null, message: 'No brand kit yet. Ask for the logo, colours, fonts and @handle, then call set_brand_kit.', folder: brandDir() });
      const { files, missing } = brandPayload(kit);
      const logo = kit.logo ? files[kit.logo.file] : undefined;
      const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [
        { type: 'text', text: JSON.stringify({ brandKit: kit, folder: brandDir(), missingFiles: missing.length ? missing : undefined }, null, 2) },
      ];
      if (logo && logo.mimeType !== 'image/svg+xml') content.push({ type: 'image', data: logo.base64, mimeType: logo.mimeType });
      return { content };
    }
  );

  server.registerTool(
    'apply_brand_kit',
    {
      title: 'Apply brand kit',
      description:
        'Puts the saved brand on the open video now, as one undo step: logo in its corner for the whole video, the watermark, captions in the brand body font and colours, titles in the heading font and primary colour. ' +
        'Running it again replaces the earlier logo/watermark (never doubles them), so run it after changing the length, aspect ratio or auto_reframe. remove=true takes the logo and watermark off. Returns a frame to check.',
      inputSchema: {
        parts: z
          .object({
            logo: z.boolean().optional(),
            watermark: z.boolean().optional(),
            captions: z.boolean().optional(),
            titles: z.boolean().optional(),
          })
          .optional()
          .describe('Override which parts are applied this time.'),
        remove: z.boolean().default(false).describe('Take the brand logo and watermark off the video.'),
      },
    },
    async ({ parts, remove }) => {
      try {
        if (remove) return text(await callBrowser('remove_brand'));
        const kit = readBrandKit();
        if (!kit) throw new Error('No brand kit saved yet. Call set_brand_kit first.');
        const payload = brandPayload(kit);
        const res = await callBrowser<Record<string, unknown> & { image?: { base64: string; mimeType: string } }>(
          'apply_brand_kit',
          { ...payload, parts, preview: true },
          60_000
        );
        const { image, ...report } = res;
        const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [
          { type: 'text', text: JSON.stringify({ ...report, missingFiles: payload.missing.length ? payload.missing : undefined }, null, 2) },
        ];
        if (image) content.push({ type: 'image', data: image.base64, mimeType: image.mimeType });
        return { content };
      } catch (err) {
        return fail(err);
      }
    }
  );
}

/** Brand look for make_thumbnail, when the kit says to use it. */
export function thumbnailBrandArgs(): Record<string, unknown> | undefined {
  const kit = readBrandKit();
  if (!kit || !kit.apply.thumbnails) return undefined;
  return brandPayload(kit) as unknown as Record<string, unknown>;
}
