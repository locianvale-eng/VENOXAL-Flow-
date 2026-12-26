import type { CurveRef } from '../engine/curves';

export type AppView =
  | 'home'
  | 'video-editor'
  | 'photo-editor'
  | 'blender-3d'
  | 'tools-hub'
  | 'scenes'
  | 'cloud-drive'
  | 'plugins-hub';

export type TrackType = 'video' | 'overlay' | 'text' | 'audio' | 'camera';

export type WorkspaceTab = 'scene' | 'composite' | 'timeline' | 'ai-director' | '3d-assets';

export type ActiveScreen = 'editor' | 'filters' | 'export';

export type FiltersSubTab = 'filters' | 'adjust' | 'effects' | 'transitions' | 'speed-curve' | 'chroma-key';

export type BottomToolId =
  | 'split'
  | 'trim'
  | 'speed'
  | 'keyframe'
  | 'overlay'
  | 'text'
  | 'audio'
  | 'effects'
  | 'filters';

export type BlendMode = 'source-over' | 'screen' | 'multiply' | 'overlay' | 'lighten';

export type MaskShape = 'none' | 'rounded' | 'circle' | 'cinema';

export type ProceduralAudioStyle = 'shrine-koto' | 'lofi-beat' | 'taiko-hit' | 'wind-chime';

export type Lighting3DMood = 'golden-dusk' | 'moonlit' | 'cyber-neon' | 'misty-dawn';

export type Camera3DPreset = 'hero' | 'low-angle' | 'aerial' | 'closeup';

export type Shading3DMode = 'rendered' | 'solid' | 'wireframe';

export type Transform3DMode = 'translate' | 'rotate' | 'scale';

export type Material3DPreset =
  | 'standard'
  | 'clay'
  | 'fabric'
  | 'silk'
  | 'metal'
  | 'plastic'
  | 'neon'
  | 'glass';

export type Prop3DKind =
  | 'torii-gate'
  | 'stone-lantern'
  | 'katana-stand'
  | 'sakura-orb'
  | 'hologram-cube'
  | 'cinema-camera'
  | 'sakura-tree'
  | 'pine-tree'
  | 'char-ronin'
  | 'char-avatar'
  | 'char-cyber-pilot'
  | 'char-chibi'
  | 'cloth-hoodie'
  | 'cloth-cape'
  | 'cloth-armor'
  | 'cloth-dress'
  | 'cloth-jacket'
  | 'cloth-crown'
  | 'mesh-cube'
  | 'mesh-sphere'
  | 'mesh-cylinder'
  | 'mesh-cone'
  | 'mesh-torus'
  | 'mesh-arch'
  | 'mesh-prism'
  | 'mesh-platform'
  | 'custom-model';

export interface Prop3DItem {
  id: string;
  kind: Prop3DKind;
  name: string;
  visible: boolean;
  x: number;
  y: number;
  z: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  rotationX?: number;
  rotationY: number;
  rotationZ?: number;
  roughness?: number;
  metalness?: number;
  emissiveIntensity?: number;
  materialPreset?: Material3DPreset;
  accentColor: string;
  secondaryColor?: string;
  customModelUrl?: string;
  customModelFormat?: 'glb' | 'gltf' | 'obj' | 'fbx' | 'zip';
  /** the stored file: the model is loaded from here after a reload */
  driveFileId?: string;
  /** animation of the model: clip name ('none' = still), speed and loop */
  animClip?: string;
  animSpeed?: number;
  animLoop?: boolean;
}

export interface Scene3DState {
  lightingMood: Lighting3DMood;
  cameraPreset: Camera3DPreset;
  shadingMode?: Shading3DMode;
  showGrid?: boolean;
  showAxes?: boolean;
  sunElevation: number; // 5 to 80 deg
  fogDensity: number; // 0 to 100
  autoOrbit: boolean;
  props: Prop3DItem[];
}

export type TextAnimation =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'typewriter'
  | 'scale-pop'
  | 'word-by-word'
  | 'bounce'
  | 'glow'
  | 'wipe'
  | 'karaoke'
  | 'slide-left'
  | 'count';

export type TransitionType = 'none' | 'cross-dissolve' | 'fade-black' | 'whip-pan' | 'zoom-blur' | 'flash-cut';

