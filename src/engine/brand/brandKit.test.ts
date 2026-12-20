import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import { applyAutoCaptions } from '../review/captionCues';
import { getCanvasDimensions } from '../exportEstimator';
import type { StudioProject, TimelineClip } from '../../types/studio';
import {
  applyBrandToProject,
  brandThumbnailLook,
  DEFAULT_BRAND_KIT,
  mergeBrandKit,
  normalizeColor,
  placeImage,
  removeBrandFromProject,
  textWatermarkSpot,
  type BrandKit,
} from './brandKit';

const clips = (p: StudioProject): TimelineClip[] => p.tracks.flatMap((t) => t.clips);

const kit: BrandKit = mergeBrandKit(
  DEFAULT_BRAND_KIT,
  {
    name: 'Cook Club',
    colors: { primary: '#f50', text: '#ffffff' },
    fonts: { heading: { family: 'Teko', weight: 700 }, body: { family: 'Hind', weight: 600 } },
    logo: { file: 'logo.png', position: 'top-left' },
    watermark: { text: '@cookclub' },
  },
  42
);

test('normalizeColor accepts hex, rgba and transparent only', () => {
  assert.equal(normalizeColor('#f50'), '#FF5500');
  assert.equal(normalizeColor('#ff5500cc'), '#FF5500CC');
  assert.equal(normalizeColor('rgba(0, 0, 0, 0.6)'), 'rgba(0, 0, 0, 0.6)');
  assert.equal(normalizeColor('Transparent'), 'transparent');
  assert.equal(normalizeColor('red; background:url(x)'), null);
  assert.equal(normalizeColor('#12'), null);
});

test('mergeBrandKit merges, keeps ranges, removes with null and rejects bad colours', () => {
  assert.equal(kit.name, 'Cook Club');
  assert.equal(kit.colors.primary, '#FF5500');
  assert.equal(kit.colors.secondary, DEFAULT_BRAND_KIT.colors.secondary);
  assert.deepEqual(kit.logo, { file: 'logo.png', position: 'top-left', size: 14, opacity: 0.9, margin: 4 });
  assert.deepEqual(kit.watermark, { text: '@cookclub', file: undefined, position: 'bottom-right', opacity: 0.45, size: 22 });
  assert.equal(kit.updatedAt, 42);
  const big = mergeBrandKit(kit, { logo: { size: 500, opacity: 7 } });
  assert.equal(big.logo!.size, 40);
  assert.equal(big.logo!.opacity, 1);
  assert.equal(big.logo!.file, 'logo.png');
  assert.equal(mergeBrandKit(kit, { logo: null }).logo, undefined);
  // An image watermark replaces the text one.
  const img = mergeBrandKit(kit, { watermark: { file: 'watermark.png' } });
  assert.equal(img.watermark!.text, undefined);
  assert.equal(img.watermark!.file, 'watermark.png');
  // Changing only the opacity keeps the text.
  assert.equal(mergeBrandKit(kit, { watermark: { opacity: 0.2 } }).watermark!.text, '@cookclub');
  assert.throws(() => mergeBrandKit(kit, { colors: { primary: 'banana' } }), /not a colour/);
  // A logo update without a file and no earlier logo does nothing.
  assert.equal(mergeBrandKit(DEFAULT_BRAND_KIT, { logo: { size: 10 } }).logo, undefined);
  // Switching to a bundled font drops an old uploaded file.
  const custom = mergeBrandKit(kit, { fonts: { heading: { family: 'My Font', file: 'heading-font.ttf' } } });
  assert.equal(custom.fonts.heading.file, 'heading-font.ttf');
  assert.equal(mergeBrandKit(custom, { fonts: { heading: { family: 'Teko' } } }).fonts.heading.file, undefined);
  assert.equal(mergeBrandKit(custom, { fonts: { heading: { weight: 400 } } }).fonts.heading.file, 'heading-font.ttf');
});

test('placeImage puts a logo in the corner at the asked size (cover-fit maths)', () => {
  // Square logo on a 1920x1080 frame: drawn 1920x1920 before scaling.
  const p = placeImage(1920, 1080, 500, 500, 'top-left', 14, 4);
  const side = 0.14 * 1080;
  assert.ok(Math.abs(p.pipScale * 1920 - side) < 0.1);
  const cx = (p.pipX / 100) * 1920;
  const cy = (p.pipY / 100) * 1080;
  assert.ok(Math.abs(cx - (0.04 * 1080 + side / 2)) < 0.1);
  assert.ok(Math.abs(cy - (0.04 * 1080 + side / 2)) < 0.1);
  // Wide logo, bottom-right of a vertical frame: longest side = size.
  const w = placeImage(1080, 1920, 800, 200, 'bottom-right', 20, 4);
  assert.equal(w.width, 216);
  assert.equal(w.height, 54);
  assert.ok((w.pipX / 100) * 1080 + w.width / 2 <= 1080 - 0.04 * 1080 + 0.5);
  assert.ok((w.pipY / 100) * 1920 + w.height / 2 <= 1920 - 0.04 * 1080 + 0.5);
});

test('textWatermarkSpot keeps vertical video watermarks above the phone buttons', () => {
  assert.deepEqual(textWatermarkSpot('bottom-right', '16:9'), { x: 96, y: 93, align: 'right' });
  assert.equal(textWatermarkSpot('bottom-right', '9:16').y, 86);
  assert.equal(textWatermarkSpot('center', '1:1').x, 50);
});

