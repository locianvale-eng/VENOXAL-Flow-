// Three ways to begin: something that cannot be (paradox), something whose size surprises (scale), a picture that cannot be true (impossible).
import { placesOf } from './pack.mjs';
export const KINDS = ['paradox', 'scale', 'impossible'];
export function openingScene(kind, story) {
  const own = story.openings?.[kind]; const first = story.scenes?.[0] ?? {}, say = first.say ?? first.narration ?? '', name = placesOf(story.scenes ?? []).find((p) => typeof p === 'string') ?? 'Greenland', title = typeof first.title === 'string' ? first.title : typeof first.text === 'string' ? first.text : undefined;
  if (own) return { say, ...own };
  if (kind === 'paradox') return { use: 'hook.zoom', place: name, text: title ?? 'Wait, *what?*', say };
  if (kind === 'scale') return { use: 'hook.scale', place: name, over: name === 'India' ? 'Russia' : 'India', text: `${name}, at its *true* size`, say };
  return { use: 'hook.missing', place: name, text: `What if ${name} was *gone?*`, say };
}
export function openingProblem(story) { const l = story.openings; if (l !== undefined && (!l || typeof l !== 'object' || Object.entries(l).some(([k, v]) => !KINDS.includes(k) || !v?.use))) return 'openings: { "paradox": {scene}, "scale": {scene}, "impossible": {scene} }, each a ready-made scene with "use".'; return story.opening !== undefined && !KINDS.includes(story.opening) ? `opening is one of ${KINDS.join(', ')}.` : ''; }
