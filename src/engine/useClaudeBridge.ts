/**
 * Lets Claude drive the open editor through the app server's MCP endpoint.
 * Every edit goes through commitProject, so the person watching sees it live
 * and can undo it like any other change.
 */
import { hasMedia, packProject, unpackProject } from './projectBundle';
import { useEffect, useRef, useState } from 'react';
import type { MediaAsset, StudioProject } from '../types/studio';
import {
  applyDirectorSuggestions,
  buildDirectorContext,
  describeDirectorSuggestion,
  parseDirectorSuggestions,
} from './aiDirector';
import { renderCompositeFrame, type MediaElementCache } from './canvasCompositor';
import { exportTimelineVideo } from './videoExporter';
import { getCanvasDimensions } from './exportEstimator';
import { type BridgeContext, connectClaudeBridge } from './claudeBridgeClient';
import { hydrateProject } from './projectStorage';
import { handleReviewCommand } from './reviewBridge';
import { isMediaCommand, runMediaCommand } from './claudeMediaCommands';
import { isTitleCommand, runTitleCommand } from './claudeTitleCommands';
import { isVisionCommand, runVisionCommand } from './claudeVisionCommands';
import { isAudioCommand, runAudioCommand } from './claudeAudioCommands';
import { isBrandCommand, runBrandCommand } from './claudeBrandCommands';
import { ensureProjectFonts } from './fontLoader';
import { isSceneCommand, runSceneCommand } from './claudeSceneCommands';
import { prepareProjectScenes } from './scenes/sceneClips';

export interface ClaudeBridgeDeps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  mediaCache: MediaElementCache;
  canUndo: boolean;
  canRedo: boolean;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  undo: () => void;
  redo: () => void;
  notify: (message: string) => void;
  /** Adds an imported file to the media bin (import_media). */
  addAsset?: (asset: MediaAsset) => void;
}

const FRAME_MAX_WIDTH = 960;

function timelineSnapshot(project: StudioProject, canUndo: boolean, canRedo: boolean) {
  return { ...buildDirectorContext(project), canUndo, canRedo };
}

/** Wait until the project state the hook sees has caught up with a commit. */
function nextTick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 60));
}

async function waitForVideoSeeks(cache: MediaElementCache, timeoutMs = 1500): Promise<void> {
  // Seeking videos, and videos just created for newly imported files that have no frame yet.
  const seeking = [...cache.videos.values()].filter((v) => v.seeking || (v.readyState < 2 && !v.error));
  if (seeking.length === 0) return;
  await Promise.race([
    Promise.all(
      seeking.map(
        (v) =>
          new Promise<void>((r) => {
            v.addEventListener('seeked', () => r(), { once: true });
            v.addEventListener('loadeddata', () => r(), { once: true });
            v.addEventListener('error', () => r(), { once: true });
          })
      )
    ),
    new Promise((r) => setTimeout(r, timeoutMs)),
  ]);
}

