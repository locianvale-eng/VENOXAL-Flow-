// Every video has music without anybody fetching it: a mood that has no track in the library yet gets a few pieces by Kevin MacLeod
// (incompetech.com, CC BY 4.0, real instruments; the credit line goes into the upload text by itself). Used by "packs.mjs music" and make.mjs.
import { allPieces, addPiece, piecesFor } from './incompetech.mjs';
import { FILM, MOODS, PER_MOOD, moodPool } from './music.mjs';
import { storyWants } from './packs.mjs';

/** any other mood -> the film mood whose pieces come closest */
const NEAR = { dramatic: 'epic', tense: 'mystery', dark: 'mystery', mysterious: 'mystery', suspense: 'mystery', action: 'epic', war: 'epic', march: 'epic', happy: 'adventure', playful: 'adventure', medieval: 'adventure' };
/** moods a story asks for and the library cannot play yet; no "music" at all = "cinematic" (music.mjs, "auto") */
export function missingMoods(story, P, lib) {
  if (story.music === false) return []; let wants; try { wants = storyWants(story, P).filter((w) => w.kind === 'music').map((w) => w.what); } catch { return []; }   // a wrong story is explained by story.mjs
  return [...new Set(wants)].filter((m) => !/^find:/.test(m) && !moodPool(lib, m).length);
}
/** -> { got: [titles], failed: '' or why }. count = pieces for each mood */
export async function getMusic(story, P, lib, { count = 3, f = fetch } = {}) {
  const got = [], moods = missingMoods(story, P, lib); if (!moods.length) return { got, failed: '' };
  let list; try { list = await allPieces(f); } catch (e) { return { got, failed: `no music for "${moods.join('", "')}": incompetech.com cannot be reached (${e.message})` }; }
  const failed = [];
  for (const m of moods) {
    const film = FILM.includes(m) ? m : NEAR[m]; if (!film || !MOODS[m]) { failed.push(`no music for "${m}": choose one of ${FILM.join(', ')}, or import a pack`); continue; }
    const pick = piecesFor(list, film, lib).slice(0, Math.min(count, PER_MOOD)), done = await Promise.allSettled(pick.map((p) => addPiece(lib, p, f)));
    for (const d of done) if (d.status === 'fulfilled') { if (film !== m) lib.add({ ...d.value, tags: [...new Set([...d.value.tags, m])] }); got.push(d.value.title); }
    if (!moodPool(lib, m).length) failed.push(`no music for "${m}": ${done.find((d) => d.reason)?.reason.message ?? 'nothing fits'}`);
  }
  return { got, failed: failed.join('; ') };
}
