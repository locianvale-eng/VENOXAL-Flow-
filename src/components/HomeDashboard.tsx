import React, { useMemo, useState } from 'react';
import {
  Bell,
  Box,
  Captions,
  Clock,
  Copy,
  Eraser,
  Film,
  HardDrive,
  Hexagon,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  ListFilter,
  Moon,
  Palette,
  Play,
  Plus,
  Puzzle,
  Scissors,
  Search,
  Sparkles,
  Sun,
  Trash2,
  User,
  Volume2,
  Wand2,
  X,
  Sliders,
  Type,
  Layers,
  List,
  Share2,
  FolderOpen,
} from 'lucide-react';
import type {
  AppView,
  AspectRatioOption,
  DriveFileRecord,
  FrameRateOption,
  PluginItem,
  ProjectCategory,
  StudioProject,
} from '../types/studio';
import type { ToolsSubTab } from './ToolsHubView';
import type { PhotoEditorTab } from './PhotoEditorView';
import { SFX_CATALOG, previewSfxInBrowser } from '../engine/sfxLibrary';
import { BLENDER_CATALOG } from '../engine/blenderMeshes';

interface HomeDashboardProps {
  homeTheme: 'light' | 'dark';
  onToggleHomeTheme: () => void;
  projects: StudioProject[];
  driveFiles: DriveFileRecord[];
  plugins: PluginItem[];
  onOpenProject: (projectId: string, preferredView?: AppView) => void;
  onCreateProject: (opts: {
    title: string;
    category: ProjectCategory;
    aspectRatio: AspectRatioOption;
    frameRate: FrameRateOption;
  }) => void;
  onDuplicateProject: (projectId: string) => void;
  onShareProject: (projectId: string) => void;
  onOpenProjectFile: (file: File) => void;
  onDeleteProject: (projectId: string) => void;
  onNavigate: (view: AppView, toolsTab?: ToolsSubTab) => void;
  onOpenPhotoTool: (tab: PhotoEditorTab) => void;
  onRunAutoCut: () => void;
  onRunAutoCaptions: () => void;
  onAddSfxToTimeline: (sfxId: string) => void;
  onSpawnDrive3DAsset: (file: DriveFileRecord) => void;
  onOpenPremiereWorkspace: (workspace: 'editing' | 'color' | 'audio' | 'graphics' | 'blender') => void;
}

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function getProjectPreviewGradient(project: StudioProject): string {
  if (project.category === '3d') {
    return 'linear-gradient(135deg, #101929 0%, #1F3B4D 45%, #F472B6 100%)';
  }
  if (project.activeFilterPreset === 'cyberpunk') {
    return 'linear-gradient(135deg, #0D0724 0%, #6D28D9 48%, #FF2E93 100%)';
  }
  if (project.activeFilterPreset === 'noir') {
    return 'linear-gradient(135deg, #0E1015 0%, #334155 100%)';
  }
  return 'linear-gradient(135deg, #2B1D2D 0%, #C84B31 52%, #F59E0B 100%)';
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  homeTheme,
  onToggleHomeTheme,
  projects,
  driveFiles,
  plugins,
  onOpenProject,
  onCreateProject,
  onDuplicateProject,
  onShareProject,
  onOpenProjectFile,
  onDeleteProject,
  onNavigate,
  onOpenPhotoTool,
  onRunAutoCut,
  onRunAutoCaptions,
  onAddSfxToTimeline,
  onSpawnDrive3DAsset,
  onOpenPremiereWorkspace,
}) => {
  const isLight = homeTheme === 'light';
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<'all' | 'video' | '3d'>('all');
  const [projectViewMode, setProjectViewMode] = useState<'grid' | 'list'>('grid');
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [activePopover, setActivePopover] = useState<'profile' | 'notifications' | 'settings' | null>(null);

  // New project form
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ProjectCategory>('video');
  const [newAspect, setNewAspect] = useState<AspectRatioOption>('16:9');
  const [newFps, setNewFps] = useState<FrameRateOption>(24);

  // Exact CapCut 8-tile quick tool grid — every single button opens a real working free tool
  const capcutGridTools = useMemo(
    () => [
      {
        id: 'autocut',
        label: 'AutoCut',
        desc: 'Beat-sync automatic video cut',
        icon: Sparkles,
        onClick: onRunAutoCut,
      },
      {
        id: 'retouch',
        label: 'Retouch',
        desc: 'Skin smooth & portrait glow',
        icon: Wand2,
        onClick: () => onOpenPhotoTool('retouch'),
      },
      {
        id: 'autocaptions',
        label: 'Auto captions',
        desc: 'Timed video subtitles generator',
        icon: Captions,
        onClick: onRunAutoCaptions,
      },
      {
        id: 'photoeditor',
        label: 'Photo editor',
        desc: 'Filters, adjust, crop & draw',
        icon: ImageIcon,
        onClick: () => onOpenPhotoTool('filters'),
      },
      {
        id: 'covermaker',
        label: 'Cover maker',
        desc: 'YouTube & Reels thumbnail studio',
        icon: LayoutTemplate,
        onClick: () => onOpenPhotoTool('cover'),
      },
      {
        id: 'blender3d',
        label: 'Blender 3D',
        desc: 'Characters, clothing & 3D design',
        icon: Box,
        onClick: () => onNavigate('blender-3d'),
      },
      {
        id: 'removebg',
        label: 'Remove background',
        desc: 'Cut out backdrop & transparent PNG',
        icon: Eraser,
        onClick: () => onOpenPhotoTool('bg-remove'),
      },
      {
        id: 'alltools',
        label: 'All tools',
        desc: '24 Free SFX, Analyzer & Generators',
        icon: LayoutGrid,
        onClick: () => onNavigate('tools-hub', 'sfx-library'),
      },
    ],
    [onRunAutoCut, onOpenPhotoTool, onRunAutoCaptions, onNavigate]
  );

  // Unified Global Search across Projects, Tools, 24 Free SFX, 3D Characters/Clothing, Plugins & Drive
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;

    const matchedProjects = projects.filter((p) => p.title.toLowerCase().includes(q));
    const matchedTools = capcutGridTools.filter(
      (t) => t.label.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q)
    );
    const matchedSfx = SFX_CATALOG.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    ).slice(0, 6);
    const matched3D = BLENDER_CATALOG.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.desc.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
    ).slice(0, 4);
    const matchedPlugins = plugins.filter(
      (pl) => pl.name.toLowerCase().includes(q) || pl.description.toLowerCase().includes(q)
    );
    const matchedDrive = driveFiles.filter(
      (f) => f.name.toLowerCase().includes(q) || (f.formatTag || '').toLowerCase().includes(q)
    );

    return {
      total:
        matchedProjects.length +
        matchedTools.length +
        matchedSfx.length +
        matched3D.length +
        matchedPlugins.length +
        matchedDrive.length,
      matchedProjects,
      matchedTools,
      matchedSfx,
      matched3D,
      matchedPlugins,
      matchedDrive,
    };
  }, [searchQuery, projects, capcutGridTools, plugins, driveFiles]);

  const filteredProjects = useMemo(() => {
    if (projectFilter === 'all') return projects;
    return projects.filter((p) => (p.category || 'video') === projectFilter);
  }, [projects, projectFilter]);

  const handleSubmitNewProject = (e: React.FormEvent) => {
    e.preventDefault();
    const title =
      newTitle.trim() ||
      (newCategory === '3d'
        ? `Blender_Scene_${projects.length + 1}`
        : newCategory === 'photo'
          ? `Photo_Studio_${projects.length + 1}`
          : `Project_${String(projects.length + 1).padStart(2, '0')}`);

    onCreateProject({
      title,
      category: newCategory,
      aspectRatio: newAspect,
      frameRate: newFps,
    });
    setNewTitle('');
    setShowNewModal(false);
  };

  const bgMain = isLight ? 'bg-white text-[#111318]' : 'bg-[#090A0E] text-white';
  const tileBg = isLight
    ? 'bg-[#F4F5F7] hover:bg-[#EAECEF] text-[#111318]'
    : 'bg-[#151822] hover:bg-[#1E2331] text-white border border-[#232836]';
  const cardSurface = isLight
    ? 'bg-[#F7F8FA] border-[#E6E9EF] text-[#111318]'
    : 'bg-[#13161E] border-[#232835] text-white';
  const mutedText = isLight ? 'text-[#64748B]' : 'text-[#8E95A5]';

  return (
    <div
      data-testid="home-dashboard"
      className={`flex-1 min-h-0 overflow-y-auto studio-scroll ${bgMain} transition-colors`}
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-10 space-y-5">
        {/* CapCut-Style Top Bar: Profile (Left) · Search, Notification Bell, Settings Hexagon (Right) */}
        <header className="flex items-center justify-between gap-3 relative">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Studio profile and storage"
              onClick={() => setActivePopover((p) => (p === 'profile' ? null : 'profile'))}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                isLight ? 'hover:bg-[#F3F5F7] text-[#111318]' : 'hover:bg-[#181C26] text-white'
              }`}
            >
              <User className="w-[22px] h-[22px] stroke-[2]" />
            </button>
            <div className="hidden sm:block">
              <h1 className="text-base font-extrabold tracking-tight leading-none">
                Venoxal Flow
              </h1>
              <span className={`text-[11px] font-medium ${mutedText}`}>
                All Tools 100% Free · Mobile &amp; Desktop
              </span>
            </div>
          </div>

          {/* Desktop inline search + Right CapCut action icons */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="hidden md:block relative w-64 lg:w-72">
              <Search
                className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`}
              />
              <input
                type="text"
                aria-label="Global Studio Search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects, SFX, 3D clothes..."
                className={`w-full rounded-full pl-9 pr-8 py-2 text-xs outline-none border transition-colors ${
                  isLight
                    ? 'bg-[#F4F5F7] border-[#E5E8EE] focus:border-[#0EA5E9] text-[#111318] placeholder-[#7B8494]'
                    : 'bg-[#13161E] border-[#252A36] focus:border-[#FF4D33] text-white placeholder-[#64748B]'
                }`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${mutedText}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* 1-Tap CapCut Light / Premiere Pro Dark Mode Toggle */}
            <button
              type="button"
              onClick={onToggleHomeTheme}
              aria-label={isLight ? 'Switch to Premiere Pro Dark Mode' : 'Switch to CapCut Light Mode'}
              title={isLight ? 'Switch to Premiere Pro Dark' : 'Switch to CapCut Light'}
              className={`h-8 px-2.5 rounded-full text-[11px] font-bold border flex items-center gap-1.5 transition-colors shrink-0 ${
                isLight
                  ? 'bg-[#F4F5F7] border-[#E5E8EE] text-[#111318] hover:bg-[#EAECEF]'
                  : 'bg-[#171A24] border-[#2A3040] text-white hover:bg-[#222838]'
              }`}
            >
              {isLight ? (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#7C3AED]" />
                  <span className="hidden sm:inline">Premiere Dark</span>
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span className="hidden sm:inline">CapCut Light</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-label="Search studio tools and projects"
              onClick={() => setSearchOpen((v) => !v)}
              className={`md:hidden w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                isLight ? 'hover:bg-[#F3F5F7] text-[#111318]' : 'hover:bg-[#181C26] text-white'
              }`}
            >
              <Search className="w-[21px] h-[21px] stroke-[2]" />
            </button>

            <button
              type="button"
              aria-label="Studio notifications and activity"
              onClick={() =>
                setActivePopover((p) => (p === 'notifications' ? null : 'notifications'))
              }
              className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                isLight ? 'hover:bg-[#F3F5F7] text-[#111318]' : 'hover:bg-[#181C26] text-white'
              }`}
            >
              <Bell className="w-[21px] h-[21px] stroke-[2]" />
              <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-[#FF4D33]" />
            </button>

            <button
              type="button"
              aria-label="Studio settings and theme"
              onClick={() => setActivePopover((p) => (p === 'settings' ? null : 'settings'))}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                isLight ? 'hover:bg-[#F3F5F7] text-[#111318]' : 'hover:bg-[#181C26] text-white'
              }`}
            >
              <Hexagon className="w-[21px] h-[21px] stroke-[2]" />
            </button>
          </div>

          {/* Wired Top-Bar Popovers (Profile / Notifications / Settings) */}
          {activePopover && (
            <div
              className={`absolute top-12 right-0 z-40 w-72 rounded-2xl border p-4 shadow-2xl space-y-3 ${
                isLight
                  ? 'bg-white border-[#E2E6EE] text-[#111318]'
                  : 'bg-[#141721] border-[#282E3D] text-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider">
                  {activePopover === 'profile'
                    ? 'Creator Profile'
                    : activePopover === 'notifications'
                      ? 'Studio Activity'
                      : 'Studio Settings'}
                </span>
                <button
                  type="button"
                  aria-label="Close popover"
                  onClick={() => setActivePopover(null)}
                  className={`p-1 rounded-lg ${mutedText}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activePopover === 'profile' && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#8FE4F9] to-[#38BDF8] text-[#0B1220] font-extrabold flex items-center justify-center">
                      VF
                    </div>
                    <div>
                      <div className="font-bold">Venoxal Creator</div>
                      <div className={mutedText}>Free Unlimited Pro Suite</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className={`p-2 rounded-xl border text-center ${cardSurface}`}>
                      <div className="font-extrabold text-sm">{projects.length}</div>
                      <div className={`text-[10px] ${mutedText}`}>Projects</div>
                    </div>
                    <div className={`p-2 rounded-xl border text-center ${cardSurface}`}>
                      <div className="font-extrabold text-sm">{driveFiles.length}</div>
                      <div className={`text-[10px] ${mutedText}`}>Drive</div>
                    </div>
                    <div className={`p-2 rounded-xl border text-center ${cardSurface}`}>
                      <div className="font-extrabold text-sm">{SFX_CATALOG.length}</div>
                      <div className={`text-[10px] ${mutedText}`}>Free SFX</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null);
                      onNavigate('cloud-drive');
                    }}
                    className="w-full py-2 rounded-xl bg-[#111318] text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>Open Cloud Drive Vault</span>
                  </button>
                </div>
              )}

              {activePopover === 'notifications' && (
                <div className="space-y-2 text-xs">
                  <div className={`p-2.5 rounded-xl border ${cardSurface}`}>
                    <div className="font-bold">24 Free CapCut SFX Ready</div>
                    <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                      Whoosh, Punch, Pop, Comedy &amp; BGM unlocked in Audio &amp; Tools Hub.
                    </div>
                  </div>
                  <div className={`p-2.5 rounded-xl border ${cardSurface}`}>
                    <div className="font-bold">Blender 3D Characters &amp; Clothing</div>
                    <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                      Spawn Ronin, Avatar, Hoodie, Armor, Dress &amp; export .OBJ free.
                    </div>
                  </div>
                </div>
              )}

              {activePopover === 'settings' && (
                <div className="space-y-2.5 text-xs">
                  <button
                    type="button"
                    onClick={onToggleHomeTheme}
                    className={`w-full p-2.5 rounded-xl border flex items-center justify-between font-semibold ${cardSurface}`}
                  >
                    <span className="flex items-center gap-2">
                      {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-[#F59E0B]" />}
                      <span>Home Appearance</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#FF4D33] text-white text-[10px] font-bold">
                      {isLight ? 'Light' : 'Dark'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null);
                      onNavigate('plugins-hub');
                    }}
                    className={`w-full p-2.5 rounded-xl border flex items-center justify-between font-semibold ${cardSurface}`}
                  >
                    <span className="flex items-center gap-2">
                      <Puzzle className="w-4 h-4 text-[#14B8A6]" />
                      <span>Plugins &amp; App Connectors</span>
                    </span>
                    <span className={mutedText}>{plugins.filter((p) => p.enabled).length} on</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </header>

        {/* Mobile Expandable Search Bar */}
        {searchOpen && (
          <div className="md:hidden relative">
            <Search
              className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`}
            />
            <input
              type="text"
              aria-label="Global Studio Search Mobile"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects, SFX, 3D characters, tools..."
              autoFocus
              className={`w-full rounded-2xl pl-10 pr-9 py-2.5 text-xs outline-none border ${
                isLight
                  ? 'bg-[#F4F5F7] border-[#DCE1EA] text-[#111318]'
                  : 'bg-[#13161E] border-[#252A36] text-white'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear mobile search"
                className={`absolute right-3 top-1/2 -translate-y-1/2 ${mutedText}`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Live Unified Search Results */}
        {searchResults && (
          <div
            data-testid="home-search-results"
            className={`p-4 rounded-2xl border space-y-3 ${cardSurface}`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold">Search Results ({searchResults.total})</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[#FF4D33] font-semibold hover:underline"
              >
                Close
              </button>
            </div>
            {searchResults.total === 0 ? (
              <p className={`text-xs ${mutedText}`}>
                No projects, SFX, 3D assets, or tools matched &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {searchResults.matchedProjects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenProject(p.id)}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 ${tileBg}`}
                  >
                    <Film className="w-4 h-4 text-[#FF4D33] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{p.title}</div>
                      <div className={`text-[10px] ${mutedText}`}>Project · {p.exportSettings.resolution}</div>
                    </div>
                  </button>
                ))}
                {searchResults.matchedTools.map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={t.onClick}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 ${tileBg}`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{t.label}</div>
                        <div className={`text-[10px] truncate ${mutedText}`}>{t.desc}</div>
                      </div>
                    </button>
                  );
                })}
                {searchResults.matchedSfx.map((sfx) => (
                  <div
                    key={sfx.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${tileBg}`}
                  >
                    <button
                      type="button"
                      onClick={() => previewSfxInBrowser(sfx.id)}
                      className="flex items-center gap-2 min-w-0 text-left flex-1"
                    >
                      <Volume2 className="w-4 h-4 text-[#FF4D33] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{sfx.name}</div>
                        <div className={`text-[10px] ${mutedText}`}>Free SFX · {sfx.durationSec}s</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddSfxToTimeline(sfx.id)}
                      className="px-2 py-1 rounded-lg bg-[#FF4D33] text-white text-[10px] font-bold shrink-0"
                    >
                      + Add
                    </button>
                  </div>
                ))}
                {searchResults.matched3D.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => onNavigate('blender-3d')}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 ${tileBg}`}
                  >
                    <Box className="w-4 h-4 text-[#A855F7] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{item.name}</div>
                      <div className={`text-[10px] truncate ${mutedText}`}>Blender 3D · {item.category}</div>
                    </div>
                  </button>
                ))}
                {searchResults.matchedDrive.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() =>
                      f.category === '3d-model' ? onSpawnDrive3DAsset(f) : onNavigate('cloud-drive')
                    }
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 ${tileBg}`}
                  >
                    <HardDrive className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{f.name}</div>
                      <div className={`text-[10px] ${mutedText}`}>Cloud Drive</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* EXACT CAPCUT HERO 2-CARD SPLIT: Luminous Sky-Blue/Aqua Gradient Cards */}
        <section className="grid grid-cols-12 gap-3 sm:gap-4">
          {/* Left Hero Card (~62%): New video */}
          <button
            type="button"
            data-testid="new-project-hero-btn"
            onClick={() => setShowNewModal(true)}
            className="col-span-7 relative overflow-hidden rounded-[22px] min-h-[146px] sm:min-h-[172px] p-5 flex flex-col items-center justify-center gap-2.5 text-[#0D1117] transition-transform active:scale-[0.985] hover:brightness-[0.98] shadow-[0_8px_28px_rgba(116,214,247,0.35)]"
            style={{
              background:
                'linear-gradient(150deg, #CCF5FD 0%, #98E7FB 50%, #71D4F7 100%)',
            }}
          >
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[10px] bg-[#0D1117] text-[#98E7FB] flex items-center justify-center shadow-sm">
              <Plus className="w-6 h-6 sm:w-7 sm:h-7 stroke-[3]" />
            </div>
            <span className="text-[17px] sm:text-[21px] font-bold tracking-tight text-[#0D1117]">
              New video
            </span>
          </button>

          {/* Right Hero Card (~38%): Edit photo with crisp white badge */}
          <button
            type="button"
            data-testid="edit-photo-hero-btn"
            onClick={() => onOpenPhotoTool('filters')}
            className="col-span-5 relative overflow-hidden rounded-[22px] min-h-[146px] sm:min-h-[172px] p-4 flex flex-col items-center justify-center gap-2.5 text-[#0D1117] transition-transform active:scale-[0.985] hover:brightness-[0.98] shadow-[0_8px_28px_rgba(116,214,247,0.35)]"
            style={{
              background:
                'linear-gradient(155deg, #C7F3FD 0%, #91E4FA 52%, #6ED2F7 100%)',
            }}
          >
            <span className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-white/95 text-[#0D1117] text-[10px] sm:text-[11px] font-bold shadow-xs">
              Free Pro
            </span>
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[10px] bg-[#0D1117] text-[#91E4FA] flex items-center justify-center shadow-sm mt-2">
              <ImageIcon className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.3]" />
            </div>
            <span className="text-[16px] sm:text-[19px] font-bold tracking-tight text-[#0D1117]">
              Edit photo
            </span>
          </button>
        </section>

        {/* EXACT CAPCUT 8-TILE QUICK TOOLS GRID (4 columns × 2 rows) */}
        <section aria-label="Quick studio tools" className="grid grid-cols-4 gap-2.5 sm:gap-3.5 pt-1">
          {capcutGridTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.onClick}
                className="flex flex-col items-center gap-1.5 group focus:outline-none"
              >
                <div
                  className={`w-full aspect-[1.08/1] max-h-[82px] sm:max-h-[92px] rounded-[18px] flex items-center justify-center transition-all group-active:scale-95 ${tileBg}`}
                >
                  <Icon className="w-6 h-6 sm:w-7 sm:h-7 stroke-[1.9]" />
                </div>
                <span
                  className={`text-[11.5px] sm:text-[13px] font-semibold text-center leading-tight px-0.5 ${
                    isLight ? 'text-[#15181F]' : 'text-[#E2E8F0]'
                  }`}
                >
                  {tool.label}
                </span>
              </button>
            );
          })}
        </section>

        {/* PREMIERE PRO WORKSPACE & SEQUENCE PRESET BAR (CapCut × Premiere Pro Hybrid) */}
        <section
          aria-label="Premiere Pro Workspaces and Sequence Presets"
          className={`rounded-2xl border p-3 sm:p-3.5 space-y-2.5 ${cardSurface}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-[#1D1B3A] border border-[#6366F1]/40 text-[#A5B4FC] text-[10px] font-extrabold tracking-wide uppercase">
                Pr × CapCut
              </span>
              <span className="text-xs font-bold">Pro Workspaces</span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'editing', label: 'Editing', icon: Film, color: 'text-[#38BDF8]' },
                  { id: 'color', label: 'Color', icon: Sliders, color: 'text-[#F59E0B]' },
                  { id: 'audio', label: 'Audio & SFX', icon: Volume2, color: 'text-[#10B981]' },
                  { id: 'graphics', label: 'Text & Titles', icon: Type, color: 'text-[#FF4D33]' },
                  { id: 'blender', label: '3D Studio', icon: Box, color: 'text-[#A855F7]' },
                ] as const
              ).map((ws) => {
                const WIcon = ws.icon;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => onOpenPremiereWorkspace(ws.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
                      isLight
                        ? 'bg-white hover:bg-[#EFF2F6] border-[#E3E7EE] text-[#111318]'
                        : 'bg-[#191D29] hover:bg-[#23293A] border-[#293042] text-[#E2E8F0]'
                    }`}
                  >
                    <WIcon className={`w-3.5 h-3.5 ${ws.color}`} />
                    <span>{ws.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5 dark:border-white/5">
            <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${mutedText}`}>
              <Layers className="w-3.5 h-3.5" />
              Quick Sequence:
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { label: '16:9 Cinema 4K', ratio: '16:9' as AspectRatioOption, fps: 24 as FrameRateOption },
                  { label: '9:16 Reels 60fps', ratio: '9:16' as AspectRatioOption, fps: 60 as FrameRateOption },
                  { label: '1:1 Square', ratio: '1:1' as AspectRatioOption, fps: 30 as FrameRateOption },
                  { label: '2.39:1 Anamorphic', ratio: '2.39:1' as AspectRatioOption, fps: 24 as FrameRateOption },
                ] as const
              ).map((seq) => (
                <button
                  key={seq.label}
                  type="button"
                  onClick={() =>
                    onCreateProject({
                      title: `Seq_${seq.ratio.replace(':', 'x')}_${projects.length + 1}`,
                      category: 'video',
                      aspectRatio: seq.ratio,
                      frameRate: seq.fps,
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isLight
                      ? 'bg-[#ECEFF4] hover:bg-[#DFE4EC] text-[#1E293B]'
                      : 'bg-[#1B202E] hover:bg-[#262D40] text-[#CBD5E1]'
                  }`}
                >
                  + {seq.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* CAPCUT × PREMIERE PRO BOTTOM PROJECTS SECTION */}
        <section data-testid="home-projects-section" className="pt-2 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[20px] sm:text-[22px] font-extrabold tracking-tight">
                Projects
              </h2>
              <span className={`text-xs font-mono ${mutedText}`}>({filteredProjects.length})</span>
            </div>
            <div className="flex items-center gap-1.5">
              {showFilterBar && (
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'video', label: 'Video' },
                      { id: '3d', label: '3D' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setProjectFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        projectFilter === f.id
                          ? 'bg-[#111318] text-white'
                          : isLight
                            ? 'bg-[#F3F5F7] text-[#475569]'
                            : 'bg-[#181C26] text-[#94A3B8]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Grid (CapCut Cards) / List (Premiere Pro Project Bin) Toggle */}
              <button
                type="button"
                aria-label={projectViewMode === 'grid' ? 'Switch to Premiere Bin List View' : 'Switch to CapCut Grid View'}
                title={projectViewMode === 'grid' ? 'Premiere List View' : 'CapCut Grid View'}
                onClick={() => setProjectViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  isLight ? 'hover:bg-[#F3F5F7] text-[#111318]' : 'hover:bg-[#181C26] text-white'
                }`}
              >
                {projectViewMode === 'grid' ? (
                  <List className="w-5 h-5 stroke-[2]" />
                ) : (
                  <LayoutGrid className="w-5 h-5 stroke-[2]" />
                )}
              </button>

              <label
                title="Open a project file"
                className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                  isLight ? 'hover:bg-[#F3F5F7] text-[#111318]' : 'hover:bg-[#181C26] text-white'
                }`}
              >
                <FolderOpen className="w-5 h-5 stroke-[2]" />
                <input
                  type="file"
                  aria-label="Open a project file"
                  accept=".zip,.json,application/zip,application/json,application/octet-stream"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onOpenProjectFile(file);
                  }}
                />
              </label>

              <button
                type="button"
                aria-label="Filter or manage projects"
                onClick={() => setShowFilterBar((v) => !v)}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  showFilterBar
                    ? isLight
                      ? 'bg-[#EAECEF] text-[#111318]'
                      : 'bg-[#1E2331] text-white'
                    : isLight
                      ? 'hover:bg-[#F3F5F7] text-[#111318]'
                      : 'hover:bg-[#181C26] text-white'
                }`}
              >
                <ListFilter className="w-5 h-5 stroke-[2.1]" />
              </button>
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            /* Exact CapCut Clean Empty-State Video-with-Scissors Illustration */
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <div className="relative w-24 h-16 flex items-center justify-center">
                <div
                  className={`w-20 h-14 rounded-2xl border-[2.5px] flex items-center justify-center ${
                    isLight ? 'border-[#111318]' : 'border-white'
                  }`}
                >
                  <Play
                    className={`w-6 h-6 fill-current ml-0.5 ${
                      isLight ? 'text-[#D0D5DD]' : 'text-[#334155]'
                    }`}
                  />
                </div>
                <div
                  className={`absolute -bottom-1 right-1 w-8 h-8 rounded-full flex items-center justify-center ${
                    isLight ? 'bg-white text-[#111318]' : 'bg-[#090A0E] text-white'
                  }`}
                >
                  <Scissors className="w-6 h-6 stroke-[2.2]" />
                </div>
              </div>
              <p className={`text-sm max-w-[260px] leading-snug ${mutedText}`}>
                Your projects will appear here. Start creating now.
              </p>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="mt-1 px-4 py-2 rounded-full bg-[#111318] text-white text-xs font-bold"
              >
                + New Project
              </button>
            </div>
          ) : projectViewMode === 'list' ? (
            /* Premiere Pro Project Bin List View */
            <div className={`rounded-2xl border overflow-hidden divide-y ${isLight ? 'divide-[#E6E9EF]' : 'divide-[#232835]'} ${cardSurface}`}>
              {filteredProjects.map((proj) => {
                const is3D = proj.category === '3d';
                const clipCount = proj.tracks.reduce((sum, t) => sum + t.clips.length, 0);
                return (
                  <div
                    key={proj.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-black/5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id, is3D ? 'blender-3d' : 'video-editor')}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div
                        className="w-14 h-9 rounded-lg shrink-0 flex items-center justify-center text-white shadow-xs"
                        style={{ background: getProjectPreviewGradient(proj) }}
                      >
                        {is3D ? <Box className="w-4 h-4" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-bold truncate">{proj.title}</div>
                        <div className={`text-[11px] font-mono flex items-center gap-2 ${mutedText}`}>
                          <span>{proj.exportSettings.resolution}</span>
                          <span>·</span>
                          <span>{proj.exportSettings.frameRate}fps</span>
                          <span>·</span>
                          <span>{proj.exportSettings.aspectRatio}</span>
                          <span>·</span>
                          <span>{proj.duration.toFixed(1)}s</span>
                          <span className="hidden sm:inline">· {clipCount} clips</span>
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onShareProject(proj.id)}
                        aria-label={`Share ${proj.title}`}
                        className={`p-1.5 rounded-lg ${
                          isLight ? 'bg-[#ECEFF4] hover:bg-[#DFE4EC] text-[#334155]' : 'bg-[#1D2230] hover:bg-[#272D3F] text-[#CBD5E1]'
                        }`}
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateProject(proj.id)}
                        aria-label={`Duplicate ${proj.title}`}
                        className={`p-1.5 rounded-lg ${
                          isLight ? 'bg-[#ECEFF4] hover:bg-[#DFE4EC] text-[#334155]' : 'bg-[#1D2230] hover:bg-[#272D3F] text-[#CBD5E1]'
                        }`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteProject(proj.id)}
                          aria-label={`Delete ${proj.title}`}
                          className={`p-1.5 rounded-lg ${
                            isLight ? 'bg-[#FEE2E2] text-[#DC2626]' : 'bg-[#2A171B] text-[#FF6B57]'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredProjects.map((proj) => {
                const is3D = proj.category === '3d';
                const clipCount = proj.tracks.reduce((sum, t) => sum + t.clips.length, 0);
                return (
                  <div
                    key={proj.id}
                    data-testid={`project-card-${proj.id}`}
                    className={`group rounded-2xl border overflow-hidden flex flex-col transition-all ${cardSurface}`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id, is3D ? 'blender-3d' : 'video-editor')}
                      className="relative h-32 sm:h-36 w-full text-left overflow-hidden focus:outline-none"
                      style={{ background: getProjectPreviewGradient(proj) }}
                    >
                      {proj.thumbnailDataUrl && (
                        <img
                          src={proj.thumbnailDataUrl}
                          alt={proj.title}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-black/60 text-[10px] font-bold uppercase text-white">
                          {is3D ? 'Blender 3D' : 'Video'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-black/60 text-[10px] font-mono text-white/90">
                          {proj.exportSettings.resolution}
                        </span>
                      </div>
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-10 h-10 rounded-full bg-white/90 text-[#0D1117] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                          {is3D ? (
                            <Box className="w-4 h-4" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </div>
                      </div>
                      <span className="absolute bottom-2 right-2.5 px-2 py-0.5 rounded-md bg-black/75 font-mono text-[10.5px] font-semibold text-white">
                        {proj.duration.toFixed(1)}s
                      </span>
                    </button>

                    <div className="p-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenProject(proj.id, is3D ? 'blender-3d' : 'video-editor')
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="text-sm font-bold truncate">{proj.title}</div>
                        <div className={`text-[11px] flex items-center gap-1.5 mt-0.5 ${mutedText}`}>
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatRelativeTime(proj.updatedAt)}</span>
                          <span>·</span>
                          <span>{clipCount} clips</span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onShareProject(proj.id)}
                          aria-label={`Share ${proj.title}`}
                          title="Share project"
                          className={`p-1.5 rounded-lg transition-colors ${
                            isLight
                              ? 'bg-[#ECEFF4] hover:bg-[#DFE4EC] text-[#334155]'
                              : 'bg-[#1D2230] hover:bg-[#272D3F] text-[#CBD5E1]'
                          }`}
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateProject(proj.id)}
                          aria-label={`Duplicate ${proj.title}`}
                          title="Duplicate project"
                          className={`p-1.5 rounded-lg transition-colors ${
                            isLight
                              ? 'bg-[#ECEFF4] hover:bg-[#DFE4EC] text-[#334155]'
                              : 'bg-[#1D2230] hover:bg-[#272D3F] text-[#CBD5E1]'
                          }`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {projects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteProject(proj.id)}
                            aria-label={`Delete ${proj.title}`}
                            title="Delete project"
                            className={`p-1.5 rounded-lg transition-colors ${
                              isLight
                                ? 'bg-[#FEECEB] hover:bg-[#FDD8D5] text-[#DC2626]'
                                : 'bg-[#1D2230] hover:bg-[#2E1E22] text-[#FF6B57]'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Create New Project Modal */}
      {showNewModal && (
        <div
          data-testid="new-project-modal"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitNewProject}
            className="w-full max-w-md rounded-2xl bg-[#13161E] border border-[#2D3344] p-5 space-y-4 shadow-2xl text-white"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Create New Project</h3>
                <p className="text-xs text-[#8E95A5]">Choose studio workspace &amp; canvas format</p>
              </div>
              <button
                type="button"
                aria-label="Close new project modal"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-lg text-[#8E95A5] hover:text-white hover:bg-[#1E2330]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                Project Name
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Viral_Reel_Edit_01"
                className="w-full bg-[#0B0D12] border border-[#262A34] focus:border-[#FF4D33] rounded-xl px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <div>
              <div className="text-xs font-semibold text-[#CBD5E1] mb-2">Studio Workspace</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'video', label: 'Video Edit', icon: Film },
                    { id: '3d', label: 'Blender 3D', icon: Box },
                    { id: 'photo', label: 'Photo Studio', icon: Palette },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = newCategory === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewCategory(opt.id)}
                      className={`py-2.5 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-white'
                          : 'bg-[#191D26] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#FF4D33]" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {newCategory !== 'photo' && (
              <>
                <div>
                  <div className="text-xs font-semibold text-[#CBD5E1] mb-2">Aspect Ratio</div>
                  <div className="grid grid-cols-4 gap-2">
                    {(['16:9', '9:16', '1:1', '2.39:1'] as AspectRatioOption[]).map((asp) => (
                      <button
                        key={asp}
                        type="button"
                        onClick={() => setNewAspect(asp)}
                        className={`py-1.5 rounded-xl text-xs font-semibold border ${
                          newAspect === asp
                            ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                            : 'bg-[#191D26] border-[#262A34] text-[#CBD5E1]'
                        }`}
                      >
                        {asp}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#CBD5E1] mb-2">Frame Rate</div>
                  <div className="grid grid-cols-3 gap-2">
                    {([24, 30, 60] as FrameRateOption[]).map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => setNewFps(fps)}
                        className={`py-1.5 rounded-xl text-xs font-semibold border ${
                          newFps === fps
                            ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                            : 'bg-[#191D26] border-[#262A34] text-[#CBD5E1]'
                        }`}
                      >
                        {fps} fps
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 rounded-xl bg-[#1B1F2B] text-xs font-semibold text-[#CBD5E1]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white shadow-[0_0_16px_rgba(255,77,51,0.3)]"
              >
                Create &amp; Open Studio
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
