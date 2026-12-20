import type { ProceduralAudioStyle, WorkspaceTab } from '../types/studio';

export const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'scene', label: 'Scene' },
  { id: 'composite', label: 'Composite' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'ai-director', label: 'AI Director' },
  { id: '3d-assets', label: '3D Assets' },
];

export const BUILTIN_AUDIO_ASSET_BY_STYLE: Record<ProceduralAudioStyle, string> = {
  'shrine-koto': 'asset_audio_bgm',
  'lofi-beat': 'asset_audio_lofi',
  'taiko-hit': 'asset_sfx_taiko',
  'wind-chime': 'asset_sfx_chime',
};
