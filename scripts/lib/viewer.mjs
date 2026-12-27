// The questions for the test viewer and what their answers mean for the story (viewer.mjs).
/** two pictures a second in the first three seconds, then one every two seconds; at most 40 */
export function frameTimes(total) { const out = []; for (let t = 0.2; t < Math.min(3, total); t += 0.5) out.push(+t.toFixed(2)); const each = Math.max(2, (total - 3) / 33); for (let t = 4; t < total - 0.2; t += each) out.push(+t.toFixed(2)); return out; }
export const ASK = (times) => `You are an ordinary person scrolling short videos on a phone, sound off. The picture shows frames of one video, row by row, taken at these seconds: ${times.join(', ')}. You know nothing else about it. Do not guess kindly: if something is not clear from the pictures, leave the answer empty.
Answer as JSON with these fields:
"about": what the video is about, judged ONLY from the frames up to second 3 (one short sentence, empty if unclear),
"where": the country, sea or place on Earth it is about (empty if unclear),
"question": the question that is open in your head after the first 5 seconds (empty if there is none),
"swipe_second": the second at which you would swipe away (a number, or null if you would watch to the end),
"swipe_why": why, in a few words.`;
const words = (s) => new Set(String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter((w) => w.length > 3)), touch = (a, b) => [...a].some((w) => [...b].some((v) => w === v || (w.length > 4 && v.startsWith(w.slice(0, 5)))));
export function judgeViewer(a, job) {
  const out = [], total = job.project?.duration ?? 0, scenes = job.scenes ?? [], at = (t) => Math.max(1, scenes.filter((s) => s.start <= t + 1e-6).length), blank = (x) => !String(x ?? '').trim(), places = (job.about?.places ?? []).map(String);
  const topic = words([job.project?.title, scenes[0]?.narration, ...places].join(' ')); if (blank(a.about)) out.push({ scene: 1, text: 'after 3 seconds nobody knows what it is about; say it in the picture (title, one clear thing)' }); else if (topic.size && !touch(words(a.about), topic)) out.push({ scene: 1, text: `after 3 seconds it looks as if it is about "${a.about}"` });
  if (places.length) { if (blank(a.where)) out.push({ scene: at(3), text: `nobody can tell where on Earth this is (${places[0]}); show the globe, a flag or the name first` }); else if (!touch(words(a.where), words(places.join(' ')))) out.push({ scene: at(3), text: `taken for ${a.where}, but it is ${places.slice(0, 2).join(', ')}`, unsure: true }); }
  if (blank(a.question)) out.push({ scene: at(5), text: 'no question is open after 5 seconds' });
  const s = a.swipe_second === null || a.swipe_second === undefined || a.swipe_second === '' ? NaN : Number(a.swipe_second); if (Number.isFinite(s) && s < total * 0.9) out.push({ scene: at(s), text: `the viewer would swipe away at ${s.toFixed(1)} s${blank(a.swipe_why) ? '' : `: ${a.swipe_why}`}` }); return out;
}