export type ResolutionOption = '720p' | '1080p' | '2K' | '4K';
export type FrameRateOption = 24 | 30 | 60;
export type AspectRatioOption = '16:9' | '9:16' | '1:1' | '2.39:1';
export type ExportFormatOption = 'MP4' | 'MOV' | 'GIF';
export type VideoCodecOption = 'H.264' | 'H.265';

export interface KeyframeTransform {
  id: string;
  time: number; // relative to clip start (seconds)
  x: number; // -100 to 100 (% offset)
  y: number; // -100 to 100 (% offset)
  scale: number; // 0.2 to 3.0
  rotation: number; // -180 to 180 deg
  opacity: number; // 0 to 1
  /** How to move to the next keyframe: 'smooth' (eased, the default) or 'linear' (steady; used by auto reframe's dense camera paths), or a named curve with a strength, like 'snap@0.8' (engine/curves.ts). */
  ease?: 'smooth' | 'linear' | CurveRef;
}

export interface CameraCurveNode {
  id: string;
  time: number; // absolute timeline seconds
  value: number; // 0 to 1 (controls camera pan / zoom arc)
}

export interface SpeedCurvePoint {
  t: number; // 0 to 1 normalized clip position
  speed: number; // 0.25 to 4.0
}

export interface ColorAdjustments {
  exposure: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  temperature: number; // -100 to 100
  sharpen: number; // 0 to 100
}

export interface VFXEffects {
  blur: number; // 0 to 100
  glow: number; // 0 to 100
  glitch: number; // 0 to 100
  vignette: number; // 0 to 100
  grain: number; // 0 to 100
}

export interface ChromaKeySettings {
  enabled: boolean;
  keyColor: string; // hex e.g. #00FF00
  similarity: number; // 0 to 100
  smoothness: number; // 0 to 100
}

export interface TextStyle {
  content: string;
  /** karaoke captions sharing a group get ONE font size for the whole video; a phrase shrinks only if it cannot fit at that size */
  fitGroup?: string;
  fontFamily: string;
  /** CSS weight; 700 when unset. */
  fontWeight?: number;
  fontSize: number;
  color: string;
  backgroundColor: string;
  x: number; // 0 to 100%
  y: number; // 0 to 100%
  rotation?: number; // -180 to 180 deg
  strokeColor?: string;
  strokeWidth?: number; // 0 to 8 px
  textAlign?: 'left' | 'center' | 'right';
  animation: TextAnimation;
  /** Set when the caption shows a translation: the original (English) text, kept so it can be restored or translated again. */
  originalText?: string;
  /** Language code of the text shown, when it was translated (e.g. "hi"). */
  language?: string;
  /** Karaoke word timings and animation of the original, kept while a translation is shown. */
  originalWords?: { text: string; start: number; end: number }[];
  originalAnimation?: TextAnimation;
  /** typewriter speed (characters per second); count animation: start value / duration; pill = fully rounded background (year badges) */
  typeCps?: number; countFrom?: number; countDur?: number; pill?: boolean;
  /** karaoke captions: absolute timeline seconds per word */
  words?: { text: string; start: number; end: number; /** this word starts a new line */ br?: boolean }[];
  highlightColor?: string;
  /** max text width as % of the frame (default 90; 9:16 captions use 76 so they stay left of the Shorts button rail) */
  maxWidth?: number;
}

export type AudioRole = 'voice' | 'music' | 'sfx';
export interface MediaAsset {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'audio' | 'procedural-shrine' | 'procedural-petals' | 'procedural-audio' | 'procedural-geo' | 'procedural-infographic' | 'procedural-3d' | 'procedural-fx' | 'procedural-scene' | 'image-seq';
  objectUrl?: string;
  duration: number;
  width?: number;
  height?: number;
  waveform?: number[];
  thumbnails?: string[];
  audioStyle?: ProceduralAudioStyle;
  /** guess made on import, see engine/audioRole.ts */
  audioRole?: AudioRole;
  /** Scene description for procedural scene kinds (e.g. 'procedural-geo' -> GeoSpec in engine/geoRenderer.ts). */
  spec?: unknown;
}

