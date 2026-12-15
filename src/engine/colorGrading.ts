import type { ChromaKeySettings, ColorAdjustments, VFXEffects } from '../types/studio';

export interface FilterPreset {
  id: string;
  name: string;
  adjustments: ColorAdjustments;
  cssPreviewFilter: string;
}

export const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  sharpen: 0,
};

export const DEFAULT_EFFECTS: VFXEffects = {
  blur: 0,
  glow: 0,
  glitch: 0,
  vignette: 0,
  grain: 0,
};

export const DEFAULT_CHROMA_KEY: ChromaKeySettings = {
  enabled: false,
  keyColor: '#00D26A',
  similarity: 35,
  smoothness: 15,
};

export const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'original',
    name: 'Original',
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    cssPreviewFilter: 'none',
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    adjustments: {
      exposure: -4,
      contrast: 18,
      saturation: -8,
      highlights: -14,
      shadows: 12,
      temperature: -6,
      sharpen: 12,
    },
    cssPreviewFilter: 'contrast(1.18) saturate(0.92) brightness(0.96) hue-rotate(-4deg)',
  },
  {
    id: 'anime-vivid',
    name: 'Anime Vivid',
    adjustments: {
      exposure: 15,
      contrast: 12,
      saturation: 24,
      highlights: -8,
      shadows: 5,
      temperature: 18,
      sharpen: 10,
    },
    cssPreviewFilter: 'brightness(1.08) contrast(1.12) saturate(1.26) sepia(0.12)',
  },
  {
    id: 'golden-dusk',
    name: 'Golden Dusk',
    adjustments: {
      exposure: 8,
      contrast: 10,
      saturation: 16,
      highlights: 12,
      shadows: -6,
      temperature: 38,
      sharpen: 6,
    },
    cssPreviewFilter: 'brightness(1.05) contrast(1.1) saturate(1.18) sepia(0.28)',
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk',
    adjustments: {
      exposure: 4,
      contrast: 28,
      saturation: 36,
      highlights: 18,
      shadows: -18,
      temperature: -34,
      sharpen: 22,
    },
    cssPreviewFilter: 'contrast(1.28) saturate(1.42) hue-rotate(-24deg)',
  },
  {
    id: 'noir',
    name: 'Noir',
    adjustments: {
      exposure: -6,
      contrast: 34,
      saturation: -100,
      highlights: 10,
      shadows: -24,
      temperature: 0,
      sharpen: 18,
    },
    cssPreviewFilter: 'grayscale(1) contrast(1.34) brightness(0.94)',
  },
  {
    id: 'vintage',
    name: 'Vintage',
    adjustments: {
      exposure: 4,
      contrast: -10,
      saturation: -22,
      highlights: -12,
      shadows: 20,
      temperature: 26,
      sharpen: 0,
    },
    cssPreviewFilter: 'sepia(0.38) contrast(0.92) saturate(0.8) brightness(1.04)',
  },
];

export function buildCanvasFilterString(
  adjustments: ColorAdjustments,
  effects: VFXEffects,
  smartHdr: boolean,
  filterIntensity: number = 100
): string {
  const s = Math.max(0, Math.min(1, filterIntensity / 100));
  const brightness = Math.max(
    0.2,
    1 +
      (adjustments.exposure * 0.006 +
        adjustments.highlights * 0.0015 +
        adjustments.shadows * 0.0015) *
        s +
      (smartHdr ? 0.05 : 0)
  );
  const contrast = Math.max(
    0.2,
    1 + (adjustments.contrast * 0.008 + adjustments.sharpen * 0.002) * s + (smartHdr ? 0.08 : 0)
  );
  const saturate = Math.max(0, 1 + adjustments.saturation * 0.01 * s + (smartHdr ? 0.08 : 0));
  const sepia = adjustments.temperature > 0 ? Math.min(0.65, adjustments.temperature * 0.006 * s) : 0;
  const hueRotate = adjustments.temperature < 0 ? adjustments.temperature * 0.45 * s : 0;
  const blurPx = effects.blur > 0 ? Number((effects.blur * 0.14).toFixed(2)) : 0;

  const parts = [
    `brightness(${brightness.toFixed(3)})`,
    `contrast(${contrast.toFixed(3)})`,
    `saturate(${saturate.toFixed(3)})`,
  ];
  if (sepia > 0.005) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (Math.abs(hueRotate) > 0.2) parts.push(`hue-rotate(${hueRotate.toFixed(1)}deg)`);
  if (blurPx > 0) parts.push(`blur(${blurPx}px)`);

  return parts.join(' ');
}

export function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length !== 6) return [0, 210, 106];
  const num = parseInt(cleaned, 16);
  if (Number.isNaN(num)) return [0, 210, 106];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function applyChromaKeyToImageData(
  imageData: ImageData,
  settings: ChromaKeySettings
): ImageData {
  if (!settings.enabled) return imageData;
  const [kr, kg, kb] = hexToRgb(settings.keyColor);
  const data = imageData.data;
  const maxDist = Math.max(12, settings.similarity * 2.55);
  const feather = Math.max(4, settings.smoothness * 1.4);

  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - kr;
    const dg = data[i + 1] - kg;
    const db = data[i + 2] - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (dist < maxDist) {
      data[i + 3] = 0;
    } else if (dist < maxDist + feather) {
      const alphaFactor = (dist - maxDist) / feather;
      data[i + 3] = Math.round(data[i + 3] * alphaFactor);
    }
  }
  return imageData;
}
