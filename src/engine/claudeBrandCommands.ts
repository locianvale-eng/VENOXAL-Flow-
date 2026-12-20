/**
 * Browser side of the brand kit and caption translation tools: loads the
 * brand's logo/watermark images and font files sent by the server, puts the
 * brand on the open project, and puts translated captions on the timeline.
 * Every change is one undo step.
 */
import type { MediaAsset, StudioProject } from '../types/studio';
import {
  applyBrandToProject,
  BRAND_LOGO_ASSET,
  BRAND_WATERMARK_ASSET,
  brandFonts,
  removeBrandFromProject,
  type BrandApplyMedia,
  type BrandKit,
} from './brand/brandKit';
import {
  applyTranslatedCaptions,
  restoreOriginalCaptions,
  type BurnInMode,
  type TranslatedCaption,
} from './translation/captionTranslation';
import { ensureFontsLoaded, ensureProjectFonts } from './fontLoader';
import { renderCompositeFrame, type MediaElementCache } from './canvasCompositor';
import { getCanvasDimensions } from './exportEstimator';

export interface BrandCommandDeps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  mediaCache: MediaElementCache;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  notify: (message: string) => void;
  addAsset?: (asset: MediaAsset) => void;
}

export interface BrandFilePayload {
  name: string;
  mimeType: string;
  base64: string;
}

export interface BrandPayload {
  kit: BrandKit;
  files: Record<string, BrandFilePayload>;
}

export const BRAND_COMMANDS = ['apply_brand_kit', 'remove_brand', 'apply_translated_captions', 'restore_captions'] as const;

export function isBrandCommand(command: string): boolean {
  return (BRAND_COMMANDS as readonly string[]).includes(command);
}

function bytesOf(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface LoadedBrandImage {
  url: string;
  width: number;
  height: number;
  image: HTMLImageElement;
}

const imageCache = new Map<string, Promise<LoadedBrandImage>>();
const fontCache = new Map<string, Promise<void>>();

/** Loads an image sent as base64 (cached by its content). */
export function loadBrandImage(file: BrandFilePayload): Promise<LoadedBrandImage> {
  const key = `${file.name}|${file.base64.length}|${file.base64.slice(0, 64)}|${file.base64.slice(-64)}`;
  let p = imageCache.get(key);
  if (!p) {
    p = new Promise<LoadedBrandImage>((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([bytesOf(file.base64) as BlobPart], { type: file.mimeType }));
      const img = new Image();
      img.onload = () => resolve({ url, width: img.naturalWidth || 512, height: img.naturalHeight || 512, image: img });
      img.onerror = () => reject(new Error(`Could not open the brand image ${file.name}.`));
      img.src = url;
    });
    imageCache.set(key, p);
    p.catch(() => imageCache.delete(key));
  }
  return p;
}

/** Registers uploaded brand fonts (FontFace) and loads bundled/system ones, so canvas text uses them. */
export async function loadBrandFonts(payload: BrandPayload): Promise<string[]> {
  const notes: string[] = [];
  for (const f of brandFonts(payload.kit)) {
    if (f.file && payload.files[f.file]) {
      const key = `${f.family}|${f.file}|${payload.files[f.file].base64.length}`;
      let p = fontCache.get(key);
      if (!p) {
        p = (async () => {
          const face = new FontFace(f.family, bytesOf(payload.files[f.file!].base64).buffer as ArrayBuffer, { weight: '100 900' });
          await face.load();
          document.fonts.add(face);
        })();
        fontCache.set(key, p);
        p.catch(() => fontCache.delete(key));
      }
      try {
        await p;
      } catch {
        notes.push(`The font file ${f.file} could not be read; text falls back to another font.`);
      }
    } else {
      await ensureFontsLoaded([{ family: f.family, weight: f.weight }]);
      if (!document.fonts.check(`${f.weight} 32px "${f.family}"`)) {
        notes.push(`"${f.family}" is not a bundled or installed font here; text falls back to another font. Use a bundled font or give the font file.`);
      }
    }
  }
  return notes;
}

async function addImageAsset(d: BrandCommandDeps, id: string, name: string, img: LoadedBrandImage) {
  const asset: MediaAsset = { id, name, kind: 'image', objectUrl: img.url, duration: 3600, width: img.width, height: img.height };
  d.addAsset?.(asset);
  // The compositor caches elements by asset id: hand it the image that is already loaded.
  d.mediaCache.images.set(id, img.image);
  return asset;
}

function measureText(text: string, px: number, family: string, weight: number): number {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [...text].length * px * 0.56;
  ctx.font = `${weight} ${px}px "${family}", "Noto Sans Devanagari", "Plus Jakarta Sans", sans-serif`;
  return ctx.measureText(text).width;
}