export function useClaudeBridge(deps: ClaudeBridgeDeps): boolean {
  const ref = useRef(deps);
  ref.current = deps;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const handler = async (command: string, args: Record<string, unknown>, ctx: BridgeContext): Promise<unknown> => {
      const d = ref.current;
      switch (command) {
        case 'get_timeline':
          return timelineSnapshot(d.project, d.canUndo, d.canRedo);

        case 'apply_edits': {
          const raw = Array.isArray(args.edits) ? args.edits : [];
          const before = d.project;
          const valid = parseDirectorSuggestions(raw, before);
          const validIdx = new Set(valid.map((v) => Number(v.id.replace('sugg_', ''))));
          const rejected = raw
            .map((edit, i) => ({ index: i, edit }))
            .filter(({ index }) => !validIdx.has(index))
            .map(({ index, edit }) => ({
              index,
              edit,
              why: 'Invalid fields, unknown or locked clip, time outside the clip, or no change.',
            }));
          if (valid.length > 0) {
            d.commitProject((prev) => applyDirectorSuggestions(prev, valid));
            d.notify(
              valid.length === 1
                ? `Claude: ${describeDirectorSuggestion(valid[0])}`
                : `Claude applied ${valid.length} edits`
            );
          }
          const after = applyDirectorSuggestions(before, valid);
          return {
            applied: valid.map((v) => describeDirectorSuggestion(v)),
            rejected,
            timeline: timelineSnapshot(after, valid.length > 0 || d.canUndo, false),
          };
        }

        case 'undo':
        case 'redo': {
          const can = command === 'undo' ? d.canUndo : d.canRedo;
          if (!can) return { done: false, message: `Nothing to ${command}.` };
          if (command === 'undo') d.undo();
          else d.redo();
          d.notify(`Claude: ${command}`);
          await nextTick();
          const n = ref.current;
          return { done: true, timeline: timelineSnapshot(n.project, n.canUndo, n.canRedo) };
        }

        case 'capture_frame': {
          const time = Math.max(0, Math.min(Number(args.time) || 0, d.project.duration));
          const dims = getCanvasDimensions(d.project.exportSettings.resolution, d.project.exportSettings.aspectRatio);
          const scale = Math.min(1, FRAME_MAX_WIDTH / dims.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(dims.width * scale);
          canvas.height = Math.round(dims.height * scale);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Could not create a canvas to render the frame.');
          await ensureProjectFonts(d.project);
          await prepareProjectScenes(d.project, canvas.width, canvas.height, time, 12_000);
          // First pass starts any video seeks, second pass draws the settled frame.
          renderCompositeFrame(ctx, d.project, d.assets, d.mediaCache, time, false, true);
          await waitForVideoSeeks(d.mediaCache);
          renderCompositeFrame(ctx, d.project, d.assets, d.mediaCache, time, false, true);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          return {
            base64: dataUrl.split(',')[1],
            mimeType: 'image/jpeg',
            width: canvas.width,
            height: canvas.height,
          };
        }

        case 'export_video': {
          d.notify('Claude is exporting the video…');
          const result = await exportTimelineVideo(
            d.project,
            d.assets,
            d.mediaCache,
            ctx.progress,
            args.full ? {} : { previewSeconds: 5 }
          );
          const blob = await fetch(result.blobUrl).then((r) => r.blob());
          d.notify(`Claude exported ${result.fileName}`);
          const uploadId = await ctx.upload(blob);
          result.dispose();
          return {
            uploadId,
            fileName: result.fileName,
            mimeType: result.mimeType,
            sizeBytes: result.sizeBytes,
            width: result.width,
            height: result.height,
            fps: result.fps,
            durationSec: result.durationSec,
          };
        }

        case 'get_project': {
          if (!args.media || !hasMedia(d.project, d.assets)) return { project: d.project };
          return { project: d.project, mediaUploadId: await ctx.upload(await packProject(d.project, d.assets)) };
        }

        case 'load_project': {
          const raw = args.project as Partial<StudioProject> | undefined;
          if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tracks)) {
            throw new Error('Not a Venoxal Flow project: it has no "tracks" list.');
          }
          const loaded = hydrateProject(raw);
          if (typeof args.mediaUrl === 'string') {
            const res = await fetch(args.mediaUrl);
            if (!res.ok) throw new Error(`Could not read the media of this project (${res.status}).`);
            const packed = await unpackProject(await res.blob());
            for (const a of packed.assets) d.addAsset?.(a);
            await nextTick();
          }
          d.commitProject(() => loaded);
          d.notify(`Claude opened ${loaded.title}`);
          const missingMedia = loaded.tracks
            .flatMap((t) => t.clips)
            .filter((c) => c.assetId && !ref.current.assets[c.assetId])
            .map((c) => ({ clipId: c.id, name: c.name, assetId: c.assetId }));
          await nextTick();
          const n = ref.current;
          return { timeline: timelineSnapshot(n.project, n.canUndo, n.canRedo), missingMedia };
        }

        default:
          if (isMediaCommand(command)) return runMediaCommand(command, args, d);
          if (isSceneCommand(command)) return runSceneCommand(command, args, d);
          if (isTitleCommand(command)) return runTitleCommand(command, args, d);
          if (isVisionCommand(command)) return runVisionCommand(command, args, d);
          if (isAudioCommand(command)) return runAudioCommand(command, args, d);
          if (isBrandCommand(command)) return runBrandCommand(command, args, d);
          // contact_sheet, audio_overview, transcribe_audio, auto_captions, review_video
          return handleReviewCommand(command, args, d);
      }
    };
    return connectClaudeBridge(handler, setConnected);
  }, []);

  return connected;
}
