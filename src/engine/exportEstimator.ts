import type {
  AspectRatioOption,
  ExportSettings,
  ProjectPreferences,
  ResolutionOption,
} from '../types/studio';

export interface CanvasDimensions {
  width: number;
  height: number;
  aspectNumber: number;
}

export interface ExportEstimate {
  fileSizeMb: number;
  formattedSize: string;
  exportSeconds: number;
  formattedTime: string;
}

export function getAspectRatioNumber(aspect: AspectRatioOption): number {
  switch (aspect) {
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case '2.39:1':
      return 2.39;
  }
}

export function getCanvasDimensions(
  resolution: ResolutionOption,
  aspectRatio: AspectRatioOption,
  previewScale = 1
): CanvasDimensions {
  const shortSideMap: Record<ResolutionOption, number> = {
    '720p': 720,
    '1080p': 1080,
    '2K': 1440,
    '4K': 2160,
  };
  const base = shortSideMap[resolution];
  const ratio = getAspectRatioNumber(aspectRatio);

  let width: number;
  let height: number;
  if (ratio >= 1) {
    height = base;
    width = Math.round(base * ratio);
  } else {
    width = base;
    height = Math.round(base / ratio);
  }

  // Ensure even dimensions for video encoders
  const scaledW = Math.max(240, Math.round((width * previewScale) / 2) * 2);
  const scaledH = Math.max(240, Math.round((height * previewScale) / 2) * 2);

  return {
    width: scaledW,
    height: scaledH,
    aspectNumber: ratio,
  };
}

export function estimateExportMetrics(
  settings: ExportSettings,
  durationSeconds: number,
  preferences: ProjectPreferences
): ExportEstimate {
  const safeDuration = Math.max(1, durationSeconds);

  const codecFactor = settings.codec === 'H.265' ? 0.72 : 1.0;
  const formatFactor =
    settings.format === 'GIF' ? 0.58 : settings.format === 'MOV' ? 1.12 : 1.0;

  // Video bytes = (bitrateMbps * 1_000_000 / 8) * duration * factors + audio (192kbps)
  const audioMbps = settings.format === 'GIF' ? 0 : 0.192;
  const effectiveMbps = settings.bitrateMbps * codecFactor * formatFactor + audioMbps;
  const rawMb = (effectiveMbps * safeDuration) / 8;
  const fileSizeMb = Math.max(0.5, Number(rawMb.toFixed(1)));

  const resComplexity: Record<ResolutionOption, number> = {
    '720p': 0.65,
    '1080p': 1.0,
    '2K': 1.65,
    '4K': 2.8,
  };
  const fpsComplexity = settings.frameRate / 30;
  const hwFactor = preferences.hardwareAcceleration ? 0.62 : 1.35;
  const hdrFactor = preferences.smartHdr ? 1.18 : 1.0;
  const codecSpeedFactor = settings.codec === 'H.265' ? 1.35 : 1.0;

  const estSeconds = Math.max(
    3,
    Math.round(
      safeDuration *
        0.55 *
        resComplexity[settings.resolution] *
        fpsComplexity *
        hwFactor *
        hdrFactor *
        codecSpeedFactor
    )
  );

  const formattedSize =
    fileSizeMb >= 1024
      ? `~${(fileSizeMb / 1024).toFixed(2)} GB`
      : fileSizeMb >= 10
        ? `~${Math.round(fileSizeMb)} MB`
        : `~${fileSizeMb.toFixed(1)} MB`;

  const formattedTime =
    estSeconds >= 60
      ? `~${Math.floor(estSeconds / 60)}m ${estSeconds % 60}s`
      : `~${estSeconds}s`;

  return {
    fileSizeMb,
    formattedSize,
    exportSeconds: estSeconds,
    formattedTime,
  };
}
