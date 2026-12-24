import React, { useState } from 'react';
import {
  ArrowLeft,
  Upload,
  Sparkles,
  CheckCircle2,
  Download,
  Monitor,
  Smartphone,
  Square,
  Film,
} from 'lucide-react';
import type {
  AspectRatioOption,
  ExportFormatOption,
  ExportSettings,
  FrameRateOption,
  MediaAsset,
  ProjectPreferences,
  ResolutionOption,
  StudioProject,
  VideoCodecOption,
} from '../types/studio';
import { estimateExportMetrics } from '../engine/exportEstimator';
import type { MediaElementCache } from '../engine/canvasCompositor';
import { codecLabel, ExportResult, exportTimelineVideo } from '../engine/videoExporter';

interface ExportSettingsScreenProps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  mediaCache: MediaElementCache;
  onBack: () => void;
  onUpdateExportSettings: (settings: ExportSettings) => void;
  onUpdatePreferences: (prefs: ProjectPreferences) => void;
  onResetDefaults: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

const RESOLUTIONS: ResolutionOption[] = ['720p', '1080p', '2K', '4K'];
const FRAME_RATES: FrameRateOption[] = [24, 30, 60];
const ASPECT_RATIOS: Array<{ id: AspectRatioOption; icon: React.ComponentType<{ className?: string }> }> = [
  { id: '16:9', icon: Monitor },
  { id: '9:16', icon: Smartphone },
  { id: '1:1', icon: Square },
  { id: '2.39:1', icon: Film },
];
const FORMATS: ExportFormatOption[] = ['MP4', 'MOV', 'GIF'];
const CODECS: VideoCodecOption[] = ['H.264', 'H.265'];

