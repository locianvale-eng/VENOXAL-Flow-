import { useEffect, useRef, useState } from 'react';
import type { AppView, AudioRole, MediaAsset, ProceduralAudioStyle, StudioProject } from '../types/studio';
import { StudioAudioEngine } from '../engine/audioSynth';

/** Playhead, transport state and the audio engine, with the requestAnimationFrame playback loop. */
export function usePlayback({
  activeView,
  project,
  assets,
}: {
  activeView: AppView;
  project: StudioProject;
  assets: Record<string, MediaAsset>;
}) {
  // Playback state
  const [currentTime, setCurrentTime] = useState<number>(3.5);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLooping, setIsLooping] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [masterVolume, setMasterVolume] = useState<number>(0.85);
  const [audioLevel, setAudioLevel] = useState<number>(0.55);
  const audioEngineRef = useRef<StudioAudioEngine | null>(null);

  if (!audioEngineRef.current) {
    audioEngineRef.current = new StudioAudioEngine();
  }

  // Stop playback when leaving Video Editor
  useEffect(() => {
    if (activeView !== 'video-editor' && isPlaying) {
      setIsPlaying(false);
    }
  }, [activeView, isPlaying]);

  // Keep AudioEngine volume synced
  useEffect(() => {
    audioEngineRef.current?.setVolume(masterVolume, isMuted);
  }, [masterVolume, isMuted]);

  // Main requestAnimationFrame playback loop (Video Editor)
  useEffect(() => {
    if (!isPlaying || activeView !== 'video-editor') {
      audioEngineRef.current?.stop();
      setAudioLevel(isMuted ? 0 : 0.45);
      return;
    }

    audioEngineRef.current?.start();
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      setCurrentTime((prev) => {
        let next = prev + dt;
        if (next >= project.duration) {
          if (isLooping) {
            next = 0;
          } else {
            setIsPlaying(false);
            return project.duration;
          }
        }

        const activeAudio: Array<{
          assetId?: string;
          role?: AudioRole;
          isProcedural: boolean;
          audioStyle?: ProceduralAudioStyle;
          clipLocalTime: number;
          clipDuration: number;
          volume: number;
          muted: boolean;
          fadeIn: number;
          fadeOut: number;
          speed: number;
        }> = [];
        for (const tr of project.tracks) {
          if (tr.type !== 'audio' || !tr.visible) continue;
          for (const c of tr.clips) {
            if (next >= c.startTime && next <= c.startTime + c.duration) {
              const asset = c.assetId ? assets[c.assetId] : undefined;
              activeAudio.push({
                assetId: c.assetId,
                role: c.audioRole,
                isProcedural: !asset || asset.kind === 'procedural-audio',
                audioStyle: asset?.audioStyle || 'shrine-koto',
                clipLocalTime: (next - c.startTime) * c.speed + c.mediaOffset,
                clipDuration: c.duration,
                volume: c.volume,
                muted: c.muted || Boolean(tr.muted),
                fadeIn: c.fadeIn,
                fadeOut: c.fadeOut,
                speed: c.speed,
              });
            }
          }
        }
        // music is quiet while a voice clip plays (the export follows the voice word by word)
        const speaking = project.tracks.some((tr) => tr.type === 'audio' && tr.visible && !tr.muted && tr.clips.some((c) => c.audioRole === 'voice' && !c.muted && next >= c.startTime && next < c.startTime + c.duration));
        if (speaking) for (const a of activeAudio) if (a.role === 'music') a.volume *= 0.14;
        const level = audioEngineRef.current?.tick(next, activeAudio) ?? 0;
        setAudioLevel(level);
        return next;
      });

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, activeView, isLooping, project.duration, project.tracks, assets, isMuted]);

  return {
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    isLooping,
    setIsLooping,
    isMuted,
    setIsMuted,
    masterVolume,
    setMasterVolume,
    audioLevel,
    audioEngineRef,
  };
}
