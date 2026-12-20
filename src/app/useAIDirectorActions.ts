import { useCallback } from 'react';
import type { AspectRatioOption, TimelineClip } from '../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS, splitClipOnBeats } from '../engine/timelineEngine';
import { FILTER_PRESETS } from '../engine/colorGrading';
import type { AIDirectorAction } from '../components/WorkspaceViews';
import type { StudioState } from './useStudioState';

/** The rule-based AI Director quick actions (beat cut, captions, camera pan, grade, reframe). */
export function useAIDirectorActions(st: StudioState) {
  const {
    setActiveView,
    commitProject,
    setWorkspaceTab,
    showToast,
  } = st;

  const handleRunAIDirectorAction = useCallback(
    (action: AIDirectorAction, aspect?: AspectRatioOption) => {
      if (action === 'beat-cut') {
        commitProject((prev) => {
          const videoTrack = prev.tracks.find((t) => t.type === 'video' && !t.locked);
          if (!videoTrack || videoTrack.clips.length === 0) return prev;
          const primary = videoTrack.clips[0];
          const sliced = splitClipOnBeats(primary, 3.0);
          const tracks = prev.tracks.map((tr) =>
            tr.id === videoTrack.id
              ? { ...tr, clips: [...sliced, ...videoTrack.clips.slice(1)] }
              : tr
          );
          return { ...prev, tracks };
        });
        setActiveView('video-editor');
        setWorkspaceTab('timeline');
        showToast('Auto Beat-Cut applied every 3.0s');
        return;
      }

      if (action === 'auto-captions') {
        const captions = [
          { start: 0.5, dur: 3.8, text: 'At dusk, the shrine awakens.' },
          { start: 4.6, dur: 3.8, text: 'Blossoms drift on the mountain wind.' },
          { start: 8.8, dur: 4.0, text: 'Steel meets silence beneath the gate.' },
          { start: 13.2, dur: 4.2, text: 'Venoxal Studio · Director Cut' },
        ];
        commitProject((prev) => {
          const textTrack =
            prev.tracks.find((t) => t.type === 'text') ||
            createTrack('text', prev.tracks.length + 1);
          const newClips: TimelineClip[] = captions.map((cap, idx) => ({
            id: `clip_autocap_${Date.now()}_${idx}`,
            trackId: textTrack.id,
            name: cap.text.slice(0, 18),
            kind: 'text',
            startTime: cap.start,
            duration: cap.dur,
            mediaOffset: 0,
            sourceDuration: 30,
            speed: 1,
            speedCurvePreset: 'Linear',
            speedCurve: [...SPEED_CURVE_PRESETS.Linear],
            opacity: 1,
            blendMode: 'source-over',
            volume: 0,
            muted: true,
            fadeIn: 0.3,
            fadeOut: 0.3,
            transitionIn: 'none',
            transitionOut: 'none',
            transitionDuration: 0,
            keyframes: [],
            textStyle: {
              content: cap.text,
              fontFamily: 'Plus Jakarta Sans',
              fontSize: 36,
              color: '#FFFFFF',
              backgroundColor: 'rgba(15, 17, 21, 0.65)',
              x: 50,
              y: 84,
              animation: 'slide-up',
            },
          }));
          const exists = prev.tracks.some((t) => t.id === textTrack.id);
          const tracks = exists
            ? prev.tracks.map((t) => (t.id === textTrack.id ? { ...t, clips: newClips } : t))
            : [...prev.tracks, { ...textTrack, clips: newClips }];
          return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
        });
        setWorkspaceTab('timeline');
        showToast('Generated 4 timed cinematic captions');
        return;
      }

      if (action === 'camera-pan') {
        commitProject((prev) => {
          const tracks = prev.tracks.map((tr) => {
            if (tr.type === 'camera') {
              return {
                ...tr,
                cameraNodes: [
                  { id: `cn_ai_0_${Date.now()}`, time: 0, value: 0.25 },
                  { id: `cn_ai_1_${Date.now()}`, time: 4.5, value: 0.78 },
                  { id: `cn_ai_2_${Date.now()}`, time: 9.0, value: 0.42 },
                  { id: `cn_ai_3_${Date.now()}`, time: 13.5, value: 0.85 },
                  { id: `cn_ai_4_${Date.now()}`, time: 18.0, value: 0.5 },
                ],
              };
            }
            if (tr.type === 'video' && tr.clips[0]) {
              const first = tr.clips[0];
              const updated: TimelineClip = {
                ...first,
                keyframes: [
                  { id: `kf_ai_0`, time: 0, x: -3, y: 0, scale: 1.0, rotation: 0, opacity: 1 },
                  { id: `kf_ai_1`, time: first.duration * 0.5, x: 2, y: -1, scale: 1.12, rotation: 0.8, opacity: 1 },
                  { id: `kf_ai_2`, time: first.duration, x: 0, y: 0, scale: 1.04, rotation: 0, opacity: 1 },
                ],
              };
              return { ...tr, clips: [updated, ...tr.clips.slice(1)] };
            }
            return tr;
          });
          return { ...prev, tracks };
        });
        setWorkspaceTab('timeline');
        showToast('Applied dynamic camera pan & zoom curve');
        return;
      }

      if (action === 'auto-grade') {
        const golden = FILTER_PRESETS.find((f) => f.id === 'golden-dusk') || FILTER_PRESETS[1];
        commitProject((prev) => ({
          ...prev,
          activeFilterPreset: golden.id,
          filterIntensity: 90,
          adjustments: { ...golden.adjustments },
          effects: { ...prev.effects, glow: 18, vignette: 24 },
        }));
        showToast('Applied Auto Cinematic Golden Dusk grade');
        return;
      }

      if (action === 'reframe' && aspect) {
        commitProject((prev) => ({
          ...prev,
          exportSettings: { ...prev.exportSettings, aspectRatio: aspect },
        }));
        showToast(`Reframed canvas to ${aspect}`);
      }
    },
    [commitProject, showToast]
  );

  return {
    handleRunAIDirectorAction,
  };
}
