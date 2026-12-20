/**
 * Brand kit, the pure part: the saved look (logo, watermark, colours, fonts)
 * and how it is put on a project: a logo in a corner for the whole video, a
 * watermark, and captions and titles in the brand's fonts and colours.
 *
 * The kit is stored by the server (server/brandKit.ts); the browser applies it
 * (claudeBrandCommands.ts). This file is browser/server safe and unit tested.
 */
import type { AspectRatioOption, StudioProject, TextStyle, TimelineClip, TimelineTrack } from '../../types/studio';
import { getCanvasDimensions } from '../exportEstimator';
import { createTrack, SPEED_CURVE_PRESETS } from '../timelineEngine';
import { AUTO_CAPTION_ID_PREFIX } from '../review/captionCues';

export const BRAND_POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type BrandPosition = (typeof BRAND_POSITIONS)[number];
export const WATERMARK_POSITIONS = [...BRAND_POSITIONS, 'center', 'bottom-center'] as const;
export type WatermarkPosition = (typeof WATERMARK_POSITIONS)[number];

export interface BrandFont {
  /** CSS family name: a bundled font, a system font, or the name given to an uploaded font file. */
  family: string;
  weight: number;
  /** File name inside the brand folder, when the font was uploaded. */
  file?: string;
}

export interface BrandKit {
  name: string;
  colors: {
    /** Titles and highlights. */
    primary: string;
    /** Outline and secondary text. */
    secondary: string;
    /** Highlighted words on thumbnails. */
    accent: string;
    /** Caption text. */
    text: string;
    /** Box behind captions (CSS colour, may have alpha; "transparent" for none). */
    captionBackground: string;
  };
  fonts: { heading: BrandFont; body: BrandFont };
  logo?: {
    /** File name inside the brand folder. */
    file: string;
    position: BrandPosition;
    /** Longest side of the logo, % of the frame's shorter side. */
    size: number;
    opacity: number;
    /** Gap to the frame edge, % of the shorter side. */
    margin: number;
  };
  watermark?: {
    /** Text watermark, e.g. "@mychannel". */
    text?: string;
    /** Or an image watermark (file in the brand folder). */
    file?: string;
    position: WatermarkPosition;
    opacity: number;
    /** Text: font size (36 = normal caption). Image: % of the shorter side. */
    size: number;
  };
  /** What apply_brand_kit (and auto apply) changes. */
  apply: { logo: boolean; watermark: boolean; captions: boolean; titles: boolean; thumbnails: boolean };
  /** Put the brand on every video right before export_video. */
  autoApply: boolean;
  updatedAt: number;
}

