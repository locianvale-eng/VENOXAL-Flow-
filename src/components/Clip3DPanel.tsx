import React, { useEffect, useState } from 'react';
import type { TimelineClip } from '../types/studio';
import { loadModel } from '../engine/modelLoader';
import { CAMERA_MOVES, type Scene3DSpec } from '../engine/scene3dRenderer';

const chip = (on: boolean) => `px-2.5 py-1.5 rounded-lg border text-xs ${on ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-white' : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1]'}`;

/** Clip picker, speed and loop of an animated model (3D screen and 3D clips). */
export const ModelAnimationControls: React.FC<{
  names: string[]; clip?: string; speed?: number; loop?: boolean;
  onChange: (p: { clip?: string; speed?: number; loop?: boolean }) => void;
}> = ({ names, clip, speed = 1, loop = true, onChange }) => {
  if (!names.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="model-animation">
      <select aria-label="Animation" value={clip ?? names[0]} onChange={(e) => onChange({ clip: e.target.value })} className="bg-[#181B21] border border-[#262A34] rounded-lg px-2 py-1.5 text-xs text-white max-w-[150px]">
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
        <option value="none">No animation</option>
      </select>
      <label className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
        Speed
        <input type="range" aria-label="Animation speed" min={0.1} max={3} step={0.1} value={speed} onChange={(e) => onChange({ speed: parseFloat(e.target.value) })} className="w-24 studio-slider" />
        <span className="font-mono text-white">{speed.toFixed(1)}x</span>
      </label>
      <button type="button" aria-pressed={loop} onClick={() => onChange({ loop: !loop })} className={chip(loop)}>Loop</button>
    </div>
  );
};

/** Names of the animations of a stored model (empty until it is loaded, or when it has none). */
export function useAnimationNames(driveFileId?: string, name?: string, format?: string): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let live = true; setNames([]);
    if (driveFileId) loadModel({ driveFileId, name, format }).then((m) => { if (live) setNames(m.animations.map((a) => a.name)); }, () => {});
    return () => { live = false; };
  }, [driveFileId]);
  return names;
}

/** Settings of a live 3D clip on the timeline. */
export const Clip3DPanel: React.FC<{ clip: TimelineClip; onUpdate: (u: (c: TimelineClip) => TimelineClip) => void }> = ({ clip, onUpdate }) => {
  const spec = clip.scene3d as Scene3DSpec, model = spec.objects.find((o) => o.driveFileId);
  const names = useAnimationNames(model?.driveFileId, model?.name, model?.format);
  const set = (p: Partial<Scene3DSpec>) => onUpdate((c) => ({ ...c, scene3d: { ...(c.scene3d as Scene3DSpec), ...p } }));
  return (
    <div className="flex flex-wrap items-center gap-2 pb-2.5 mb-2.5 border-b border-[#222631]" data-testid="clip-3d-panel">
      <span className="text-xs font-semibold text-white">3D camera</span>
      {CAMERA_MOVES.map((m) => <button key={m.id} type="button" aria-pressed={(spec.move ?? 'orbit') === m.id} onClick={() => set({ move: m.id })} className={chip((spec.move ?? 'orbit') === m.id)}>{m.label}</button>)}
      <button type="button" aria-pressed={!!spec.transparent} onClick={() => set({ transparent: !spec.transparent })} className={chip(!!spec.transparent)}>Transparent background</button>
      {model && <ModelAnimationControls names={names} clip={model.clip as string | undefined} speed={model.animSpeed} loop={model.animLoop}
        onChange={(p) => set({ objects: spec.objects.map((o) => (o === model ? { ...o, ...(p.clip !== undefined ? { clip: p.clip } : {}), ...(p.speed !== undefined ? { animSpeed: p.speed } : {}), ...(p.loop !== undefined ? { animLoop: p.loop } : {}) } : o)) })} />}
    </div>
  );
};
