// Words for the upload: three titles, description, hashtags, tags, a question to pin, and what goes on the thumbnail.
// Everything is taken from the story itself (its title, places and spoken words): nothing is claimed that the video does not say.
const clean = (s) => String(s ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
const sentences = (s) => clean(s).match(/[^.!?।]+[.!?।]+(?=\s|$)|[^.!?।]+$/g)?.map((x) => x.trim()) ?? [];
const uniq = (a) => [...new Set(a)], cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s), bare = (s) => s.replace(/[.!।]+$/, '');
const PLACE = ['place', 'country', 'a', 'b', 'from', 'to', 'at', 'over', 'state', 'river', 'places'];
export const TITLE_MAX = 60;
/** topic word and hashtag of each recipe */
const TOPIC = { border: ['border', '#borders'], war: ['war', '#history'], history: ['history', '#history'], vanished: ['lost country', '#history'], formed: ['geology', '#geology'], island: ['island', '#islands'], disaster: ['disaster', '#history'], wonder: ['wonder', '#travel'], country: ['country facts', '#geography'], compare: ['comparison', '#geography'], top5: ['top 5', '#facts'], quiz: ['quiz', '#quiz'], data: ['data', '#facts'], news: ['news', '#news'] };
const STOP = new Set('about after again their there these those which where while would could should have been from into over than that this they them then what when with your just only more most very some ever every other because before being does doing down each like made make many much such will were also came come goes gone here how one two three first last next same'.split(' '));

/** the places of a story, most used first (kept in job.about by story.mjs) */
export function placesOf(orders) {
  const n = new Map(); const add = (p, w = 1) => { if (typeof p === 'string' && /\p{L}/u.test(p)) n.set(p, (n.get(p) ?? 0) + w); };
  for (const o of orders ?? []) { if (!/^(map|hook|end|cut|shot)\./.test(o?.use ?? '')) continue; for (const k of PLACE) { const v = o[k]; if (Array.isArray(v)) { if (v.some((x) => typeof x === 'string')) v.forEach((x) => add(x, 0.5)); } else add(v, k === 'a' || k === 'b' || k === 'place' || k === 'country' ? 2 : 1); } }
  return [...n].sort((x, y) => y[1] - x[1]).map(([p]) => p);
}
/** sources written into the story: "sources": ["World Bank 2024 https://..."] and the "source" of each scene */
export const sourcesOf = (story) => uniq([...(Array.isArray(story.sources) ? story.sources : story.sources ? [story.sources] : []), ...(story.scenes ?? []).flatMap((s) => [s.source, ...(s.overlay ?? []).filter((o) => o?.type === 'source').map((o) => o.text)])].filter((x) => typeof x === 'string' && x.trim() && !['satellite', 'usgs', 's2', 'landsat', 'auto'].includes(x)).map(clean));

function jobPlaces(job) {
  if (job.about?.places?.length) return job.about.places; const n = new Set();
  for (const a of Object.values(job.assets ?? {})) { const s = a.spec ?? {}; if (a.kind === 'procedural-geo') { for (const c of s.countries ?? []) c.name && n.add(c.name); for (const p of s.pins ?? []) typeof p.label === 'string' && n.add(p.label); } else if (s.scene === 'map') for (const p of [...(s.highlights ?? []).map((h) => h.place), ...(s.pins ?? []).map((x) => x.at)]) typeof p === 'string' && n.add(p); }
  return [...n];
}
const fillIn = (t, title, places) => clean(t.replaceAll('{title}', title).replaceAll('{places}', places.slice(0, 4).join(', ') || title)).replace(/\s+\|\s*$/, '');

