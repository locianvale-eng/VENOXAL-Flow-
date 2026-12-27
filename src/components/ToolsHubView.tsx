import React, { useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Box,
  Download,
  Film,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Palette,
  Puzzle,
  Scissors,
  Sparkles,
  Upload,
  Wand2,
  Volume2,
  Play,
  Plus,
  Search,
  MapPin,
} from 'lucide-react';
import type { AppView, AspectRatioOption, StudioProject } from '../types/studio';
import {
  analyzeProjectTimeline,
  analyzeUploadedVideoFile,
  AudioGenStyle,
  generateProceduralWavBlob,
  generateStudioPhoto,
  PhotoGenStyle,
  VideoAnalysisReport,
} from '../engine/mediaGenerators';
import {
  SFX_CATALOG,
  SFX_CATEGORIES,
  createSfxWavBlob,
  previewSfxInBrowser,
  type SfxCategory,
} from '../engine/sfxLibrary';

import {
  formatGeographyCitationsMarkdown,
  runGeographyAudit,
  type GeographyAuditReport,
  type GeographyClaim,
} from '../engine/geographyAuditClient';

export type ToolsSubTab = 'all' | 'sfx-library' | 'video-analyzer' | 'photo-gen' | 'audio-gen' | 'geography-audit';

interface ToolsHubViewProps {
  initialTab?: ToolsSubTab;
  activeProject: StudioProject;
  onNavigate: (view: AppView) => void;
  onOpenPhotoInEditor: (dataUrl: string) => void;
  onAddPhotoToVideo: (dataUrl: string, name: string) => void;
  onSavePhotoToDrive: (dataUrl: string, name: string) => void;
  onAddGeneratedAudioToTimeline: (blob: Blob, objectUrl: string, name: string, duration: number, waveform: number[]) => void;
  onAddSfxToTimeline?: (sfxId: string) => void;
  onSaveAudioToDrive: (blob: Blob, name: string) => void;
  onApplyBeatCutInEditor: () => void;
  onAddGeographyMapFix: (claim: GeographyClaim) => void;
}

const PHOTO_STYLES: Array<{ id: PhotoGenStyle; label: string; swatch: string }> = [
  { id: 'cyberpunk', label: 'Cyberpunk Neon', swatch: 'linear-gradient(135deg,#0E0B24,#FF2E93,#00F0FF)' },
  { id: 'golden-shrine', label: 'Golden Shrine', swatch: 'linear-gradient(135deg,#2B1E2E,#C84B31,#FFD59E)' },
  { id: 'neon-abstract', label: 'Neon Abstract', swatch: 'linear-gradient(135deg,#090B11,#FF4D33,#A855F7)' },
  { id: 'anime-sunset', label: 'Anime Sunset', swatch: 'linear-gradient(135deg,#2B2D6E,#B44B6E,#FFD59E)' },
  { id: 'synth-grid', label: 'Synthwave 3D', swatch: 'linear-gradient(135deg,#070910,#FF4D33,#38BDF8)' },
  { id: 'dark-studio', label: 'Dark Studio', swatch: 'linear-gradient(135deg,#262B38,#13161D,#07080B)' },
];

const AUDIO_STYLES: Array<{ id: AudioGenStyle; label: string; desc: string }> = [
  { id: 'shrine-koto', label: 'Shrine Koto BGM', desc: 'Melodic plucked pentatonic cinematic score' },
  { id: 'lofi-beat', label: 'Lo-Fi Chill Beat', desc: 'Warm chords & soft rhythmic kick for vlogs' },
  { id: 'taiko-hit', label: 'Epic Taiko Drums', desc: 'Punchy cinematic percussive hits for trailers' },
  { id: 'synthwave', label: 'Synthwave Pulse', desc: 'Retro neon bassline arpeggio for tech reels' },
  { id: 'ambient-drone', label: 'Ambient Pad', desc: 'Atmospheric drone underscore for 3D scenes' },
];