function nextTick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 80));
}

async function previewFrame(project: StudioProject, d: BrandCommandDeps, assets: Record<string, MediaAsset>) {
  const dims = getCanvasDimensions(project.exportSettings.resolution, project.exportSettings.aspectRatio);
  const scale = Math.min(1, 720 / dims.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(dims.width * scale);
  canvas.height = Math.round(dims.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  // A moment with a caption on screen when there is one, else 1/3 into the video.
  const caption = project.tracks
    .filter((t) => t.type === 'text' && t.visible)
    .flatMap((t) => t.clips)
    .find((c) => !c.id.startsWith('clip_brand_') && c.duration > 0.3);
  const time = caption ? caption.startTime + Math.min(0.6, caption.duration / 2) : project.duration / 3;
  await ensureProjectFonts(project);
  renderCompositeFrame(ctx, project, assets, d.mediaCache, time, false, true);
  await new Promise((r) => setTimeout(r, 250));
  renderCompositeFrame(ctx, project, assets, d.mediaCache, time, false, true);
  const url = canvas.toDataURL('image/jpeg', 0.85);
  return { base64: url.split(',')[1], mimeType: 'image/jpeg', width: canvas.width, height: canvas.height, time: Number(time.toFixed(2)) };
}

async function applyBrand(args: Record<string, unknown>, d: BrandCommandDeps) {
  const payload = args as unknown as BrandPayload & { parts?: Partial<BrandKit['apply']>; preview?: boolean };
  if (!payload.kit) throw new Error('No brand kit was sent.');
  const kit = payload.kit;
  const media: BrandApplyMedia = { measure: measureText };
  const notes: string[] = [];
  const assets = { ...d.assets };
  const load = async (file: string | undefined, id: string, name: string) => {
    if (!file) return undefined;
    const f = payload.files?.[file];
    if (!f) {
      notes.push(`The ${name.toLowerCase()} file ${file} is missing from the brand folder.`);
      return undefined;
    }
    const img = await loadBrandImage(f);
    assets[id] = await addImageAsset(d, id, name, img);
    return { assetId: id, width: img.width, height: img.height };
  };
  media.logo = await load(kit.logo?.file, BRAND_LOGO_ASSET, 'Brand logo');
  media.watermark = await load(kit.watermark?.file, BRAND_WATERMARK_ASSET, 'Brand watermark');
  notes.push(...(await loadBrandFonts(payload)));

  const { project, report } = applyBrandToProject(d.project, kit, media, payload.parts);
  d.commitProject((prev) => applyBrandToProject(prev, kit, media, payload.parts).project);
  d.notify(`Claude applied the ${kit.name} brand`);
  await nextTick();
  const image = payload.preview === false ? undefined : await previewFrame(project, d, assets);
  return { report, notes: notes.length ? notes : undefined, image, tip: image ? `Frame at ${image.time}s. Use capture_frame for other moments.` : undefined };
}

export async function runBrandCommand(command: string, args: Record<string, unknown>, d: BrandCommandDeps): Promise<unknown> {
  switch (command) {
    case 'apply_brand_kit':
      return applyBrand(args, d);

    case 'remove_brand': {
      const had = d.project.tracks.some((t) => t.clips.some((c) => c.id.startsWith('clip_brand_')));
      if (had) {
        d.commitProject((prev) => removeBrandFromProject(prev));
        d.notify('Claude removed the brand logo and watermark');
      }
      return { removed: had, note: had ? 'Captions and titles keep their brand fonts; undo to get the old look back.' : 'There was no brand logo or watermark on the video.' };
    }

    case 'apply_translated_captions': {
      const language = String(args.language ?? '');
      const mode = (['replace', 'dual', 'none'].includes(String(args.mode)) ? args.mode : 'replace') as BurnInMode;
      const captions = (Array.isArray(args.captions) ? args.captions : []) as TranslatedCaption[];
      const next = applyTranslatedCaptions(d.project, { language, captions, mode });
      d.commitProject((prev) => applyTranslatedCaptions(prev, { language, captions, mode }));
      await ensureProjectFonts(next);
      d.notify(`Claude translated the captions (${language})`);
      const shown = next.tracks.flatMap((t) => t.clips).filter((c) => c.textStyle?.language === language).length;
      return { captionsShowing: shown };
    }

    case 'restore_captions': {
      const next = restoreOriginalCaptions(d.project);
      if (next === d.project) return { restored: false, note: 'The captions already show the original text.' };
      d.commitProject((prev) => restoreOriginalCaptions(prev));
      d.notify('Claude restored the original captions');
      return { restored: true };
    }

    default:
      throw new Error(`Unknown command ${command}`);
  }
}