export interface TimelineClip {
  id: string;
  trackId: string;
  assetId?: string;
  /** ready-made scene drawn by this clip (src/engine/scenes); saved with the project, needs no media file */
  scene?: { dur: number; spec: unknown };
  /** live 3D scene drawn by this clip (engine/scene3dRenderer.ts: Scene3DSpec); its models are stored files (driveFileId) */
  scene3d?: unknown;
  /** what a sound is: a voice ducks the music while it speaks */
  audioRole?: AudioRole;
  name: string;
  kind: 'video' | 'overlay' | 'text' | 'audio';
  startTime: number; // seconds on timeline
  duration: number; // seconds on timeline
  mediaOffset: number; // start offset in source media (seconds)
  sourceDuration: number; // total source duration (seconds)
  speed: number; // 0.25 to 4.0
  speedCurvePreset: string;
  speedCurve: SpeedCurvePoint[];
  opacity: number; // 0 to 1
  blendMode: BlendMode;
  maskShape?: MaskShape;
  pipX?: number; // 0 to 100% of the canvas, 50 = centered
  pipY?: number; // 0 to 100% of the canvas, 50 = centered
  pipScale?: number; // 0.2 to 2.5
  pipRotation?: number; // -180 to 180 deg
  volume: number; // 0 to 1
  muted: boolean;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  transitionIn: TransitionType;
  transitionOut: TransitionType;
  transitionDuration: number; // seconds
  keyframes: KeyframeTransform[];
  /** Ken Burns camera on the clip: [{t (clip seconds), zoom (1=fit), x, y (% of frame), rot (deg), ease}] — see engine/clipFx.ts */
  cam?: { t: number; zoom?: number; x?: number; y?: number; rot?: number; ease?: 'linear' | 'in' | 'out' | 'inOut' | 'kick' }[];
  /** source-time map [{t (clip seconds), src (media seconds)}]: speed ramps, freeze frames, reverse */
  remap?: { t: number; src: number }[];
  /** transition into this clip: see engine/transitions.ts (type, direction, flash colour ...) */
  trans?: { type: string; dur?: number; dir?: 'left' | 'right' | 'up' | 'down'; color?: string; softness?: number };
  textStyle?: TextStyle;
  waveform?: number[];
  /** Set by add_hook: the keyframes before the hook zoom, so it can be replaced or removed. */
  hookBase?: { keyframes: KeyframeTransform[]; applied: string };
}

export interface TimelineTrack {
  id: string;
  type: TrackType;
  label: string;
  subtitle: string;
  locked: boolean;
  visible: boolean;
  muted?: boolean;
  clips: TimelineClip[];
  cameraNodes?: CameraCurveNode[];
}

export interface ExportSettings {
  resolution: ResolutionOption;
  frameRate: FrameRateOption;
  aspectRatio: AspectRatioOption;
  format: ExportFormatOption;
  bitrateMbps: number;
  codec: VideoCodecOption;
}

export interface ProjectPreferences {
  autoSave: boolean;
  hardwareAcceleration: boolean;
  smartHdr: boolean;
  showGridLines: boolean;
}

export type ProjectCategory = 'video' | 'photo' | '3d';

export interface StudioProject {
  id: string;
  title: string;
  category?: ProjectCategory;
  thumbnailDataUrl?: string;
  duration: number; // total project duration in seconds
  tracks: TimelineTrack[];
  activeFilterPreset: string;
  filterIntensity: number; // 0 to 100
  adjustments: ColorAdjustments;
  effects: VFXEffects;
  chromaKey: ChromaKeySettings;
  scene3D: Scene3DState;
  exportSettings: ExportSettings;
  preferences: ProjectPreferences;
  updatedAt: number;
}

export type DriveCategory = 'video' | 'photo' | 'audio' | '3d-model';

export interface DriveFileRecord {
  id: string;
  name: string;
  category: DriveCategory;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  previewDataUrl?: string;
  formatTag?: string; // e.g. 'GLB', 'OBJ', 'PNG', 'WAV', 'MP4'
  builtInPropKind?: Prop3DKind;
  builtIn?: boolean;
  durationSec?: number;
  /** what a sound is, guessed when it was imported */
  audioRole?: 'voice' | 'music' | 'sfx';
  /** credit line its licence asks for */
  credit?: string;
}

export type PluginCategory = 'ai' | '3d-blender' | 'cloud' | 'effects' | 'connectors';

export interface PluginItem {
  id: string;
  name: string;
  provider: string;
  category: PluginCategory;
  description: string;
  version: string;
  installed: boolean;
  enabled: boolean;
  endpointUrl?: string;
  statusLabel: string;
  targetView?: AppView;
}

export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
}

export interface SaveStatus {
  state: 'saved' | 'saving' | 'unsaved';
  label: string;
  lastSavedAt: number;
}
