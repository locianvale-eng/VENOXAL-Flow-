import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crop,
  Sliders,
  Sparkles,
  Brush,
  Type,
  Upload,
  Download,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  HardDrive,
  Film,
  Undo2,
  Trash2,
  Wand2,
  Eraser,
  LayoutTemplate,
  ArrowUp,
  ArrowDown,
  ArrowLeft as ArrowLeftIcon,
  ArrowRight,
  Crosshair,
} from 'lucide-react';
import { FILTER_PRESETS } from '../engine/colorGrading';
import { renderShrineScene } from '../engine/shrineRenderer';
import { clampAndSnapTextPosition } from '../engine/timelineEngine';

export type PhotoEditorTab =
  | 'filters'
  | 'adjust'
  | 'crop'
  | 'retouch'
  | 'bg-remove'
  | 'cover'
  | 'draw'
  | 'text';
type CropAspect = 'free' | '1:1' | '4:5' | '16:9' | '9:16';
type BgBackdrop = 'transparent' | 'white' | 'studio-dark' | 'sky-aqua' | 'sunset';

interface BrushStroke {
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>; // normalized 0..1
}

interface PhotoAdjust {
  exposure: number;
  contrast: number;
  saturation: number;
  warmth: number;
  vignette: number;
  blur: number;
}

const DEFAULT_PHOTO_ADJUST: PhotoAdjust = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  vignette: 0,
  blur: 0,
};

const BRUSH_COLORS = ['#FF4D33', '#FFFFFF', '#FACC15', '#38BDF8', '#A855F7', '#10B981', '#090A0E'];

interface PhotoEditorViewProps {
  initialImageUrl?: string | null;
  initialTab?: PhotoEditorTab;
  onBack: () => void;
  onSaveToDrive: (dataUrl: string, filename: string) => void;
  onSendToVideo: (dataUrl: string, name: string) => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export const PhotoEditorView: React.FC<PhotoEditorViewProps> = ({
  initialImageUrl,
  initialTab = 'filters',
  onBack,
  onSaveToDrive,
  onSendToVideo,
}) => {
  const [activeTab, setActiveTab] = useState<PhotoEditorTab>(initialTab);
  const [sourceUrl, setSourceUrl] = useState<string | null>(initialImageUrl || null);
  const [sourceName, setSourceName] = useState<string>('Shrine_Studio_Photo.png');
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);

  const [filterId, setFilterId] = useState<string>('original');
  const [filterIntensity, setFilterIntensity] = useState<number>(85);
  const [adjust, setAdjust] = useState<PhotoAdjust>(DEFAULT_PHOTO_ADJUST);

  // Retouch state
  const [retouchSmooth, setRetouchSmooth] = useState<number>(0);
  const [retouchBrighten, setRetouchBrighten] = useState<number>(0);
  const [retouchWarmGlow, setRetouchWarmGlow] = useState<number>(0);
  const [retouchClarity, setRetouchClarity] = useState<number>(0);

  // Background Remover state
  const [bgRemoveEnabled, setBgRemoveEnabled] = useState<boolean>(initialTab === 'bg-remove');
  const [bgTolerance, setBgTolerance] = useState<number>(48);
  const [bgFeather, setBgFeather] = useState<number>(16);
  const [bgKeyMode, setBgKeyMode] = useState<'auto-border' | 'custom-color'>('auto-border');
  const [bgKeyColor, setBgKeyColor] = useState<string>('#2B1D2D');
  const [bgBackdrop, setBgBackdrop] = useState<BgBackdrop>('transparent');

  // Cover Maker state
  const [coverEnabled, setCoverEnabled] = useState<boolean>(initialTab === 'cover');
  const [coverBadge, setCoverBadge] = useState<string>('NEW VIDEO');
  const [coverHeadline, setCoverHeadline] = useState<string>('EPIC STUDIO EDIT');
  const [coverSubtitle, setCoverSubtitle] = useState<string>('Made with Venoxal Flow');
  const [coverAccent, setCoverAccent] = useState<string>('#FF4D33');
  const [coverScrim, setCoverScrim] = useState<boolean>(true);

  const [cropAspect, setCropAspect] = useState<CropAspect>('free');
  const [rotation, setRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);

  const [strokes, setStrokes] = useState<BrushStroke[]>([]);
  const [brushColor, setBrushColor] = useState<string>('#FF4D33');
  const [brushSize, setBrushSize] = useState<number>(10);
  const isDrawingRef = useRef(false);

