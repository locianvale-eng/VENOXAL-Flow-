/**
 * Browser side of Claude's title tools: add a styled (Hindi) title, or restyle
 * existing text clips. Each change is one undo step, and the fonts used are
 * loaded before returning so the next capture_frame shows them.
 */
import type { StudioProject, TextAnimation } from '../types/studio';
import { ensureFontsLoaded } from './fontLoader';
import { findFont, hasDevanagari } from './hindiFonts';
import { addStyledTitle, findTitleStyle, restyleTextClips, type TitleOverrides } from './titleStyles';

export interface TitleCommandDeps {
  project: StudioProject;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  notify: (message: string) => void;
}

export const TITLE_COMMANDS = ['add_title', 'style_text'] as const;

export function isTitleCommand(command: string): boolean {
  return (TITLE_COMMANDS as readonly string[]).includes(command);
}

function overrides(args: Record<string, unknown>): TitleOverrides {
  const o: TitleOverrides = {};
  if (typeof args.fontFamily === 'string' && args.fontFamily.trim()) o.fontFamily = args.fontFamily;
  if (typeof args.fontSize === 'number') o.fontSize = args.fontSize;
  if (typeof args.color === 'string' && args.color.trim()) o.color = args.color;
  if (typeof args.animation === 'string') o.animation = args.animation as TextAnimation;
  if (typeof args.x === 'number') o.x = args.x;
  if (typeof args.y === 'number') o.y = args.y;
  return o;
}

function fontNote(family: string, text: string): string | undefined {
  if (hasDevanagari(text) && !findFont(family)) {
    return `"${family}" is not one of the bundled Hindi fonts; Hindi letters fall back to Noto Sans Devanagari.`;
  }
  return undefined;
}

export async function runTitleCommand(command: string, args: Record<string, unknown>, d: TitleCommandDeps): Promise<unknown> {
  const styleId = String(args.styleId ?? '');
  const preset = findTitleStyle(styleId);
  if (!preset) throw new Error(`Unknown title style "${styleId}".`);
  const o = overrides(args);

  if (command === 'add_title') {
    const seed = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const opts = {
      ...o,
      text: String(args.text ?? ''),
      styleId,
      startTime: typeof args.startTime === 'number' ? args.startTime : undefined,
      duration: typeof args.duration === 'number' ? args.duration : undefined,
      idSeed: seed,
    };
    const { clip } = addStyledTitle(d.project, opts);
    d.commitProject((prev) => addStyledTitle(prev, opts).project);
    const style = clip.textStyle!;
    await ensureFontsLoaded([{ family: style.fontFamily, weight: style.fontWeight ?? 700 }]);
    d.notify(`Claude added a ${preset.name} title`);
    return {
      clipId: clip.id,
      startTime: clip.startTime,
      duration: clip.duration,
      style: preset.id,
      font: style.fontFamily,
      animation: style.animation,
      x: style.x,
      y: style.y,
      note: fontNote(style.fontFamily, style.content),
      tip: `Look at it with capture_frame at about ${(clip.startTime + Math.min(1.2, clip.duration / 2)).toFixed(2)} s.`,
    };
  }

  const ids = args.clipIds === 'all' ? 'all' : Array.isArray(args.clipIds) ? (args.clipIds as unknown[]).map(String) : [];
  const result = restyleTextClips(d.project, ids, styleId, o);
  if (result.restyled.length > 0) {
    d.commitProject((prev) => restyleTextClips(prev, ids, styleId, o).project);
    const fam = o.fontFamily ? findFont(o.fontFamily)?.family ?? o.fontFamily : preset.fontFamily;
    await ensureFontsLoaded([{ family: fam, weight: preset.fontWeight }]);
    d.notify(`Claude restyled ${result.restyled.length} text clip${result.restyled.length === 1 ? '' : 's'} (${preset.name})`);
  }
  return {
    restyled: result.restyled,
    skipped: result.skipped.length ? result.skipped : undefined,
    why: result.skipped.length ? 'Unknown id, not a text clip, or on a locked track.' : undefined,
  };
}
