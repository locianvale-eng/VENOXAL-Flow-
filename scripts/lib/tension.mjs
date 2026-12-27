// "opens" and "closes" of a scene: which question a scene raises in the viewer's head and which one it answers. The first one is the main question.
//   { "say": "Why has nobody ever crossed it?", "opens": "crossed" } ... { "say": "Because it moves.", "closes": "crossed" }
// From second 2 until the last 15 % one question must always be open, the main one closes at the end, and no 10 s go by without a new one.
export const RULES = { from: 2, end: 0.85, gap: 10, mainFrom: 0.6 };
const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]).map(String);
/** scenes with opens/closes + their sentences ({text,start,end}) -> [{ name, from, to }] (to = null: never answered) */
export function questionsOf(scenes, starts, ends, sentences) {
  const out = [], bad = []; scenes.forEach((s, i) => {
    const said = sentences[i] ?? [], ask = said.find((x) => /\?$/.test(x.text.trim())) ?? said[0]; for (const q of list(s.opens)) { if (out.some((x) => x.name === q)) bad.push(`scene ${i + 1}: "${q}" was already opened`); else out.push({ name: q, from: +(ask?.end ?? starts[i] + 0.8).toFixed(2), to: null, scene: i + 1 }); }
    for (const q of list(s.closes)) { const x = out.find((y) => y.name === q); if (!x) bad.push(`scene ${i + 1} closes "${q}", but no scene before it opens it${out.length ? ` (open: ${out.map((y) => y.name).join(', ')})` : ''}`); else { x.to = +((said.at(-1)?.end ?? ends[i])).toFixed(2); x.closed = i + 1; } } });
  return { questions: out, bad };
}
/** what is wrong with the tension, in words and seconds */
export function judgeTension(questions, total) {
  if (!questions.length) return []; const out = [], q = [...questions].sort((a, b) => a.from - b.from), main = q[0], to = (x) => x.to ?? total, s = (t) => `${t.toFixed(1)} s`, stop = total * RULES.end;
  if (main.from > RULES.from + 1.5) out.push(`the first question is only asked at ${s(main.from)}; ask it in the first ${RULES.from + 1} s`);
  let t = Math.max(RULES.from, Math.min(main.from, RULES.from + 1.5)); while (t < stop) { const now = q.filter((x) => x.from <= t + 0.6 && to(x) > t + 1e-6); if (now.length) { t = Math.max(...now.map(to)); continue; } const next = q.find((x) => x.from > t)?.from ?? stop, end = Math.min(next, stop); if (end - t > 0.8) out.push(`no question is open from ${s(t)} to ${s(end)}: the viewer has no reason to stay there. Open the next one before you answer the last`); t = Math.max(end, t + 0.1); }
  if (main.to === null) out.push(`the main question "${main.name}" is never answered; put "closes": "${main.name}" on the scene that answers it`); else if (main.to < total * RULES.mainFrom) out.push(`the main question "${main.name}" is already answered at ${s(main.to)} of ${s(total)}; keep it for the end`);
  for (const x of q.slice(1)) if (x.to === null) out.push(`"${x.name}" (scene ${x.scene}) is never answered`);
  const marks = [...q.map((x) => x.from), stop]; for (let i = 1; i < marks.length; i++) if (marks[i] - marks[i - 1] > RULES.gap + 0.05) out.push(`${(marks[i] - marks[i - 1]).toFixed(0)} s without a new question (${s(marks[i - 1])} to ${s(marks[i])}); at most ${RULES.gap} s`);
  return out;
}
/** one line per question, to see the curve */
export function drawTension(questions, total, width = 40) { const at = (t) => Math.max(0, Math.min(width, Math.round((t / total) * width))); return questions.map((x) => `  ${' '.repeat(at(x.from))}${'█'.repeat(Math.max(1, at(x.to ?? total) - at(x.from)))}${' '.repeat(Math.max(0, width - Math.max(at(x.to ?? total), at(x.from) + 1)))} ${x.name}`); }