  const [captionText, setCaptionText] = useState<string>('');
  const [captionColor, setCaptionColor] = useState<string>('#FFFFFF');
  const [captionSize, setCaptionSize] = useState<number>(48);
  const [captionX, setCaptionX] = useState<number>(50);
  const [captionY, setCaptionY] = useState<number>(82);
  const [captionRotation, setCaptionRotation] = useState<number>(0);
  const [captionBg, setCaptionBg] = useState<boolean>(true);
  const isDraggingTextRef = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    if (initialTab === 'bg-remove') setBgRemoveEnabled(true);
    if (initialTab === 'cover') setCoverEnabled(true);
  }, [initialTab]);

  useEffect(() => {
    if (initialImageUrl) {
      setSourceUrl(initialImageUrl);
    }
  }, [initialImageUrl]);

  // Load image element whenever sourceUrl changes (or synthesize crisp default Shrine starter image)
  useEffect(() => {
    if (!sourceUrl) {
      const off = document.createElement('canvas');
      off.width = 1280;
      off.height = 720;
      const octx = off.getContext('2d');
      if (octx) {
        renderShrineScene(octx, 1280, 720, 3.2, 0.5);
        const img = new Image();
        img.onload = () => setLoadedImage(img);
        img.src = off.toDataURL('image/png');
      }
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setLoadedImage(img);
    img.src = sourceUrl;
  }, [sourceUrl]);

  const computeCanvasDimensions = useCallback(
    (img: HTMLImageElement) => {
      const swapped = rotation % 180 !== 0;
      const baseW = swapped ? img.naturalHeight || 720 : img.naturalWidth || 1280;
      const baseH = swapped ? img.naturalWidth || 1280 : img.naturalHeight || 720;

      let targetW = baseW;
      let targetH = baseH;
      if (cropAspect === '1:1') {
        const s = Math.min(baseW, baseH);
        targetW = s;
        targetH = s;
      } else if (cropAspect === '4:5') {
        targetH = baseH;
        targetW = Math.min(baseW, Math.round(baseH * 0.8));
      } else if (cropAspect === '16:9') {
        targetW = baseW;
        targetH = Math.min(baseH, Math.round((baseW * 9) / 16));
      } else if (cropAspect === '9:16') {
        targetH = baseH;
        targetW = Math.min(baseW, Math.round((baseH * 9) / 16));
      }

      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(targetW, targetH));
      return {
        width: Math.max(240, Math.round(targetW * scale)),
        height: Math.max(240, Math.round(targetH * scale)),
      };
    },
    [cropAspect, rotation]
  );

  // Render full photo pipeline onto live canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImage) return;
    const { width, height } = computeCanvasDimensions(loadedImage);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const preset = FILTER_PRESETS.find((f) => f.id === filterId) || FILTER_PRESETS[0];
    const mix = filterIntensity / 100;
    const exp = adjust.exposure + preset.adjustments.exposure * mix + retouchBrighten * 0.45;
    const con = adjust.contrast + preset.adjustments.contrast * mix + retouchClarity * 0.35;
    const sat = adjust.saturation + preset.adjustments.saturation * mix + retouchWarmGlow * 0.25;
    const temp = adjust.warmth + preset.adjustments.temperature * mix + retouchWarmGlow * 0.5;

    const brightness = Math.max(0.25, 1 + exp / 100);
    const contrast = Math.max(0.3, 1 + con / 100);
    const saturate = Math.max(0, 1 + sat / 100);
    const sepia = temp > 0 ? Math.min(0.6, (temp / 100) * 0.5) : 0;
    const hueRotate = temp < 0 ? Math.round((temp / 100) * 28) : 0;
    const blurPx = (adjust.blur / 100) * 10;

    // Draw base transformed & graded image onto an offscreen canvas first so BG Cutout & Retouch work cleanly
    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = width;
    baseCanvas.height = height;
    const bctx = baseCanvas.getContext('2d')!;
    bctx.save();
    bctx.filter = `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)}) saturate(${saturate.toFixed(2)}) sepia(${sepia.toFixed(2)}) hue-rotate(${hueRotate}deg) blur(${blurPx.toFixed(1)}px)`;
    bctx.translate(width / 2, height / 2);
    bctx.rotate((rotation * Math.PI) / 180);
    bctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);

    const swapped = rotation % 180 !== 0;
    const drawTargetW = swapped ? height : width;
    const drawTargetH = swapped ? width : height;
    const imgRatio = (loadedImage.naturalWidth || 1280) / (loadedImage.naturalHeight || 720);
    const boxRatio = drawTargetW / drawTargetH;

    let drawW = drawTargetW;
    let drawH = drawTargetH;
    if (imgRatio > boxRatio) {
      drawH = drawTargetH;
      drawW = drawH * imgRatio;
    } else {
      drawW = drawTargetW;
      drawH = drawW / imgRatio;
    }
    bctx.drawImage(loadedImage, -drawW / 2, -drawH / 2, drawW, drawH);
    bctx.restore();

    // Retouch soft-focus skin glow blend
    if (retouchSmooth > 0) {
      bctx.save();
      bctx.globalAlpha = Math.min(0.55, (retouchSmooth / 100) * 0.52);
      bctx.filter = `blur(${(1.5 + (retouchSmooth / 100) * 6).toFixed(1)}px) brightness(1.06)`;
      bctx.globalCompositeOperation = 'screen';
      bctx.drawImage(baseCanvas, 0, 0);
      bctx.restore();
    }

    // Real pixel-level Background Removal (Auto Border Sample or Custom Key Color)
    if (bgRemoveEnabled) {
      const imgData = bctx.getImageData(0, 0, width, height);
      const data = imgData.data;

      let keyR = 0;
      let keyG = 0;
      let keyB = 0;
      if (bgKeyMode === 'custom-color') {
        [keyR, keyG, keyB] = hexToRgb(bgKeyColor);
      } else {
        // Sample the 4 corners & top edge to detect sky/backdrop color automatically
        const samplePts = [
          [4, 4],
          [width - 5, 4],
          [Math.floor(width / 2), 4],
          [4, Math.floor(height * 0.25)],
          [width - 5, Math.floor(height * 0.25)],
        ];
        for (const [sx, sy] of samplePts) {
          const idx = (Math.max(0, sy) * width + Math.max(0, sx)) * 4;
          keyR += data[idx];
          keyG += data[idx + 1];
          keyB += data[idx + 2];
        }
        keyR /= samplePts.length;
        keyG /= samplePts.length;
        keyB /= samplePts.length;
      }

      const tol = bgTolerance * 2.1;
      const feather = Math.max(1, bgFeather * 1.8);
      for (let i = 0; i < data.length; i += 4) {
        const dr = data[i] - keyR;
        const dg = data[i + 1] - keyG;
        const db = data[i + 2] - keyB;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist < tol) {
          data[i + 3] = 0;
        } else if (dist < tol + feather) {
          const factor = (dist - tol) / feather;
          data[i + 3] = Math.round(data[i + 3] * factor);
        }
      }
      bctx.putImageData(imgData, 0, 0);
    }

    // Paint target canvas with replacement backdrop if BG Remove is active
    ctx.clearRect(0, 0, width, height);
    if (bgRemoveEnabled && bgBackdrop !== 'transparent') {
      if (bgBackdrop === 'white') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
      } else if (bgBackdrop === 'studio-dark') {
        const g = ctx.createLinearGradient(0, 0, width, height);
        g.addColorStop(0, '#1B2030');
        g.addColorStop(1, '#090B10');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      } else if (bgBackdrop === 'sky-aqua') {
        const g = ctx.createLinearGradient(0, 0, width, height);
        g.addColorStop(0, '#B5F0FA');
        g.addColorStop(1, '#6ED3F7');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      } else if (bgBackdrop === 'sunset') {
        const g = ctx.createLinearGradient(0, 0, width, height);
        g.addColorStop(0, '#FF4D33');
        g.addColorStop(0.55, '#F59E0B');
        g.addColorStop(1, '#7C3AED');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
    }

    ctx.drawImage(baseCanvas, 0, 0);

    // Vignette overlay
    if (adjust.vignette > 0) {
      const grad = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.28,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${((adjust.vignette / 100) * 0.82).toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    // Cover Maker Thumbnail Template Overlay
    if (coverEnabled) {
      ctx.save();
      if (coverScrim) {
        const scrim = ctx.createLinearGradient(0, height * 0.35, 0, height);
        scrim.addColorStop(0, 'rgba(9,10,14,0)');
        scrim.addColorStop(1, 'rgba(9,10,14,0.88)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, width, height);
      }

      const padX = Math.round(width * 0.06);
      const badgeText = coverBadge.trim().toUpperCase();
      if (badgeText) {
        const badgeFont = Math.max(16, Math.round(height * 0.036));
        ctx.font = `800 ${badgeFont}px "Plus Jakarta Sans", sans-serif`;
        const bw = ctx.measureText(badgeText).width + 32;
        const bh = badgeFont + 18;
        ctx.fillStyle = coverAccent;
        ctx.beginPath();
        ctx.roundRect(padX, Math.round(height * 0.07), bw, bh, 10);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, padX + 16, Math.round(height * 0.07) + bh / 2);
      }

      if (coverHeadline.trim()) {
        const headFont = Math.max(28, Math.round(height * 0.095));
        ctx.font = `900 ${headFont}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(coverHeadline.trim(), padX, Math.round(height * 0.84), width - padX * 2);
      }

      if (coverSubtitle.trim()) {
        const subFont = Math.max(16, Math.round(height * 0.04));
        ctx.font = `600 ${subFont}px "Plus Jakarta Sans", sans-serif`;
        ctx.shadowBlur = 6;
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(coverSubtitle.trim(), padX, Math.round(height * 0.92), width - padX * 2);
      }
      ctx.restore();
    }

    // Freehand brush strokes
    for (const stroke of strokes) {
      if (stroke.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * width, stroke.points[i].y * height);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Styled caption text overlay (draggable X/Y + rotation + optional BG pill)
    if (captionText.trim()) {
      ctx.save();
      ctx.font = `700 ${captionSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = captionText.trim();
      const tw = ctx.measureText(label).width;
      const px = (captionX / 100) * width;
      const py = (captionY / 100) * height;
      ctx.translate(px, py);
      ctx.rotate((captionRotation * Math.PI) / 180);
      if (captionBg) {
        ctx.fillStyle = 'rgba(9, 10, 14, 0.58)';
        ctx.beginPath();
        ctx.roundRect(-tw / 2 - 20, -captionSize / 2 - 10, tw + 40, captionSize + 20, 12);
        ctx.fill();
      }
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = captionColor;
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }, [
    loadedImage,
    computeCanvasDimensions,
    filterId,
    filterIntensity,
    adjust,
    retouchSmooth,
    retouchBrighten,
    retouchWarmGlow,
    retouchClarity,
    bgRemoveEnabled,
    bgTolerance,
    bgFeather,
    bgKeyMode,
    bgKeyColor,
    bgBackdrop,
    coverEnabled,
    coverBadge,
    coverHeadline,
    coverSubtitle,
    coverAccent,
    coverScrim,
    rotation,
    flipH,
    flipV,
    strokes,
    captionText,
    captionColor,
    captionSize,
    captionX,
    captionY,
    captionRotation,
    captionBg,
  ]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTab === 'draw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      isDrawingRef.current = true;
      const pt = getNormalizedPoint(e);
      setStrokes((prev) => [...prev, { color: brushColor, size: brushSize, points: [pt, pt] }]);
      return;
    }
    if (activeTab === 'text' && captionText.trim()) {
      e.currentTarget.setPointerCapture(e.pointerId);
      isDraggingTextRef.current = true;
      const pt = getNormalizedPoint(e);
      const snapped = clampAndSnapTextPosition(pt.x * 100, pt.y * 100, 2.5);
      setCaptionX(snapped.x);
      setCaptionY(snapped.y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isDrawingRef.current && activeTab === 'draw') {
      const pt = getNormalizedPoint(e);
      setStrokes((prev) => {
        if (prev.length === 0) return prev;
        const last = prev[prev.length - 1];
        return [...prev.slice(0, -1), { ...last, points: [...last.points, pt] }];
      });
      return;
    }
    if (isDraggingTextRef.current && activeTab === 'text') {
      const pt = getNormalizedPoint(e);
      const snapped = clampAndSnapTextPosition(pt.x * 100, pt.y * 100, 2.5);
      setCaptionX(snapped.x);
      setCaptionY(snapped.y);
    }
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
    isDraggingTextRef.current = false;
  };

  const handleUploadPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSourceName(file.name);
    setSourceUrl(URL.createObjectURL(file));
    setStrokes([]);
  };

  const exportDataUrl = () => canvasRef.current?.toDataURL('image/png') || '';

  const handleDownload = () => {
    const url = exportDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = sourceName.replace(/\.[^.]+$/, '') + '_edited.png';
    a.click();
  };

  const handleResetAll = () => {
    setFilterId('original');
    setFilterIntensity(85);
    setAdjust(DEFAULT_PHOTO_ADJUST);
    setRetouchSmooth(0);
    setRetouchBrighten(0);
    setRetouchWarmGlow(0);
    setRetouchClarity(0);
    setBgRemoveEnabled(false);
    setCoverEnabled(false);
    setCropAspect('free');
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setStrokes([]);
    setCaptionText('');
  };

  return (
    <div
      data-testid="photo-editor-view"
      className="h-[100dvh] w-full flex flex-col bg-[#090A0E] text-white overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleUploadPhoto}
        className="hidden"
      />

      {/* Header */}
      <header className="shrink-0 bg-[#111319] border-b border-[#222631] px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="h-9 w-9 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] flex items-center justify-center text-white shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-white truncate">Photo Studio</h1>
            <p className="text-[11px] text-[#8E95A5] truncate">{sourceName}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-[#FF4D33]" />
            <span className="hidden sm:inline">Upload Photo</span>
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            title="Reset Edits"
            className="h-9 w-9 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] flex items-center justify-center text-[#CBD5E1]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSaveToDrive(exportDataUrl(), sourceName.replace(/\.[^.]+$/, '') + '_photo.png')}
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <HardDrive className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span className="hidden md:inline">Save to Drive</span>
          </button>
          <button
            type="button"
            onClick={() => onSendToVideo(exportDataUrl(), sourceName.replace(/\.[^.]+$/, ''))}
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Film className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span className="hidden md:inline">Send to Video</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="h-9 px-3 sm:px-4 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center gap-1.5 shadow-[0_0_16px_rgba(255,77,51,0.3)]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PNG</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Body: Live Canvas + Inspector Panel */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Live Photo Canvas Viewport */}
        <div
          className="flex-1 min-h-[220px] flex items-center justify-center p-3 sm:p-6 bg-[#07080C] relative overflow-hidden"
          style={
            bgRemoveEnabled && bgBackdrop === 'transparent'
              ? {
                  backgroundImage:
                    'linear-gradient(45deg, #1b1f29 25%, transparent 25%), linear-gradient(-45deg, #1b1f29 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1f29 75%), linear-gradient(-45deg, transparent 75%, #1b1f29 75%)',
                  backgroundSize: '20px 20px',
                  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                }
              : undefined
          }
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`max-w-full max-h-full rounded-xl shadow-2xl border border-[#222631] object-contain ${
              activeTab === 'draw'
                ? 'cursor-crosshair touch-none'
                : activeTab === 'text' && captionText.trim()
                  ? 'cursor-grab active:cursor-grabbing touch-none'
                  : ''
            }`}
          />
          {activeTab === 'draw' && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#13161D]/90 border border-[#FF4D33]/50 text-[11px] font-medium text-white pointer-events-none">
              Draw directly on the photo with mouse or touch
            </div>
          )}
          {activeTab === 'text' && captionText.trim() && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#13161D]/90 border border-[#38BDF8]/60 text-[11px] font-medium text-[#38BDF8] pointer-events-none">
              Drag directly on the photo to move text ({Math.round(captionX)}%, {Math.round(captionY)}%)
            </div>
          )}
        </div>

        {/* Right/Bottom Photo Tools Panel */}
        <aside className="shrink-0 lg:w-[375px] bg-[#111319] border-t lg:border-t-0 lg:border-l border-[#222631] flex flex-col max-h-[48dvh] lg:max-h-none">
          {/* Sub-tabs (scrollable horizontally so all 8 CapCut photo tools stay crisp on mobile & desktop) */}
          <div className="shrink-0 flex items-center overflow-x-auto no-scrollbar border-b border-[#222631] bg-[#0E1015]">
            {(
              [
                { id: 'filters', label: 'Filters', icon: Sparkles },
                { id: 'retouch', label: 'Retouch', icon: Wand2 },
                { id: 'bg-remove', label: 'BG Cutout', icon: Eraser },
                { id: 'cover', label: 'Cover', icon: LayoutTemplate },
                { id: 'adjust', label: 'Adjust', icon: Sliders },
                { id: 'crop', label: 'Crop', icon: Crop },
                { id: 'draw', label: 'Draw', icon: Brush },
                { id: 'text', label: 'Text', icon: Type },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-2.5 flex flex-col items-center gap-1 text-[10.5px] font-semibold transition-colors border-b-2 whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#FF4D33] border-[#FF4D33] bg-[#161922]'
                      : 'text-[#8E95A5] border-transparent hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3.5 sm:p-4 space-y-4">
            {activeTab === 'filters' && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2">
                  {FILTER_PRESETS.map((preset) => {
                    const active = filterId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setFilterId(preset.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          active
                            ? 'bg-[#FF4D33]/15 border-[#FF4D33] text-white'
                            : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4556]'
                        }`}
                      >
                        <div
                          className="h-9 rounded-lg mb-2"
                          style={{
                            background: 'linear-gradient(135deg, #2B1D2D 0%, #C84B31 55%, #FFD59E 100%)',
                            filter: preset.cssPreviewFilter,
                          }}
                        />
                        <div className="text-xs font-semibold truncate">{preset.name}</div>
                      </button>
                    );
                  })}
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[#CBD5E1]">Filter Intensity</span>
                    <span className="font-mono text-white">{filterIntensity}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={filterIntensity}
                    onChange={(e) => setFilterIntensity(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
              </>
            )}

            {activeTab === 'adjust' && (
              <div className="space-y-3">
                {(
                  [
                    { key: 'exposure', label: 'Exposure', min: -60, max: 60 },
                    { key: 'contrast', label: 'Contrast', min: -60, max: 60 },
                    { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
                    { key: 'warmth', label: 'Temperature', min: -100, max: 100 },
                    { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
                    { key: 'blur', label: 'Soft Blur', min: 0, max: 100 },
                  ] as const
                ).map((item) => (
                  <div key={item.key}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[#CBD5E1]">{item.label}</span>
                      <span className="font-mono text-white">{adjust[item.key]}</span>
                    </div>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      value={adjust[item.key]}
                      onChange={(e) =>
                        setAdjust((prev) => ({ ...prev, [item.key]: Number(e.target.value) }))
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'crop' && (
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-semibold text-[#8E95A5] uppercase mb-2">
                    Crop Aspect Ratio
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['free', '1:1', '4:5', '16:9', '9:16'] as CropAspect[]).map((asp) => (
                      <button
                        key={asp}
                        type="button"
                        onClick={() => setCropAspect(asp)}
                        className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          cropAspect === asp
                            ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                            : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4556]'
                        }`}
                      >
                        {asp === 'free' ? 'Original' : asp}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#8E95A5] uppercase mb-2">
                    Rotate &amp; Flip
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="py-2.5 rounded-xl bg-[#171A22] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-[#FF4D33]" />
                      <span>90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlipH((v) => !v)}
                      className={`py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        flipH
                          ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-white'
                          : 'bg-[#171A22] border-[#262A34] text-white'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      <span>Flip H</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlipV((v) => !v)}
                      className={`py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        flipV
                          ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-white'
                          : 'bg-[#171A22] border-[#262A34] text-white'
                      }`}
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      <span>Flip V</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'draw' && (
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-semibold text-[#8E95A5] uppercase mb-2">
                    Brush Color
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {BRUSH_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setBrushColor(col)}
                        aria-label={`Brush color ${col}`}
                        className={`w-8 h-8 rounded-full border-2 transition-transform ${
                          brushColor === col ? 'border-white scale-110' : 'border-[#262A34]'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Brush Size</span>
                    <span className="font-mono text-white">{brushSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={40}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes((s) => s.slice(0, -1))}
                    className="flex-1 py-2 rounded-xl bg-[#171A22] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-40"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Undo Stroke</span>
                  </button>
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes([])}
                    className="flex-1 py-2 rounded-xl bg-[#171A22] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-[#FF6B57] flex items-center justify-center gap-1.5 disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'retouch' && (
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-semibold text-[#8E95A5] uppercase mb-2">
                    One-Tap Beauty &amp; Portrait Presets
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Natural Glow', smooth: 35, bright: 15, warm: 20, clarity: 10 },
                      { label: 'Studio Beauty', smooth: 65, bright: 25, warm: 15, clarity: 15 },
                      { label: 'Crisp Portrait', smooth: 18, bright: 12, warm: 8, clarity: 42 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setRetouchSmooth(p.smooth);
                          setRetouchBrighten(p.bright);
                          setRetouchWarmGlow(p.warm);
                          setRetouchClarity(p.clarity);
                        }}
                        className="py-2 px-2 rounded-xl bg-[#171A22] hover:bg-[#232834] border border-[#262A34] hover:border-[#FF4D33] text-[11px] font-semibold text-white transition-colors"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  {[
                    { label: 'Skin Smooth / Soft Glow', val: retouchSmooth, set: setRetouchSmooth },
                    { label: 'Face Brighten', val: retouchBrighten, set: setRetouchBrighten },
                    { label: 'Warm Skin Tone', val: retouchWarmGlow, set: setRetouchWarmGlow },
                    { label: 'Detail Clarity', val: retouchClarity, set: setRetouchClarity },
                  ].map((s) => (
                    <div key={s.label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#CBD5E1]">{s.label}</span>
                        <span className="font-mono text-white">{s.val}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={s.val}
                        onChange={(e) => s.set(Number(e.target.value))}
                        className="w-full studio-slider"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'bg-remove' && (
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-[#171A22] border border-[#262A34] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">Remove Background</div>
                    <div className="text-[11px] text-[#8E95A5]">
                      Cut out backdrop &amp; export transparent PNG
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBgRemoveEnabled((v) => !v)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      bgRemoveEnabled
                        ? 'bg-[#FF4D33] text-white'
                        : 'bg-[#252A36] text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    {bgRemoveEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#8E95A5] uppercase mb-2">
                    Cutout Mode
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBgKeyMode('auto-border');
                        setBgRemoveEnabled(true);
                      }}
                      className={`py-2 rounded-xl text-xs font-semibold border ${
                        bgKeyMode === 'auto-border'
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      Auto Smart Cutout
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBgKeyMode('custom-color');
                        setBgRemoveEnabled(true);
                      }}
                      className={`py-2 rounded-xl text-xs font-semibold border ${
                        bgKeyMode === 'custom-color'
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      Pick Key Color
                    </button>
                  </div>
                </div>

                {bgKeyMode === 'custom-color' && (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#171A22] border border-[#262A34]">
                    <span className="text-xs text-[#CBD5E1]">Color to Remove</span>
                    <input
                      type="color"
                      aria-label="Background color to remove"
                      value={bgKeyColor}
                      onChange={(e) => setBgKeyColor(e.target.value)}
                      className="w-10 h-8 rounded bg-transparent border border-[#262A34] cursor-pointer"
                    />
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[#CBD5E1]">Cutout Strength</span>
                      <span className="font-mono text-white">{bgTolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={110}
                      value={bgTolerance}
                      onChange={(e) => {
                        setBgRemoveEnabled(true);
                        setBgTolerance(Number(e.target.value));
                      }}
                      className="w-full studio-slider"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[#CBD5E1]">Edge Softness</span>
                      <span className="font-mono text-white">{bgFeather}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={bgFeather}
                      onChange={(e) => {
                        setBgRemoveEnabled(true);
                        setBgFeather(Number(e.target.value));
                      }}
                      className="w-full studio-slider"
                    />
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#8E95A5] uppercase mb-2">
                    Replace Backdrop
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'transparent', label: 'Transparent' },
                        { id: 'white', label: 'Pure White' },
                        { id: 'studio-dark', label: 'Studio Dark' },
                        { id: 'sky-aqua', label: 'Sky Aqua' },
                        { id: 'sunset', label: 'Sunset' },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setBgRemoveEnabled(true);
                          setBgBackdrop(b.id);
                        }}
                        className={`py-2 rounded-xl text-[11px] font-semibold border ${
                          bgBackdrop === b.id
                            ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                            : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1]'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'cover' && (
              <div className="space-y-3.5">
                <div className="p-3 rounded-xl bg-[#171A22] border border-[#262A34] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">Cover &amp; Thumbnail Maker</div>
                    <div className="text-[11px] text-[#8E95A5]">
                      YouTube, Reels &amp; TikTok viral covers
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCoverEnabled((v) => !v)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold ${
                      coverEnabled ? 'bg-[#FF4D33] text-white' : 'bg-[#252A36] text-[#CBD5E1]'
                    }`}
                  >
                    {coverEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { asp: '16:9', label: 'YouTube 16:9' },
                      { asp: '9:16', label: 'Reels 9:16' },
                      { asp: '1:1', label: 'Square 1:1' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.asp}
                      type="button"
                      onClick={() => {
                        setCropAspect(f.asp);
                        setCoverEnabled(true);
                      }}
                      className={`py-2 rounded-xl text-[11px] font-semibold border ${
                        cropAspect === f.asp
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs text-[#CBD5E1] mb-1">Top Badge Text</label>
                  <input
                    type="text"
                    value={coverBadge}
                    onChange={(e) => {
                      setCoverEnabled(true);
                      setCoverBadge(e.target.value);
                    }}
                    placeholder="e.g. NEW VIDEO"
                    className="w-full bg-[#171A22] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#CBD5E1] mb-1">Cover Headline</label>
                  <input
                    type="text"
                    value={coverHeadline}
                    onChange={(e) => {
                      setCoverEnabled(true);
                      setCoverHeadline(e.target.value);
                    }}
                    placeholder="Big viral cover title..."
                    className="w-full bg-[#171A22] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#CBD5E1] mb-1">Subtitle</label>
                  <input
                    type="text"
                    value={coverSubtitle}
                    onChange={(e) => {
                      setCoverEnabled(true);
                      setCoverSubtitle(e.target.value);
                    }}
                    placeholder="Optional subtitle..."
                    className="w-full bg-[#171A22] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={coverScrim}
                      onChange={(e) => setCoverScrim(e.target.checked)}
                      className="accent-[#FF4D33]"
                    />
                    <span>Dark Gradient Scrim</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#CBD5E1]">Badge Color</span>
                    <input
                      type="color"
                      value={coverAccent}
                      onChange={(e) => setCoverAccent(e.target.value)}
                      className="w-8 h-7 rounded bg-transparent border border-[#262A34] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'text' && (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs text-[#CBD5E1] mb-1">Caption Text</label>
                  <input
                    type="text"
                    placeholder="Type photo title or watermark..."
                    value={captionText}
                    onChange={(e) => setCaptionText(e.target.value)}
                    className="w-full bg-[#171A22] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                {/* Up / Down / Left / Right / Center Quick Position Controls */}
                <div className="space-y-2 bg-[#161922] border border-[#262A34] rounded-xl p-2.5">
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                    <span className="font-semibold text-white">Adjust Position (Drag on Photo)</span>
                    <span className="font-mono text-[#38BDF8]">
                      {Math.round(captionX)}%, {Math.round(captionY)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setCaptionY((y) => Math.max(5, Math.round(y - 5)))}
                      className="h-8 px-2.5 rounded-lg bg-[#1F2430] hover:bg-[#2A3142] text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Up</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCaptionY((y) => Math.min(95, Math.round(y + 5)))}
                      className="h-8 px-2.5 rounded-lg bg-[#1F2430] hover:bg-[#2A3142] text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Down</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCaptionX((x) => Math.max(5, Math.round(x - 5)))}
                      className="h-8 w-8 rounded-lg bg-[#1F2430] hover:bg-[#2A3142] text-white flex items-center justify-center"
                      aria-label="Move caption left"
                    >
                      <ArrowLeftIcon className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCaptionX((x) => Math.min(95, Math.round(x + 5)))}
                      className="h-8 w-8 rounded-lg bg-[#1F2430] hover:bg-[#2A3142] text-white flex items-center justify-center"
                      aria-label="Move caption right"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCaptionX(50);
                        setCaptionY(50);
                        setCaptionRotation(0);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#1F2430] hover:bg-[#2A3142] text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Crosshair className="w-3.5 h-3.5 text-[#FF4D33]" />
                      <span>Center</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { label: 'Top', y: 15 },
                        { label: 'Middle', y: 50 },
                        { label: 'Bottom', y: 85 },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setCaptionY(p.y)}
                        className="py-1 rounded-lg bg-[#10131A] hover:bg-[#1F2430] border border-[#262A34] text-[11px] font-semibold text-[#CBD5E1]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Font Size</span>
                    <span className="font-mono text-white">{captionSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={110}
                    value={captionSize}
                    onChange={(e) => setCaptionSize(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Horizontal Position (Left / Right)</span>
                    <span className="font-mono text-white">{Math.round(captionX)}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={captionX}
                    onChange={(e) => setCaptionX(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Vertical Position (Up / Down)</span>
                    <span className="font-mono text-white">{Math.round(captionY)}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={captionY}
                    onChange={(e) => setCaptionY(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Rotation</span>
                    <span className="font-mono text-white">{captionRotation}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={captionRotation}
                    onChange={(e) => setCaptionRotation(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={captionBg}
                      onChange={(e) => setCaptionBg(e.target.checked)}
                      className="accent-[#FF4D33]"
                    />
                    <span>Background Box</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#CBD5E1]">Text Color</span>
                    <input
                      type="color"
                      value={captionColor}
                      onChange={(e) => setCaptionColor(e.target.value)}
                      className="w-10 h-8 rounded bg-transparent border border-[#262A34] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