/** questions of the recipe that hold for any place */
function patterns(recipe, a, b) {
  const two = a && b ? `${a} and ${b}` : a; if (!a) return [];
  return { border: [`Why does the ${b ? `${a}-${b}` : a} border run here?`, `The ${b ? `${a}-${b}` : a} border explained`], war: [b ? `Why did ${two} go to war?` : `The war in ${a} explained`, `${two}: how the war began`], vanished: [`What happened to ${a}?`, `Why ${a} is gone from the map`], formed: [`How was ${a} formed?`, `The story under ${a}`], island: [`Where on Earth is ${a}?`, `${a}: life on a far island`], disaster: [`What really happened at ${a}?`, `The story of ${a}`], wonder: [`Why is ${a} so special?`, `${a} explained`], compare: [b ? `${a} vs ${b}` : `${a} in numbers`, b ? `${a} or ${b}: which is bigger?` : `${a} compared`], history: [`The history of ${a}`, `How ${a} changed`], country: [`${a} explained on the map`, `What is ${a} really like?`] }[recipe] ?? [`${two} explained on the map`, `The story of ${two}`];
}
export function uploadTitles(job) {
  const up = job.upload ?? {}, title = clean(job.project?.title ?? 'Untitled'), places = jobPlaces(job), tag = (up.titleHashtag ?? TOPIC[job.about?.recipe]?.[1] ?? '#geography'), room = TITLE_MAX - 1 - tag.length - 1;
  const own = [...(Array.isArray(up.titles) ? up.titles : []), ...(up.title ? [up.title] : [])].map((t) => fillIn(t, title, places));
  const done = own.map((t) => (/#\S/.test(t) || t.length > room ? t : `${t} ${tag}`));
  const said = (job.scenes ?? []).flatMap((s) => sentences(s.narration)), has = (t) => places.some((p) => t.toLowerCase().includes(p.toLowerCase()));
  const [a, b] = places, q = said.filter((s) => s.endsWith('?')), pat = patterns(job.about?.recipe, a, b);
  // the search word (the main place) should stand in the title
  const named = has(title) || !a ? title : [`${a}: ${title}`, `${title} (${a})`].find((t) => t.length <= room) ?? title;
  const list = [named, q.find((s) => has(s) && s.length <= room), pat[0], q.find((s) => s.length >= 18 && s.length <= room), pat[1], title, a && `${a} explained`, a && `${a} on the map`].filter(Boolean).map((t) => cap(bare(t)));
  for (const t of list) { if (done.length >= 3) break; if (t.length <= room && !done.some((d) => d.toLowerCase().startsWith(t.toLowerCase()))) done.push(`${t} ${tag}`); }
  if (!done.length) done.push(`${title.slice(0, room).replace(/\s+\S*$/, '')} ${tag}`);
  return done.slice(0, 3);
}

/** a question about this video, for the pinned comment */
export function pinnedQuestion(job) {
  if (job.upload?.pinned) return job.upload.pinned; if (job.hidden) return `Did you see the ${job.hidden.what}? 👀 ${job.hidden.fact} (${job.hidden.source}) Tell me the second!`; const [a, b] = jobPlaces(job), r = job.about?.recipe, title = clean(job.project?.title ?? 'this');
  const last = (job.scenes ?? []).flatMap((s) => sentences(s.narration)).slice(-3).filter((s) => s.endsWith('?') && /\byou(r)?\b/i.test(s)).at(-1); if (last) return `${last} Tell me why 👇`;
  const two = a && b ? `${a} and ${b}` : a;
  return ({ border: two && `Have you ever crossed the border of ${two}? What was it like?`, war: two && `Could the war between ${two} have been stopped? What do you think?`, island: a && `Would you live on ${a} for a year? Yes or no, and why?`, vanished: a && `Did you know about ${a} before this video?`, compare: a && b && `${a} or ${b}: where would you rather live?`, country: a && `What did you not know about ${a}?`, formed: a && `Have you seen ${a} yourself?`, wonder: a && `Would you travel to ${a}?`, disaster: a && `Had you heard of ${a} before? What would you have done?`, top5: `Which one of the five surprised you most?`, quiz: `How many did you get right?` }[r] || (a ? `What surprised you most about ${a}?` : `What surprised you most in "${title}"?`)) + ' 👇';
}

export function uploadPack(job, credits = { lines: [], notes: [] }) {
  const up = job.upload ?? {}, titles = uploadTitles(job), title = clean(job.project?.title ?? 'Untitled'), places = jobPlaces(job), [word, topicTag] = TOPIC[job.about?.recipe] ?? ['geography', '#geography'], sources = job.about?.sources ?? [];
  const said = (job.scenes ?? []).flatMap((s) => sentences(s.narration)), intro = up.intro ?? (uniq([`${bare(title)}${/[?!]$/.test(title) ? '' : '.'}`, ...said.slice(0, 2)]).join(' '));
  const compact = (p) => '#' + p.normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, ''), hashtags = up.hashtags ?? uniq(['#shorts', topicTag, '#geography', ...places.slice(0, 2).map(compact), '#maps']).slice(0, 6);
  const seen = places.length ? `In this video: ${places.slice(0, 8).join(', ')}. Topics: ${uniq([word, 'geography', 'maps']).join(', ')}.` : `Topics: ${uniq([word, 'geography', 'maps']).join(', ')}.`;
  const description = [intro, '', seen, '', ...(sources.length ? ['Sources:', ...sources.map((s) => `- ${s}`), ''] : []), ...(credits.lines.length ? ['Credits:', ...credits.lines, ''] : []), hashtags.join(' ')].join('\n');
  const words = title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !STOP.has(w)); let len = 0;
  const tags = up.tags ?? uniq([title.toLowerCase().replace(/[?!.,"]/g, ''), ...places.slice(0, 6).map((p) => p.toLowerCase()), ...places.slice(0, 2).map((p) => `${p.toLowerCase()} ${word}`), word, 'geography', 'maps', 'map animation', 'geography shorts', ...words]).filter((t) => (len += t.length + 1) <= 450).slice(0, 18);
  const problems = []; for (const t of titles) if (t.length >= TITLE_MAX) problems.push(`title "${t}" has ${t.length} characters; under ${TITLE_MAX} is read completely on a phone`);
  if (description.length > 5000) problems.push(`the description has ${description.length} characters (YouTube takes 5000)`);
  const figures = said.filter((s) => /\d{3,}|\b\d+(\.\d+)?\s?(%|percent|million|billion|km|metres|meters|miles)/i.test(s)).length;
  const notes = figures && !sources.length ? [`${figures} sentence(s) with numbers or years, but the story names no "sources": ["name, link"]`] : [];
  return { titles, description, hashtags, tags, pinned: pinnedQuestion(job), problems, notes };
}

/** words big enough to read on a small phone picture: at most 3 lines */
export function thumbLines(text) {
  const w = clean(text).toUpperCase().split(' '), best = { score: Infinity, lines: [w.join(' ')] };
  const cut = (from, left, acc) => { const rest = w.slice(from); if (!rest.length) return; const all = [...acc, rest.join(' ')], long = Math.max(...all.map((l) => l.length)), score = long + all.length * 0.8; if (score < best.score) Object.assign(best, { score, lines: all }); if (left > 1) for (let i = from + 1; i < w.length; i++) cut(i, left - 1, [...acc, w.slice(from, i).join(' ')]); };
  cut(0, 3, []); return best.lines;
}
/** which moment and which words the thumbnail shows: a full picture (3D, then map), late in its scene, with the hook in a few words */
export function thumbPlan(job, story = {}) {
  const th = story.thumb ?? {}, dur = job.project.duration, sc = job.scenes ?? [], ends = sc.map((_, i) => sc[i + 1]?.start ?? dur);
  const worth = (u = '') => (/^(cut|shot|film)\.|blender/.test(u) ? 3 : /^map\.(place|skydive|orbit|country|border|island|route|truesize|zoomout)|^hook\./.test(u) ? 2 : /^(map|end)\./.test(u) ? 1.5 : 0.5);
  const pick = sc.map((s, i) => ({ i, v: worth(s.use ?? s.type) + Math.min(ends[i] - s.start, 4) * 0.1 - (i === sc.length - 1 ? 0.6 : 0) })).sort((a, b) => b.v - a.v || a.i - b.i)[0];
  const at = th.at ?? (pick ? sc[pick.i].start + (ends[pick.i] - sc[pick.i].start) * 0.72 : dur * 0.4);
  const title = clean(typeof story.title === 'object' ? story.title?.en : story.title ?? job.project.title), hook = clean(story.data?.hook?.text ?? (story.scenes ?? []).find((s) => /^hook\./.test(s.use ?? ''))?.text), short = (s) => s && s.split(' ').length <= 6;
  const text = th.title ?? (short(title) ? title : short(hook) ? hook : title);
  return { at: +Number(at).toFixed(2), text: thumbLines(text).join('\n') };
}