test('applyBrandToProject adds logo and watermark once, styles captions and titles, and can be removed', () => {
  const base = applyAutoCaptions(createInitialProject(), [{ start: 0.5, end: 2, text: 'Hello there' }]);
  const media = { logo: { assetId: 'asset_brand_logo', width: 400, height: 400 } };
  const { project, report } = applyBrandToProject(base, kit, media);
  const logo = clips(project).find((c) => c.id === 'clip_brand_logo')!;
  assert.ok(logo);
  assert.equal(logo.kind, 'overlay');
  assert.equal(logo.assetId, 'asset_brand_logo');
  assert.equal(logo.startTime, 0);
  assert.equal(logo.duration, project.duration);
  assert.equal(logo.opacity, 0.9);
  assert.ok(logo.pipX! < 50 && logo.pipY! < 50, 'top-left');
  // Brand overlay track is last, so it draws on top of other overlays.
  const overlays = project.tracks.filter((t) => t.type === 'overlay');
  assert.equal(overlays[overlays.length - 1].label, 'Brand');
  const wm = clips(project).find((c) => c.id === 'clip_brand_watermark_text')!;
  assert.equal(wm.textStyle!.content, '@cookclub');
  assert.equal(wm.opacity, 0.45);
  assert.ok(wm.textStyle!.x < 96, 'moved in from the edge by half its width');
  const cap = clips(project).find((c) => c.id.startsWith('clip_autocap_'))!;
  assert.equal(cap.textStyle!.fontFamily, 'Hind');
  assert.equal(cap.textStyle!.color, '#FFFFFF');
  const title = clips(project).find((c) => c.kind === 'text' && !c.id.startsWith('clip_autocap_') && !c.id.startsWith('clip_brand_'));
  if (title) {
    assert.equal(title.textStyle!.fontFamily, 'Teko');
    assert.equal(title.textStyle!.color, '#FF5500');
  }
  assert.equal(report.captionsStyled, 1);
  assert.match(report.logo, /top-left/);

  // Again: still one logo and one watermark.
  const again = applyBrandToProject(project, kit, media).project;
  assert.equal(clips(again).filter((c) => c.id.startsWith('clip_brand_')).length, 2);
  assert.equal(again.tracks.filter((t) => t.label === 'Brand').length, 2);

  // Parts can be switched off; a missing logo image is reported.
  const noLogo = applyBrandToProject(base, kit, {}, { watermark: false, captions: false });
  assert.equal(clips(noLogo.project).some((c) => c.id.startsWith('clip_brand_')), false);
  assert.equal(noLogo.report.logo, 'logo image not loaded');
  assert.equal(clips(noLogo.project).find((c) => c.id.startsWith('clip_autocap_'))!.textStyle!.fontFamily, 'Plus Jakarta Sans');

  const removed = removeBrandFromProject(again);
  assert.equal(clips(removed).some((c) => c.id.startsWith('clip_brand_')), false);
  assert.equal(removed.tracks.some((t) => t.label === 'Brand'), false);
});

test('logo placement follows the aspect ratio', () => {
  const base = createInitialProject();
  const vertical = { ...base, exportSettings: { ...base.exportSettings, aspectRatio: '9:16' as const } };
  const { project } = applyBrandToProject(vertical, kit, { logo: { assetId: 'a', width: 100, height: 100 } });
  const logo = clips(project).find((c) => c.id === 'clip_brand_logo')!;
  const { width, height } = getCanvasDimensions(project.exportSettings.resolution, '9:16');
  // Square logo on a vertical frame is drawn height x height before scaling.
  assert.ok(Math.abs(logo.pipScale! * height - 0.14 * Math.min(width, height)) < 0.5);
});

test('brandThumbnailLook uses heading font and brand colours', () => {
  assert.deepEqual(brandThumbnailLook(kit), {
    fontFamily: 'Teko',
    fontWeight: 700,
    color: '#FF5500',
    stroke: DEFAULT_BRAND_KIT.colors.secondary,
    accent: DEFAULT_BRAND_KIT.colors.accent,
    logoPosition: 'top-left',
  });
});

test('captions added with add_caption get the caption look, and bottom corners stay clear of phone buttons on 9:16', () => {
  const base = createInitialProject();
  const textTrack = base.tracks.find((t) => t.type === 'text')!;
  const src = textTrack.clips[0];
  const cap: TimelineClip = { ...src, id: 'clip_aidir_1_abcd', textStyle: { ...src.textStyle!, content: 'Hi there' } };
  const withCap = { ...base, tracks: base.tracks.map((t) => (t.id === textTrack.id ? { ...t, clips: [...t.clips, cap] } : t)) };
  const { project, report } = applyBrandToProject(withCap, kit, {});
  assert.equal(clips(project).find((c) => c.id === cap.id)!.textStyle!.fontFamily, 'Hind');
  assert.ok(report.captionsStyled >= 1);
  const free = placeImage(1080, 1920, 100, 100, 'bottom-left', 10, 4);
  const safe = placeImage(1080, 1920, 100, 100, 'bottom-left', 10, 4, 12);
  assert.ok((safe.pipY / 100) * 1920 + safe.height / 2 <= 1920 * 0.88 + 0.5);
  assert.ok(safe.pipY < free.pipY);
});