export const DEFAULT_BRAND_KIT: BrandKit = {
  name: 'My brand',
  colors: { primary: '#FFD400', secondary: '#111111', accent: '#FF3B30', text: '#FFFFFF', captionBackground: 'rgba(10, 11, 15, 0.72)' },
  fonts: { heading: { family: 'Baloo 2', weight: 800 }, body: { family: 'Mukta', weight: 700 } },
  apply: { logo: true, watermark: true, captions: true, titles: true, thumbnails: true },
  autoApply: true,
  updatedAt: 0,
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const CSS_FN = /^(?:rgba?|hsla?)\(\s*[\d.\s,%/]+\)$/i;

/** Accepts #RGB/#RRGGBB/#RRGGBBAA, rgb()/rgba()/hsl() and "transparent"; returns a normalised value or null. */
export function normalizeColor(input: string): string | null {
  const v = input.trim();
  if (v.toLowerCase() === 'transparent') return 'transparent';
  if (HEX.test(v)) {
    if (v.length === 4) return `#${[...v.slice(1)].map((c) => c + c).join('')}`.toUpperCase();
    return v.toUpperCase();
  }
  if (CSS_FN.test(v)) return v.replace(/\s+/g, ' ');
  return null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Pure merge of updates into a kit, with colours checked and numbers kept in range. Throws on bad colours. */
export function mergeBrandKit(base: BrandKit, updates: BrandKitUpdate, now = Date.now()): BrandKit {
  const colors = { ...base.colors };
  for (const [k, v] of Object.entries(updates.colors ?? {})) {
    if (v === undefined) continue;
    const c = normalizeColor(String(v));
    if (!c) throw new Error(`"${v}" is not a colour. Use #RRGGBB (e.g. #FF5500), rgba(...) or "transparent".`);
    (colors as Record<string, string>)[k] = c;
  }
  const font = (b: BrandFont, u?: Partial<BrandFont>): BrandFont => ({
    family: u?.family?.trim() || b.family,
    weight: clamp(Math.round(u?.weight ?? b.weight), 100, 900),
    file: u?.family && u.family.trim() !== b.family && u.file === undefined ? undefined : (u?.file ?? b.file),
  });
  const logo = updates.logo === null ? undefined : mergeLogo(base.logo, updates.logo);
  const watermark = updates.watermark === null ? undefined : mergeWatermark(base.watermark, updates.watermark);
  return {
    name: updates.name?.trim() || base.name,
    colors,
    fonts: { heading: font(base.fonts.heading, updates.fonts?.heading), body: font(base.fonts.body, updates.fonts?.body) },
    logo,
    watermark,
    apply: { ...base.apply, ...stripUndef(updates.apply ?? {}) },
    autoApply: updates.autoApply ?? base.autoApply,
    updatedAt: now,
  };
}

function mergeLogo(b: BrandKit['logo'], u: Partial<NonNullable<BrandKit['logo']>> | undefined): BrandKit['logo'] {
  if (!u) return b;
  const file = u.file ?? b?.file;
  if (!file) return b;
  return {
    file,
    position: (u.position as BrandPosition) ?? b?.position ?? 'top-right',
    size: clamp(u.size ?? b?.size ?? 14, 3, 40),
    opacity: clamp(u.opacity ?? b?.opacity ?? 0.9, 0.05, 1),
    margin: clamp(u.margin ?? b?.margin ?? 4, 0, 20),
  };
}

function mergeWatermark(
  b: BrandKit['watermark'],
  u: Partial<NonNullable<BrandKit['watermark']>> | undefined
): BrandKit['watermark'] {
  if (!u) return b;
  const textGiven = u.text !== undefined;
  const fileGiven = u.file !== undefined;
  const text = textGiven ? u.text?.trim() || undefined : fileGiven ? undefined : b?.text;
  const file = fileGiven ? u.file || undefined : textGiven ? undefined : b?.file;
  if (!text && !file) return undefined;
  return {
    text,
    file,
    position: (u.position as WatermarkPosition) ?? b?.position ?? 'bottom-right',
    opacity: clamp(u.opacity ?? b?.opacity ?? 0.45, 0.05, 1),
    size: clamp(u.size ?? b?.size ?? (file ? 10 : 22), 3, 60),
  };
}

/** What set_brand_kit may change; null removes the logo or watermark. */
export interface BrandKitUpdate {
  name?: string;
  colors?: Partial<BrandKit['colors']>;
  fonts?: { heading?: Partial<BrandFont>; body?: Partial<BrandFont> };
  logo?: Partial<NonNullable<BrandKit['logo']>> | null;
  watermark?: Partial<NonNullable<BrandKit['watermark']>> | null;
  apply?: Partial<BrandKit['apply']>;
  autoApply?: boolean;
  updatedAt?: number;
}

function stripUndef<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---------------------------------------------------------------------------
// Placing images

/** Size of an image as the compositor draws it before pipScale: covering the whole canvas. */
function coverSize(imgW: number, imgH: number, W: number, H: number) {
  const r = imgW / Math.max(1, imgH);
  return r > W / H ? { w: H * r, h: H } : { w: W, h: W / r };
}

/**
 * pipX/pipY/pipScale that put an image in a corner (or centre) with its longest
 * side at `sizePct` % of the frame's shorter side.
 */
export function placeImage(
  W: number,
  H: number,
  imgW: number,
  imgH: number,
  position: WatermarkPosition,
  sizePct: number,
  marginPct: number,
  /** Extra room kept free at the bottom, % of the height (vertical video: phone app buttons). */
  bottomSafePct = 0
): { pipX: number; pipY: number; pipScale: number; width: number; height: number } {
  const short = Math.min(W, H);
  const target = (sizePct / 100) * short;
  const r = imgW / Math.max(1, imgH);
  const w = r >= 1 ? target : target * r;
  const h = r >= 1 ? target / r : target;
  const drawn = coverSize(imgW, imgH, W, H);
  const pipScale = w / drawn.w;
  const m = (marginPct / 100) * short;
  const left = position.endsWith('left');
  const right = position.endsWith('right');
  const top = position.startsWith('top');
  const bottom = position.startsWith('bottom');
  const cx = left ? m + w / 2 : right ? W - m - w / 2 : W / 2;
  const cy = top ? m + h / 2 : bottom ? H - Math.max(m, (bottomSafePct / 100) * H) - h / 2 : H / 2;
  const round = (n: number, d = 4) => Number(n.toFixed(d));
  return { pipX: round((cx / W) * 100, 3), pipY: round((cy / H) * 100, 3), pipScale: round(pipScale, 5), width: Math.round(w), height: Math.round(h) };
}

/** Where a text watermark goes (x, y in % and alignment). */
export function textWatermarkSpot(position: WatermarkPosition, aspect: AspectRatioOption): { x: number; y: number; align: 'left' | 'right' | 'center' } {
  const mx = aspect === '9:16' ? 6 : 4;
  // Vertical video: keep clear of the phone app's buttons at the bottom.
  const bottomY = aspect === '9:16' ? 86 : 93;
  const topY = aspect === '9:16' ? 8 : 6;
  switch (position) {
    case 'top-left':
      return { x: mx, y: topY, align: 'left' };
    case 'top-right':
      return { x: 100 - mx, y: topY, align: 'right' };
    case 'bottom-left':
      return { x: mx, y: bottomY, align: 'left' };
    case 'center':
      return { x: 50, y: 50, align: 'center' };
    case 'bottom-center':
      return { x: 50, y: bottomY, align: 'center' };
    default:
      return { x: 100 - mx, y: bottomY, align: 'right' };
  }
}

// ---------------------------------------------------------------------------
// Applying to a project

export const BRAND_ID_PREFIX = 'clip_brand_';
export const BRAND_TRACK_LABEL = 'Brand';
export const BRAND_LOGO_ASSET = 'asset_brand_logo';
export const BRAND_WATERMARK_ASSET = 'asset_brand_watermark';
export const isBrandClip = (c: TimelineClip) => c.id.startsWith(BRAND_ID_PREFIX);

export interface BrandImageInfo {
  assetId: string;
  width: number;
  height: number;
}

export interface BrandApplyMedia {
  logo?: BrandImageInfo;
  watermark?: BrandImageInfo;
  /** Width in px of a line of text (the browser passes a canvas measure; without it the width is estimated). */
  measure?: (text: string, fontPx: number, family: string, weight: number) => number;
}

function baseClip(id: string, trackId: string, name: string, kind: TimelineClip['kind'], duration: number): TimelineClip {
  return {
    id,
    trackId,
    name,
    kind,
    startTime: 0,
    duration,
    mediaOffset: 0,
    sourceDuration: Math.max(duration, 3600),
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume: 0,
    muted: true,
    fadeIn: 0,
    fadeOut: 0,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
  };
}

/** Takes the brand's logo and watermark off (titles and captions keep their look). Pure. */
export function removeBrandFromProject(project: StudioProject): StudioProject {
  const tracks = project.tracks
    .map((t) => ({ ...t, clips: t.clips.filter((c) => !isBrandClip(c)) }))
    .filter((t) => !(t.label === BRAND_TRACK_LABEL && t.clips.length === 0));
  return { ...project, tracks };
}

/** Captions: auto captions, translated lines and captions added with apply_edits add_caption. Other text clips are titles. */
const isCaption = (c: TimelineClip) =>
  c.id.startsWith(AUTO_CAPTION_ID_PREFIX) || c.id.startsWith('clip_tr_') || c.id.startsWith('clip_aidir_');

export interface BrandApplyReport {
  logo: string;
  watermark: string;
  captionsStyled: number;
  titlesStyled: number;
}

/**
 * Puts the brand on a project, replacing any earlier brand logo/watermark:
 * logo and image watermark on a "Brand" overlay track on top of everything,
 * a text watermark on a "Brand" text track, captions in the body font and
 * caption colours, other text clips (titles) in the heading font and primary
 * colour. Locked tracks are left alone. Pure.
 */
export function applyBrandToProject(
  project: StudioProject,
  kit: BrandKit,
  media: BrandApplyMedia,
  parts: Partial<BrandKit['apply']> = {}
): { project: StudioProject; report: BrandApplyReport } {
  const want = { ...kit.apply, ...stripUndef(parts) };
  let p = removeBrandFromProject(project);
  const { width: W, height: H } = getCanvasDimensions(p.exportSettings.resolution, p.exportSettings.aspectRatio);
  const duration = Math.max(0.5, p.duration);
  const bottomSafe = p.exportSettings.aspectRatio === '9:16' ? 12 : 0;
  const report: BrandApplyReport = { logo: 'off', watermark: 'off', captionsStyled: 0, titlesStyled: 0 };

  // Text restyling first (only clips that exist before the watermark is added).
  if (want.captions || want.titles) {
    const tracks = p.tracks.map((t) => {
      if (t.type !== 'text' || t.locked) return t;
      return {
        ...t,
        clips: t.clips.map((c) => {
          if (!c.textStyle || isBrandClip(c)) return c;
          if (isCaption(c)) {
            if (!want.captions) return c;
            report.captionsStyled++;
            const s: TextStyle = {
              ...c.textStyle,
              fontFamily: kit.fonts.body.family,
              fontWeight: kit.fonts.body.weight,
              color: kit.colors.text,
              backgroundColor: kit.colors.captionBackground,
              strokeColor: kit.colors.secondary,
            };
            return { ...c, textStyle: s };
          }
          if (!want.titles) return c;
          report.titlesStyled++;
          const s: TextStyle = {
            ...c.textStyle,
            fontFamily: kit.fonts.heading.family,
            fontWeight: kit.fonts.heading.weight,
            color: kit.colors.primary,
            strokeColor: kit.colors.secondary,
            strokeWidth: Math.max(c.textStyle.strokeWidth ?? 0, 3),
          };
          return { ...c, textStyle: s };
        }),
      };
    });
    p = { ...p, tracks };
  }

  const overlayClips: TimelineClip[] = [];
  const textClips: TimelineClip[] = [];
  const overlayTrack: TimelineTrack = { ...createTrack('overlay', p.tracks.length + 1), id: 'track_brand_overlay', label: BRAND_TRACK_LABEL, subtitle: 'Logo & watermark' };
  const textTrack: TimelineTrack = { ...createTrack('text', p.tracks.length + 2), id: 'track_brand_text', label: BRAND_TRACK_LABEL, subtitle: 'Watermark' };

  if (want.logo && kit.logo) {
    if (!media.logo) report.logo = 'logo image not loaded';
    else {
      const pos = placeImage(W, H, media.logo.width, media.logo.height, kit.logo.position, kit.logo.size, kit.logo.margin, bottomSafe);
      overlayClips.push({
        ...baseClip(`${BRAND_ID_PREFIX}logo`, overlayTrack.id, 'Brand logo', 'overlay', duration),
        assetId: media.logo.assetId,
        opacity: kit.logo.opacity,
        pipX: pos.pipX,
        pipY: pos.pipY,
        pipScale: pos.pipScale,
      });
      report.logo = `${kit.logo.position}, ${pos.width}x${pos.height}px on a ${W}x${H} frame`;
    }
  }

  if (want.watermark && kit.watermark) {
    const wm = kit.watermark;
    if (wm.file) {
      if (!media.watermark) report.watermark = 'watermark image not loaded';
      else {
        const pos = placeImage(W, H, media.watermark.width, media.watermark.height, wm.position, wm.size, kit.logo?.margin ?? 4, bottomSafe);
        overlayClips.push({
          ...baseClip(`${BRAND_ID_PREFIX}watermark`, overlayTrack.id, 'Brand watermark', 'overlay', duration),
          assetId: media.watermark.assetId,
          opacity: wm.opacity,
          pipX: pos.pipX,
          pipY: pos.pipY,
          pipScale: pos.pipScale,
        });
        report.watermark = `image, ${wm.position}`;
      }
    } else if (wm.text) {
      const spot = textWatermarkSpot(wm.position, p.exportSettings.aspectRatio);
      // A text clip is placed by the centre of its box, so move it in from the edge by half its width.
      const px = Math.max(12, Math.round((wm.size / 1080) * Math.max(W, H)));
      const textW = media.measure
        ? media.measure(wm.text, px, kit.fonts.body.family, kit.fonts.body.weight)
        : [...wm.text].length * px * 0.56;
      const half = ((textW / 2) / W) * 100;
      const x = spot.align === 'left' ? spot.x + half : spot.align === 'right' ? spot.x - half : spot.x;
      textClips.push({
        ...baseClip(`${BRAND_ID_PREFIX}watermark_text`, textTrack.id, 'Brand watermark', 'text', duration),
        opacity: wm.opacity,
        textStyle: {
          content: wm.text,
          fontFamily: kit.fonts.body.family,
          fontWeight: kit.fonts.body.weight,
          fontSize: wm.size,
          color: kit.colors.text,
          backgroundColor: 'transparent',
          x: Number(clamp(x, 1, 99).toFixed(2)),
          y: spot.y,
          strokeColor: kit.colors.secondary,
          strokeWidth: 1,
          textAlign: spot.align,
          animation: 'none',
        },
      });
      report.watermark = `text "${wm.text}", ${wm.position}`;
    }
  }

  const tracks = [...p.tracks];
  if (overlayClips.length) tracks.push({ ...overlayTrack, clips: overlayClips });
  if (textClips.length) tracks.push({ ...textTrack, clips: textClips });
  return { project: { ...p, tracks }, report };
}

/** Fonts the kit needs loaded in the browser. */
export function brandFonts(kit: BrandKit): BrandFont[] {
  const a = kit.fonts.heading;
  const b = kit.fonts.body;
  return a.family === b.family && a.weight === b.weight ? [a] : [a, b];
}

/** The look a thumbnail takes from the kit. */
export function brandThumbnailLook(kit: BrandKit) {
  return {
    fontFamily: kit.fonts.heading.family,
    fontWeight: kit.fonts.heading.weight,
    color: kit.colors.primary,
    stroke: kit.colors.secondary,
    accent: kit.colors.accent,
    logoPosition: kit.logo?.position ?? 'top-right',
  };
}