export const ExportSettingsScreen: React.FC<ExportSettingsScreenProps> = ({
  project,
  assets,
  mediaCache,
  onBack,
  onUpdateExportSettings,
  onUpdatePreferences,
  onResetDefaults,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [fullDurationExport, setFullDurationExport] = useState(true);
  const abortRef = React.useRef<AbortController | null>(null);

  const { exportSettings, preferences } = project;
  const estimate = estimateExportMetrics(exportSettings, project.duration, preferences);

  const bitratePct = ((exportSettings.bitrateMbps - 2) / (60 - 2)) * 100;

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const handleRunExport = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setIsExporting(true);
    setExportError(null);
    lastExport?.dispose();
    setLastExport(null);
    setProgress(4);
    setStageText('Preparing video pipeline...');

    try {
      const result = await exportTimelineVideo(
        project,
        assets,
        mediaCache,
        (pct, stage) => {
          setProgress(pct);
          setStageText(stage);
        },
        { previewSeconds: fullDurationExport ? undefined : 5, signal: controller.signal }
      );
      setLastExport(result);

      // Automatically trigger browser file download
      const a = document.createElement('a');
      a.href = result.blobUrl;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      const cancelled = err instanceof DOMException && err.name === 'AbortError';
      setExportError(cancelled ? 'Export cancelled.' : err instanceof Error ? err.message : 'Export failed.');
    } finally {
      abortRef.current = null;
      setIsExporting(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#0F1115] text-white overflow-hidden">
      {/* Header */}
      <header className="shrink-0 px-4 sm:px-6 py-3.5 border-b border-[#222631] flex items-center justify-between bg-[#0F1115]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to editor"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-[#E2E8F0] hover:bg-[#181B21] transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-white leading-tight truncate">
              Export &amp; Project Settings
            </h1>
            <p className="text-xs text-[#8E95A5] truncate mt-0.5">
              Project: {project.title}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="px-3 py-1.5 rounded-lg text-sm font-medium text-[#94A3B8] hover:text-white hover:bg-[#181B21] transition-colors"
        >
          Reset
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto studio-scroll px-4 sm:px-6 py-5">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Left Column: VIDEO EXPORT SETTINGS */}
          <div>
            <h2 className="text-xs font-semibold tracking-wider text-[#8E95A5] uppercase mb-3">
              Video Export Settings
            </h2>

            <div className="bg-[#181B21] border border-[#262A34] rounded-2xl divide-y divide-[#232732]">
              {/* Resolution */}
              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium text-white">Resolution</span>
                <div className="flex items-center gap-1.5">
                  {RESOLUTIONS.map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() =>
                        onUpdateExportSettings({ ...exportSettings, resolution: res })
                      }
                      aria-pressed={exportSettings.resolution === res}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                        exportSettings.resolution === res
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white shadow-[0_0_12px_rgba(255,77,51,0.35)]'
                          : 'bg-[#1D212A] border-[#2C313E] text-[#CBD5E1] hover:border-[#464E62]'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              {/* Frame Rate */}
              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium text-white">Frame Rate</span>
                <div className="flex items-center gap-1.5">
                  {FRAME_RATES.map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      onClick={() =>
                        onUpdateExportSettings({ ...exportSettings, frameRate: fps })
                      }
                      aria-pressed={exportSettings.frameRate === fps}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all font-mono tabular-nums ${
                        exportSettings.frameRate === fps
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white shadow-[0_0_12px_rgba(255,77,51,0.35)]'
                          : 'bg-[#1D212A] border-[#2C313E] text-[#CBD5E1] hover:border-[#464E62]'
                      }`}
                    >
                      {fps}fps
                    </button>
                  ))}
                </div>
              </div>

              {/* Aspect Ratio */}
              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium text-white">Aspect Ratio</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ASPECT_RATIOS.map((ar) => {
                    const Icon = ar.icon;
                    const active = exportSettings.aspectRatio === ar.id;
                    return (
                      <button
                        key={ar.id}
                        type="button"
                        onClick={() =>
                          onUpdateExportSettings({ ...exportSettings, aspectRatio: ar.id })
                        }
                        aria-pressed={active}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all ${
                          active
                            ? 'bg-[#FF4D33] border-[#FF4D33] text-white shadow-[0_0_12px_rgba(255,77,51,0.35)]'
                            : 'bg-[#1D212A] border-[#2C313E] text-[#CBD5E1] hover:border-[#464E62]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{ar.id}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Format */}
              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-white">Format</div>
                  {exportSettings.format === 'GIF' && (
                    <div className="text-[11px] text-[#8E95A5]">GIF has no sound; capped at 15fps and 960px.</div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {FORMATS.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onUpdateExportSettings({ ...exportSettings, format: fmt })}
                      aria-pressed={exportSettings.format === fmt}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                        exportSettings.format === fmt
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white shadow-[0_0_12px_rgba(255,77,51,0.35)]'
                          : 'bg-[#1D212A] border-[#2C313E] text-[#CBD5E1] hover:border-[#464E62]'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target Bitrate */}
              <div className="p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="target-bitrate" className="text-sm font-medium text-white">
                    Target Bitrate
                  </label>
                  <span
                    data-testid="bitrate-value"
                    className="font-mono tabular-nums text-sm font-semibold text-white"
                  >
                    {exportSettings.bitrateMbps} Mbps
                  </span>
                </div>
                <input
                  id="target-bitrate"
                  type="range"
                  min={2}
                  max={60}
                  step={1}
                  value={exportSettings.bitrateMbps}
                  onChange={(e) =>
                    onUpdateExportSettings({
                      ...exportSettings,
                      bitrateMbps: Number(e.target.value),
                    })
                  }
                  className="w-full studio-slider"
                  style={{
                    background: `linear-gradient(to right, #FF4D33 0%, #FF4D33 ${bitratePct}%, #2A2F3A ${bitratePct}%, #2A2F3A 100%)`,
                    borderRadius: 9999,
                    height: 4,
                  }}
                />
                <div className="flex justify-end">
                  <span
                    data-testid="est-size-inline"
                    className="text-xs font-mono tabular-nums text-[#94A3B8] bg-[#12151B] border border-[#262A34] px-2.5 py-1 rounded-lg"
                  >
                    Est. Size: <strong className="text-[#FF4D33]">{estimate.formattedSize}</strong>
                  </span>
                </div>
              </div>

              {/* Video Codec */}
              <div className="p-4 flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-white">Video Codec</span>
                <div className="inline-flex p-1 rounded-xl bg-[#12151B] border border-[#262A34]">
                  {CODECS.map((codec) => (
                    <button
                      key={codec}
                      type="button"
                      onClick={() => onUpdateExportSettings({ ...exportSettings, codec })}
                      aria-pressed={exportSettings.codec === codec}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        exportSettings.codec === codec
                          ? 'bg-[#FF4D33] text-white shadow'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {codec}
                    </button>
                  ))}
                </div>
              </div>

              {/* Render Range Scope */}
              <div className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-white">Render Range</div>
                  <div className="text-[11px] text-[#8E95A5]">
                    Quick preview or full {project.duration.toFixed(0)}s sequence
                  </div>
                </div>
                <div className="inline-flex p-1 rounded-xl bg-[#12151B] border border-[#262A34]">
                  <button
                    type="button"
                    onClick={() => setFullDurationExport(false)}
                    aria-pressed={!fullDurationExport}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      !fullDurationExport
                        ? 'bg-[#FF4D33] text-white shadow'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    Quick 5s
                  </button>
                  <button
                    type="button"
                    onClick={() => setFullDurationExport(true)}
                    aria-pressed={fullDurationExport}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      fullDurationExport
                        ? 'bg-[#FF4D33] text-white shadow'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    Full Timeline
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: PROJECT PREFERENCES */}
          <div className="space-y-5">
            <div>
              <h2 className="text-xs font-semibold tracking-wider text-[#8E95A5] uppercase mb-3">
                Project Preferences
              </h2>

              <div className="bg-[#181B21] border border-[#262A34] rounded-2xl divide-y divide-[#232732]">
                {(
                  [
                    {
                      key: 'autoSave',
                      title: 'Auto-Save',
                      desc: 'Save progress automatically to local storage',
                    },
                    {
                      key: 'hardwareAcceleration',
                      title: 'Hardware Acceleration',
                      desc: 'Use GPU for faster rendering & export',
                    },
                    {
                      key: 'smartHdr',
                      title: 'Smart HDR',
                      desc: 'Optimize high dynamic range color grading',
                    },
                    {
                      key: 'showGridLines',
                      title: 'Show Grid Lines',
                      desc: 'Display rule-of-thirds composition guidelines in preview',
                    },
                  ] as const
                ).map((item) => {
                  const checked = preferences[item.key];
                  return (
                    <div
                      key={item.key}
                      className="p-4 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white">{item.title}</div>
                        <div className="text-xs text-[#8E95A5] mt-0.5">{item.desc}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={item.title}
                        onClick={() =>
                          onUpdatePreferences({
                            ...preferences,
                            [item.key]: !checked,
                          })
                        }
                        className={`w-12 h-7 rounded-full shrink-0 transition-colors relative ${
                          checked ? 'bg-[#FF4D33]' : 'bg-[#2C313E]'
                        }`}
                      >
                        <span
                          className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            checked ? 'left-[24px]' : 'left-1'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Export Status / Progress Feedback */}
            {(isExporting || lastExport || exportError) && (
              <div className="bg-[#181B21] border border-[#262A34] rounded-2xl p-4 space-y-2.5">
                {isExporting && (
                  <>
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="text-white font-medium truncate">{stageText}</span>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono tabular-nums text-[#FF4D33] font-semibold">
                          {progress}%
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelExport}
                          className="px-2 py-0.5 rounded bg-[#232834] hover:bg-[#2F3545] text-[11px] font-medium text-[#CBD5E1] hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#262A34] overflow-hidden">
                      <div
                        className="h-full bg-[#FF4D33] transition-all duration-150"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </>
                )}

                {lastExport && !isExporting && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {lastExport.fileName}
                        </div>
                        <div className="text-[11px] text-[#8E95A5] font-mono tabular-nums">
                          {formatBytes(lastExport.sizeBytes)} · {lastExport.width}×{lastExport.height} ·{' '}
                          {lastExport.fps}fps · {lastExport.durationSec.toFixed(1)}s ·{' '}
                          {codecLabel(lastExport.videoCodec)}
                          {lastExport.audioCodec ? ` + ${codecLabel(lastExport.audioCodec)} audio` : ', no audio'}
                        </div>
                      </div>
                    </div>
                    <a
                      href={lastExport.blobUrl}
                      download={lastExport.fileName}
                      className="px-3 py-1.5 rounded-lg bg-[#232834] hover:bg-[#2E3444] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </a>
                  </div>
                )}

                {exportError && (
                  <div className="text-xs text-[#FF6B57] font-medium">{exportError}</div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Bottom Sticky Export Bar */}
      <footer className="shrink-0 border-t border-[#222631] bg-[#0F1115] px-4 sm:px-6 py-3.5">
        <div className="max-w-5xl mx-auto space-y-2.5">
          <div
            data-testid="export-footer-estimate"
            className="text-center text-xs text-[#94A3B8] font-mono tabular-nums"
          >
            Estimated Size: {estimate.formattedSize} &nbsp;·&nbsp; Est. Export Time:{' '}
            {estimate.formattedTime}
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleRunExport}
            className="w-full h-12 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] disabled:opacity-60 text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-[0_0_24px_rgba(255,77,51,0.35)] transition-all active:scale-[0.99] relative"
          >
            <Upload className="w-4.5 h-4.5" />
            <span>{isExporting ? `Rendering Video (${progress}%)...` : 'Export Video'}</span>
            <Sparkles className="w-4 h-4 absolute right-4 opacity-80" />
          </button>
        </div>
      </footer>
    </div>
  );
};