export const ToolsHubView: React.FC<ToolsHubViewProps> = ({
  initialTab = 'all',
  activeProject,
  onNavigate,
  onOpenPhotoInEditor,
  onAddPhotoToVideo,
  onSavePhotoToDrive,
  onAddGeneratedAudioToTimeline,
  onAddSfxToTimeline,
  onSaveAudioToDrive,
  onApplyBeatCutInEditor,
  onAddGeographyMapFix,
}) => {
  const [subTab, setSubTab] = useState<ToolsSubTab>(initialTab);
  const [sfxCategory, setSfxCategory] = useState<'all' | SfxCategory>('all');
  const [sfxQuery, setSfxQuery] = useState('');
  const [playingSfxId, setPlayingSfxId] = useState<string | null>(null);

  // Video Analyzer state
  const [analysisReport, setAnalysisReport] = useState<VideoAnalysisReport>(() =>
    analyzeProjectTimeline(activeProject)
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Photo Generator state
  const [photoPrompt, setPhotoPrompt] = useState('Venoxal Neon Cinema');
  const [photoStyle, setPhotoStyle] = useState<PhotoGenStyle>('cyberpunk');
  const [photoAspect, setPhotoAspect] = useState<AspectRatioOption>('16:9');
  const [photoSeed, setPhotoSeed] = useState(1);
  const [generatedPhotoUrl, setGeneratedPhotoUrl] = useState<string>(() =>
    generateStudioPhoto('Venoxal Neon Cinema', 'cyberpunk', '16:9', 1).dataUrl
  );

  // Audio Generator state
  const [audioStyle, setAudioStyle] = useState<AudioGenStyle>('shrine-koto');
  const [audioBpm, setAudioBpm] = useState<number>(112);
  const [audioDuration, setAudioDuration] = useState<number>(6);
  const [generatedAudio, setGeneratedAudio] = useState<{
    blob: Blob;
    objectUrl: string;
    waveform: number[];
    name: string;
    duration: number;
  } | null>(null);

  const [geographyJson, setGeographyJson] = useState(() => JSON.stringify([
    {
      id: 'population',
      text: 'India had a population estimate in 2024.',
      kind: 'statistic',
      startSec: 2,
      endSec: 5,
      dataAsOfYear: 2024,
      mapPlaces: ['India'],
      sources: [{
        title: 'Population source',
        publisher: 'Official statistics office',
        url: 'https://example.org/population',
        evidence: 'The 2024 estimate and methodology are listed in the cited table.',
        publishedYear: 2025,
      }],
    },
  ] satisfies GeographyClaim[], null, 2));
  const [checkCurrentMapProject, setCheckCurrentMapProject] = useState(true);
  const [geographyReport, setGeographyReport] = useState<GeographyAuditReport | null>(null);
  const [auditedClaims, setAuditedClaims] = useState<GeographyClaim[]>([]);
  const [geographyError, setGeographyError] = useState('');
  const [citationExportStatus, setCitationExportStatus] = useState('');
  const [isAuditingGeography, setIsAuditingGeography] = useState(false);

  const handleAnalyzeUploadedVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsAnalyzing(true);
    const report = await analyzeUploadedVideoFile(file);
    setAnalysisReport(report);
    setIsAnalyzing(false);
  };

  const handleGeneratePhoto = () => {
    const nextSeed = photoSeed + 1;
    setPhotoSeed(nextSeed);
    const res = generateStudioPhoto(photoPrompt, photoStyle, photoAspect, nextSeed);
    setGeneratedPhotoUrl(res.dataUrl);
  };

  const handleGenerateAudio = () => {
    const res = generateProceduralWavBlob(audioStyle, audioDuration, audioBpm);
    const styleLabel = AUDIO_STYLES.find((s) => s.id === audioStyle)?.label || 'Venoxal_Track';
    setGeneratedAudio({
      ...res,
      name: `${styleLabel.replace(/\s+/g, '_')}_${audioBpm}bpm.wav`,
      duration: audioDuration,
    });
  };

  const citationMarkdown = geographyReport
    ? formatGeographyCitationsMarkdown(geographyReport.citations, activeProject.title)
    : '';

  const copyCitationList = async () => {
    if (!citationMarkdown) return;
    try {
      await navigator.clipboard.writeText(citationMarkdown);
      setCitationExportStatus('Source list copied.');
    } catch {
      setCitationExportStatus('Clipboard access is unavailable. Use Download Markdown instead.');
    }
  };

  const downloadCitationList = () => {
    if (!citationMarkdown) return;
    const blob = new Blob([citationMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${activeProject.title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'geography-sources'}-sources.md`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setCitationExportStatus('Markdown source list downloaded.');
  };

  return (
    <div
      data-testid="tools-hub-view"
      className="flex-1 min-h-0 flex flex-col bg-[#090A0E] text-white overflow-hidden"
    >
      <input
        ref={videoFileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={handleAnalyzeUploadedVideo}
        className="hidden"
      />

      {/* Top Section Header & Tabs */}
      <div className="shrink-0 bg-[#101218] border-b border-[#222631] px-4 sm:px-6 pt-4 pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
              Creative Tools &amp; Generators
            </h1>
            <p className="text-xs text-[#8E95A5]">
              Video Analyzer, Photo Generator, Audio Synthesizer &amp; Studio Quick Launchers
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'All Studio Tools', icon: Sparkles },
              { id: 'sfx-library', label: 'SFX & Sound Effects', icon: Volume2 },
              { id: 'video-analyzer', label: 'Video Analyzer', icon: Activity },
              { id: 'photo-gen', label: 'Photo Generator', icon: ImageIcon },
              { id: 'audio-gen', label: 'Audio Generator', icon: AudioLines },
              { id: 'geography-audit', label: 'Geography Claim Audit', icon: MapPin },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
                  active
                    ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                    : 'bg-[#171A22] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4556]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Tool Body */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 sm:p-6">
        {subTab === 'all' && (
          <div className="max-w-6xl mx-auto space-y-6">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#8E95A5] mb-3">
                Core Creative Workspaces
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {[
                  {
                    title: 'Premiere & CapCut Video Editor',
                    desc: 'Multi-track timeline, Split, Speed Ramp, Keyframes, Color Grading & 4K Export.',
                    icon: Film,
                    accent: '#FF4D33',
                    onClick: () => onNavigate('video-editor'),
                  },
                  {
                    title: 'Photo Editing Studio',
                    desc: 'Dedicated photo retouching, filters, crop/rotate, freehand brush & captions.',
                    icon: Palette,
                    accent: '#38BDF8',
                    onClick: () => onNavigate('photo-editor'),
                  },
                  {
                    title: 'Blender 3D & Trees Studio',
                    desc: 'Wireframe/Solid/Rendered 3D viewport, Sakura & Pine trees, and .GLB/.OBJ upload.',
                    icon: Box,
                    accent: '#A855F7',
                    onClick: () => onNavigate('blender-3d'),
                  },
                  {
                    title: 'Smart Video Analyzer',
                    desc: 'Inspect shot pacing, frame brightness, color palette & rhythmic beat markers.',
                    icon: Activity,
                    accent: '#10B981',
                    onClick: () => setSubTab('video-analyzer'),
                  },
                  {
                    title: 'Studio Photo Generator',
                    desc: 'Create high-res stylized posters, thumbnails & backdrops ready for any project.',
                    icon: Wand2,
                    accent: '#F59E0B',
                    onClick: () => setSubTab('photo-gen'),
                  },
                  {
                    title: 'Procedural Audio & WAV Synth',
                    desc: 'Generate downloadable WAV BGM tracks & SFX directly into your timeline.',
                    icon: AudioLines,
                    accent: '#EC4899',
                    onClick: () => setSubTab('audio-gen'),
                  },
                  {
                    title: 'Library',
                    desc: '3D models, music, sounds, voices, photos and videos, with search and credits.',
                    icon: HardDrive,
                    accent: '#6366F1',
                    onClick: () => onNavigate('cloud-drive'),
                  },
                  {
                    title: 'Connections',
                    desc: 'Claude, YouTube upload and the other parts of the app.',
                    icon: Puzzle,
                    accent: '#14B8A6',
                    onClick: () => onNavigate('plugins-hub'),
                  },
                  {
                    title: 'Auto Beat-Cut Director',
                    desc: 'Jump straight into the Video Editor and slice your primary clip on rhythmic beats.',
                    icon: Scissors,
                    accent: '#FF4D33',
                    onClick: onApplyBeatCutInEditor,
                  },
                  {
                    title: 'Free CapCut SFX & Sound Effects',
                    desc: '24 free Whoosh, Impact, Punch, Comedy, Pop & BGM sounds with live preview & WAV export.',
                    icon: Volume2,
                    accent: '#FF4D33',
                    onClick: () => setSubTab('sfx-library'),
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={card.onClick}
                      className="p-4 rounded-2xl bg-[#13161E] hover:bg-[#191D28] border border-[#232733] hover:border-[#FF4D33]/60 text-left transition-all flex items-start gap-3.5 group"
                    >
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${card.accent}20`, color: card.accent }}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white group-hover:text-[#FF7864] transition-colors">
                          {card.title}
                        </div>
                        <p className="text-xs text-[#8E95A5] mt-1 leading-relaxed">{card.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {subTab === 'sfx-library' && (
          <div className="max-w-6xl mx-auto space-y-4">
            <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-[#FF4D33]" />
                  <span>CapCut Free SFX &amp; Sound Effects Library</span>
                </h2>
                <p className="text-xs text-[#8E95A5] mt-0.5">
                  Preview any sound effect instantly, add straight to your video timeline, save to Drive, or download .WAV
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#8E95A5] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Filter sound effects"
                  value={sfxQuery}
                  onChange={(e) => setSfxQuery(e.target.value)}
                  placeholder="Search whoosh, punch, meme..."
                  className="w-full bg-[#0E1016] border border-[#262A34] focus:border-[#FF4D33] rounded-xl pl-8 pr-3 py-2 text-xs text-white outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {SFX_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSfxCategory(cat.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border shrink-0 ${
                    sfxCategory === cat.id
                      ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                      : 'bg-[#13161E] border-[#262A34] text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {cat.id === 'all' ? `${cat.label} (${SFX_CATALOG.length})` : cat.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SFX_CATALOG.filter((item) => {
                const matchCat = sfxCategory === 'all' || item.category === sfxCategory;
                const q = sfxQuery.trim().toLowerCase();
                return (
                  matchCat &&
                  (!q ||
                    item.name.toLowerCase().includes(q) ||
                    item.category.toLowerCase().includes(q) ||
                    item.description.toLowerCase().includes(q))
                );
              }).map((item) => {
                const isPlaying = playingSfxId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl bg-[#13161E] border border-[#232733] hover:border-[#3A4154] flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setPlayingSfxId(item.id);
                          previewSfxInBrowser(item.id);
                          setTimeout(
                            () => setPlayingSfxId((prev) => (prev === item.id ? null : prev)),
                            950
                          );
                        }}
                        aria-label={`Play ${item.name}`}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          isPlaying
                            ? 'bg-[#FF4D33] text-white'
                            : 'bg-[#1D222E] text-white hover:bg-[#FF4D33]'
                        }`}
                      >
                        <Play className="w-4 h-4 fill-current" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-white truncate">{item.name}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1E222E] text-[#CBD5E1] shrink-0">
                            {item.durationSec}s
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8E95A5] mt-0.5 line-clamp-1">{item.description}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (onAddSfxToTimeline) {
                            onAddSfxToTimeline(item.id);
                          } else {
                            const wav = createSfxWavBlob(item.id);
                            onAddGeneratedAudioToTimeline(
                              wav.blob,
                              wav.objectUrl,
                              `${item.name.replace(/\s+/g, '_')}.wav`,
                              wav.durationSec,
                              wav.waveform
                            );
                          }
                        }}
                        className="py-1.5 px-2 rounded-lg bg-[#FF4D33] hover:bg-[#FF624A] text-white text-[11px] font-bold flex items-center justify-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Timeline</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const wav = createSfxWavBlob(item.id);
                          onSaveAudioToDrive(wav.blob, `${item.name.replace(/\s+/g, '_')}.wav`);
                        }}
                        className="py-1.5 px-2 rounded-lg bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <HardDrive className="w-3 h-3 text-[#38BDF8]" />
                        <span>Drive</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const wav = createSfxWavBlob(item.id);
                          const a = document.createElement('a');
                          a.href = wav.objectUrl;
                          a.download = `${item.name.replace(/\s+/g, '_')}.wav`;
                          a.click();
                        }}
                        className="py-1.5 px-2 rounded-lg bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <Download className="w-3 h-3 text-[#10B981]" />
                        <span>.WAV</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {subTab === 'video-analyzer' && (
          <div className="max-w-5xl mx-auto space-y-5">
            <div className="p-4 sm:p-5 rounded-2xl bg-[#13161E] border border-[#232733] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#FF4D33]" />
                  <span>Video Analyzer Engine</span>
                </h2>
                <p className="text-xs text-[#8E95A5] mt-0.5">
                  Analyze your active project timeline or inspect any local MP4/WebM footage
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setAnalysisReport(analyzeProjectTimeline(activeProject))}
                  className="px-3.5 py-2 rounded-xl bg-[#1C202B] hover:bg-[#252A38] border border-[#2E3444] text-xs font-semibold text-white"
                >
                  Analyze Active Project
                </button>
                <button
                  type="button"
                  onClick={() => videoFileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isAnalyzing ? 'Analyzing...' : 'Upload Video to Analyze'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733]">
                <div className="text-[11px] text-[#8E95A5]">Source</div>
                <div className="text-sm font-bold text-white truncate mt-1">
                  {analysisReport.sourceName}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733]">
                <div className="text-[11px] text-[#8E95A5]">Resolution / FPS</div>
                <div className="text-sm font-bold text-white mt-1">
                  {analysisReport.resolution} · {analysisReport.fps}fps
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733]">
                <div className="text-[11px] text-[#8E95A5]">Pacing Profile</div>
                <div className="text-sm font-bold text-[#FF4D33] mt-1">
                  {analysisReport.pacingLabel}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733]">
                <div className="text-[11px] text-[#8E95A5]">Duration / Shots</div>
                <div className="text-sm font-bold text-white mt-1">
                  {analysisReport.durationSec}s · {analysisReport.clipCount} clips
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733] space-y-4">
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-white">Luminance / Exposure Balance</span>
                    <span className="font-mono text-[#FF4D33]">{analysisReport.brightnessScore}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#1E222D] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#FF4D33] to-[#F59E0B] rounded-full"
                      style={{ width: `${analysisReport.brightnessScore}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-white mb-2">Dominant Color Palette</div>
                  <div className="flex items-center gap-2">
                    {analysisReport.dominantPalette.map((hex, i) => (
                      <div key={`${hex}-${i}`} className="flex-1">
                        <div
                          className="h-10 rounded-lg border border-white/10"
                          style={{ backgroundColor: hex }}
                        />
                        <div className="text-[10px] font-mono text-[#8E95A5] text-center mt-1">
                          {hex}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-white mb-2">Detected Beat Markers</div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysisReport.detectedBeats.map((b) => (
                      <span
                        key={b}
                        className="px-2.5 py-1 rounded-lg bg-[#1C202B] border border-[#2E3444] font-mono text-[11px] text-[#E2E8F0]"
                      >
                        {b.toFixed(1)}s
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#13161E] border border-[#232733] flex flex-col justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-white mb-2.5">
                    Director Recommendations
                  </div>
                  <ul className="space-y-2">
                    {analysisReport.recommendations.map((rec, idx) => (
                      <li
                        key={idx}
                        className="p-2.5 rounded-xl bg-[#1A1E29] border border-[#282D3B] text-xs text-[#CBD5E1]"
                      >
                        {rec}
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={onApplyBeatCutInEditor}
                  className="w-full py-2.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center justify-center gap-2"
                >
                  <Scissors className="w-4 h-4" />
                  <span>Apply Auto Beat-Cut in Video Editor</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {subTab === 'photo-gen' && (
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-[#13161E] border border-[#232733] space-y-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-[#FF4D33]" />
                  <span>Studio Photo Generator</span>
                </h2>
                <p className="text-xs text-[#8E95A5] mt-0.5">
                  Create stylized backdrops, covers &amp; posters with live preview
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                  Scene Title / Prompt Overlay
                </label>
                <input
                  type="text"
                  value={photoPrompt}
                  onChange={(e) => setPhotoPrompt(e.target.value)}
                  placeholder="Enter scene headline or leave blank..."
                  className="w-full bg-[#0E1016] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
                />
              </div>

              <div>
                <div className="text-xs font-semibold text-[#CBD5E1] mb-2">Visual Style</div>
                <div className="grid grid-cols-2 gap-2">
                  {PHOTO_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setPhotoStyle(st.id)}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        photoStyle === st.id
                          ? 'bg-[#FF4D33]/15 border-[#FF4D33] text-white'
                          : 'bg-[#191D26] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      <div className="h-6 rounded-md mb-1.5" style={{ background: st.swatch }} />
                      <div className="text-[11px] font-semibold truncate">{st.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-[#CBD5E1] mb-2">Aspect Ratio</div>
                <div className="grid grid-cols-4 gap-2">
                  {(['16:9', '9:16', '1:1', '2.39:1'] as AspectRatioOption[]).map((asp) => (
                    <button
                      key={asp}
                      type="button"
                      onClick={() => setPhotoAspect(asp)}
                      className={`py-2 rounded-xl text-xs font-semibold border ${
                        photoAspect === asp
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#191D26] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      {asp}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleGeneratePhoto}
                className="w-full py-2.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,77,51,0.3)]"
              >
                <Sparkles className="w-4 h-4" />
                <span>Generate New Photo</span>
              </button>
            </div>

            <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-[#13161E] border border-[#232733] flex flex-col justify-between gap-4">
              <div className="flex-1 min-h-[240px] rounded-xl bg-[#07080C] border border-[#222631] flex items-center justify-center p-3 overflow-hidden">
                <img
                  src={generatedPhotoUrl}
                  alt="Generated Studio Artwork"
                  className="max-w-full max-h-[380px] rounded-lg object-contain shadow-xl"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenPhotoInEditor(generatedPhotoUrl)}
                  className="py-2.5 px-3 rounded-xl bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Edit Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddPhotoToVideo(generatedPhotoUrl, photoPrompt || 'Generated_Photo')}
                  className="py-2.5 px-3 rounded-xl bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                >
                  <Layers className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span>Add to Video</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSavePhotoToDrive(
                      generatedPhotoUrl,
                      `${(photoPrompt || 'Venoxal_Photo').replace(/\s+/g, '_')}.png`
                    )
                  }
                  className="py-2.5 px-3 rounded-xl bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                >
                  <HardDrive className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Save to Drive</span>
                </button>
                <a
                  href={generatedPhotoUrl}
                  download={`${(photoPrompt || 'Venoxal_Photo').replace(/\s+/g, '_')}.png`}
                  className="py-2.5 px-3 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              </div>
            </div>
          </div>
        )}

        {subTab === 'audio-gen' && (
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="p-4 sm:p-5 rounded-2xl bg-[#13161E] border border-[#232733] space-y-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <AudioLines className="w-4 h-4 text-[#FF4D33]" />
                  <span>Procedural Audio &amp; WAV Track Generator</span>
                </h2>
                <p className="text-xs text-[#8E95A5] mt-0.5">
                  Synthesize real 16-bit WAV audio tracks directly in-browser for your timeline or Drive
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {AUDIO_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setAudioStyle(st.id)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      audioStyle === st.id
                        ? 'bg-[#FF4D33]/15 border-[#FF4D33] text-white'
                        : 'bg-[#191D26] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4556]'
                    }`}
                  >
                    <div className="text-xs font-bold text-white">{st.label}</div>
                    <div className="text-[11px] text-[#8E95A5] mt-0.5">{st.desc}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Tempo (BPM)</span>
                    <span className="font-mono text-white">{audioBpm} BPM</span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={160}
                    value={audioBpm}
                    onChange={(e) => setAudioBpm(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#CBD5E1]">Track Duration</span>
                    <span className="font-mono text-white">{audioDuration}s</span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={16}
                    value={audioDuration}
                    onChange={(e) => setAudioDuration(Number(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleGenerateAudio}
                className="w-full py-2.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,77,51,0.3)]"
              >
                <AudioLines className="w-4 h-4" />
                <span>Generate WAV Audio Track</span>
              </button>
            </div>

            {generatedAudio && (
              <div
                data-testid="generated-audio-card"
                className="p-4 sm:p-5 rounded-2xl bg-[#13161E] border border-[#FF4D33]/40 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{generatedAudio.name}</div>
                    <div className="text-[11px] text-[#8E95A5]">
                      16-bit PCM WAV · {generatedAudio.duration}s · Ready for Timeline
                    </div>
                  </div>
                </div>

                {/* Live Visual Waveform */}
                <div className="h-16 px-2 rounded-xl bg-[#0B0D12] border border-[#222631] flex items-center gap-[2px]">
                  {generatedAudio.waveform.map((amp, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-full bg-gradient-to-t from-[#FF4D33] to-[#FF8B5E]"
                      style={{ height: `${Math.round(amp * 88)}%` }}
                    />
                  ))}
                </div>

                <audio controls src={generatedAudio.objectUrl} className="w-full h-10" />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onAddGeneratedAudioToTimeline(
                        generatedAudio.blob,
                        generatedAudio.objectUrl,
                        generatedAudio.name,
                        generatedAudio.duration,
                        generatedAudio.waveform
                      )
                    }
                    className="py-2.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center justify-center gap-1.5"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>Add to Video Timeline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveAudioToDrive(generatedAudio.blob, generatedAudio.name)}
                    className="py-2.5 rounded-xl bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                  >
                    <HardDrive className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Save WAV to Drive</span>
                  </button>
                  <a
                    href={generatedAudio.objectUrl}
                    download={generatedAudio.name}
                    className="py-2.5 rounded-xl bg-[#1B1F2B] hover:bg-[#242A3A] border border-[#2C3242] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>Download .WAV</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
        {subTab === 'geography-audit' && (
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-[#13161E] border border-[#232733] space-y-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#FF4D33]" />
                  <span>Claim-to-Map Auditor</span>
                </h2>
                <p className="text-xs text-[#8E95A5] mt-0.5">
                  Check cited claims, data years and map-place timing against the active project.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={checkCurrentMapProject}
                  onChange={(event) => setCheckCurrentMapProject(event.target.checked)}
                  className="accent-[#FF4D33]"
                />
                Include visible map scenes from the active project
              </label>
              <div>
                <label htmlFor="geography-claims-json" className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                  Claims JSON
                </label>
                <textarea
                  id="geography-claims-json"
                  value={geographyJson}
                  onChange={(event) => setGeographyJson(event.target.value)}
                  rows={18}
                  spellCheck={false}
                  className="w-full resize-y rounded-xl border border-[#262A34] bg-[#0B0D12] p-3 font-mono text-[11px] leading-relaxed text-[#D7DFEA] outline-none focus:border-[#FF4D33]"
                />
              </div>
              <button
                type="button"
                disabled={isAuditingGeography}
                onClick={async () => {
                  setGeographyError('');
                  setGeographyReport(null);
                  setIsAuditingGeography(true);
                  try {
                    const claims = JSON.parse(geographyJson) as GeographyClaim[];
                    if (!Array.isArray(claims)) throw new Error('Claims JSON must be an array.');
                    setAuditedClaims(claims);
                    setGeographyReport(await runGeographyAudit(claims, activeProject, checkCurrentMapProject));
                  } catch (error) {
                    setGeographyError(error instanceof Error ? error.message : String(error));
                  } finally {
                    setIsAuditingGeography(false);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] disabled:opacity-60 text-xs font-bold text-white"
              >
                {isAuditingGeography ? 'Running audit...' : 'Run claim-to-map audit'}
              </button>
              {geographyError && (
                <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  {geographyError}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 space-y-4">
              {!geographyReport && (
                <div className="h-full min-h-72 rounded-2xl border border-dashed border-[#303645] bg-[#0C0E14] p-6 flex items-center justify-center text-center">
                  <p className="max-w-sm text-xs leading-relaxed text-[#8E95A5]">
                    Paste research-backed claim details, then run the audit. It reports missing evidence and map timing gaps; it does not independently verify facts.
                  </p>
                </div>
              )}
              {geographyReport && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      ['Claims', geographyReport.summary.claims],
                      ['Cited', geographyReport.summary.citedClaims],
                      ['Map matched', geographyReport.summary.mapMatchedClaims],
                      ['Needs attention', geographyReport.summary.needsAttention],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="rounded-xl border border-[#262A34] bg-[#13161E] p-3">
                        <div className="text-lg font-bold text-white">{value}</div>
                        <div className="text-[10px] uppercase tracking-wider text-[#8E95A5]">{label}</div>
                      </div>
                    ))}
                  </div>

                  {geographyReport.projectSceneCheck.enabled && (
                    <div className="rounded-xl border border-[#26344A] bg-[#101722] p-3 text-xs text-[#CBD5E1]">
                      Active project map scenes included: <strong className="text-white">{geographyReport.projectSceneCheck.mapScenesIncluded}</strong>
                    </div>
                  )}

                  <div className="rounded-2xl border border-[#232733] bg-[#13161E] overflow-hidden">
                    <div className="border-b border-[#232733] px-4 py-3 text-sm font-bold">Audit issues</div>
                    {geographyReport.issues.length === 0 ? (
                      <div className="p-4 text-xs text-emerald-300">No issues found in the supplied claims and project scenes.</div>
                    ) : (
                      <ul className="divide-y divide-[#232733]">
                        {geographyReport.issues.map((issue, index) => (
                          <li key={`${issue.claimId}-${issue.code}-${index}`} className="p-4">
                            <div className="flex items-center gap-2">
                              <span className={`text-[10px] font-bold uppercase ${issue.severity === 'needs_attention' ? 'text-[#FF7864]' : 'text-amber-300'}`}>
                                {issue.severity.replace('_', ' ')}
                              </span>
                              <span className="text-[11px] text-[#8E95A5]">{issue.claimId}</span>
                            </div>
                            <p className="mt-1 text-xs text-white">{issue.message}</p>
                            <p className="mt-1 text-[11px] leading-relaxed text-[#A6AEBF]">{issue.suggestedFix}</p>
                            {issue.code === 'map_target_not_visible' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const claim = auditedClaims.find((item) => item.id === issue.claimId);
                                  if (claim) onAddGeographyMapFix(claim);
                                }}
                                className="mt-3 min-h-10 rounded-lg border border-[#31516A] bg-[#112634] px-3 text-[11px] font-semibold text-[#8BE0F6] hover:bg-[#17374A]"
                              >
                                Add suggested map scene at {auditedClaims.find((item) => item.id === issue.claimId)?.startSec ?? '?'}s
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {geographyReport.citations.length > 0 && (
                    <div className="rounded-2xl border border-[#232733] bg-[#13161E] overflow-hidden">
                      <div className="border-b border-[#232733] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold">Citations</div>
                          <p className="mt-0.5 text-[10px] text-[#8E95A5]">Numbered source sheet with claim links and supplied evidence.</p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void copyCitationList()}
                            className="min-h-10 rounded-lg border border-[#31516A] bg-[#112634] px-3 text-[11px] font-semibold text-[#8BE0F6] hover:bg-[#17374A]"
                          >
                            Copy sources
                          </button>
                          <button
                            type="button"
                            onClick={downloadCitationList}
                            className="min-h-10 rounded-lg bg-[#FF4D33] px-3 text-[11px] font-semibold text-white hover:bg-[#FF624A]"
                          >
                            Download .md
                          </button>
                        </div>
                      </div>
                      <ul className="divide-y divide-[#232733]">
                        {geographyReport.citations.map((citation, index) => (
                          <li key={`${citation.claimId}-${index}`} className="p-4">
                            <p className="text-xs font-semibold text-white">{citation.title} · {citation.publisher}</p>
                            <a href={citation.url} target="_blank" rel="noreferrer" className="mt-1 block truncate text-[11px] text-[#8BE0F6]">{citation.url}</a>
                            {citation.evidence && <p className="mt-2 text-[11px] text-[#A6AEBF]">{citation.evidence}</p>}
                          </li>
                        ))}
                      </ul>
                      {citationExportStatus && (
                        <p role="status" aria-live="polite" className="border-t border-[#232733] px-4 py-2 text-[11px] text-[#8BE0F6]">
                          {citationExportStatus}
                        </p>
                      )}
                    </div>
                  )}

                  <p className="text-[10px] leading-relaxed text-[#7F8898]">{geographyReport.limitation}</p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
