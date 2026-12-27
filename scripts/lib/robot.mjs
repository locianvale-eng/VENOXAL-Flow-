// Robot check: names the scenes that will look mechanical, from the job file alone and before anything is rendered.
// The limits are the measured ones of docs/tools-geo.md (88 map Shorts). Pure functions; the camera comes from planMap (scripts/robot.mjs).
export const LIMITS = { speed: 4.2, still: 0.5, together: 0.09, quiet: 4.2, crowd: 5, crowdIn: 1.5, sameWay: 2, life: 1.2, firstMove: 0.6, firstThing: 2.2, cutsPerMinute: 8, moveShare: 0.6 };
const NATURAL = '"natural": true (scene or story)';
const name = (x) => (Array.isArray(x) ? x.map((n) => (typeof n === 'number' ? +n.toFixed(1) : n)).join(', ') : String(x));

/** everything that comes into a map scene: when, what, how */
export function arrivals(spec) {
  const out = [], add = (t, what, way, until) => out.push({ t: +Number(t).toFixed(3), what, way, ...(typeof until === 'number' ? { until } : {}) });
  for (const h of spec.highlights ?? []) add(h.t ?? 0, name(h.place), `country:${h.enter ?? (h.look === 'flag' ? 'pop' : h.look ?? 'glow')}`, h.until);
  for (const p of spec.pins ?? []) if (!p.copy) add(p.t ?? 0.4, `pin ${name(p.label || p.at)}`, 'pin', p.until);
  for (const e of spec.elements ?? []) if (!['year', 'countdown'].includes(e.type) && !e.copy) add(e.t ?? 0.4, `${e.type}${e.text || e.name || e.place || e.at ? ` ${name(e.text ?? e.name ?? e.place ?? e.at)}` : ''}`, e.type, e.until);
  for (const r of spec.routes ?? []) add(r.t ?? 0.6, `route ${name(r.points?.[0] ?? '')} to ${name(r.points?.at(-1) ?? '')}`, 'route', r.until);
  return out.filter((a) => Number.isFinite(a.t)).sort((a, b) => a.t - b.t);
}
/** moments at which something that is there already does something new: a sticker is struck out, answers a word or arrives, the land of a realm changes */
export const answers = (spec) => (spec.elements ?? []).flatMap((e) => (e.type === 'character' ? (e.acts ?? []).map((a) => a.t) : e.type === 'sticker' ? [e.ban, e.react, e.to !== undefined && !e.trail ? (e.t ?? 0.4) + (e.dur ?? 1.6) : undefined] : e.type === 'realm' && e.to !== undefined ? [(e.t ?? 0.4) + (e.dur ?? 2)] : [])).filter((t) => typeof t === 'number');
/** zooms in a camera path (rows: {t, zoom, px}): from, to, seconds, factor and top speed */
export function zooms(rows) {
  const out = []; let cur = null; const close = () => { if (cur && Math.abs(cur.dz) > 0.6) out.push(cur); cur = null; };
  for (let i = 1; i < rows.length; i++) { const dt = rows[i].t - rows[i - 1].t, v = (rows[i].zoom - rows[i - 1].zoom) / dt; if (Math.abs(v) < 0.18) { close(); continue; } if (!cur || Math.sign(v) !== Math.sign(cur.dz)) { close(); cur = { from: rows[i - 1].t, to: rows[i].t, dz: 0, top: 0, at: rows[i].t }; } cur.dz += v * dt; cur.to = rows[i].t; if (Math.abs(v) > cur.top) { cur.top = Math.abs(v); cur.at = rows[i].t; } }
  close(); return out;
}
const s1 = (x) => x.toFixed(1);
/** one scene: list of { t, says, fix } */
export function judgeScene(s) {
  const bad = [], say = (t, says, fix) => bad.push({ t: +(s.start + t).toFixed(1), says, fix }), a = s.arrivals ?? [], rows = s.rows ?? [], dur = s.dur;
  for (const z of zooms(rows)) { const x = 2 ** Math.abs(z.dz), need = 0.5 + 0.35 * Math.abs(z.dz), took = z.to - z.from; if (z.top > LIMITS.speed * 1.05) say(z.at, `the camera zooms x${x < 10 ? s1(x) : Math.round(x)} in ${s1(took)} s, too fast (${s1(z.top)} doublings a second, natural is at most ${LIMITS.speed})`, NATURAL); else if (took < need * 0.55) say(z.from, `a zoom of x${s1(x)} takes only ${s1(took)} s, natural is about ${s1(need)} s`, NATURAL); }
  let run = 0, from = 0, worst = 0, at = 0; for (let i = 1; i < rows.length; i++) { if (rows[i].px < 2) { if (!run) from = rows[i - 1].t; run = rows[i].t - from; if (run > worst) { worst = run; at = from; } } else run = 0; }
  if (worst > LIMITS.still) say(at, `the camera stands quite still for ${s1(worst)} s`, NATURAL);
  if (!s.joined && rows.length && dur > 2) { const first = rows.find((r) => r.px > 12); if (!first || first.t > Math.max(LIMITS.firstMove, dur * 0.3)) say(0, `the camera only starts after ${s1(first?.t ?? dur)} s`, NATURAL); }
  for (let i = 0; i < a.length; ) { let j = i + 1; while (j < a.length && a[j].t - a[j - 1].t < LIMITS.together) j++; if (j - i > 1) say(a[i].t, `${j - i} things come at the same instant (${a.slice(i, j).map((x) => x.what).slice(0, 4).join(', ')}${j - i > 4 ? ' ...' : ''})`, NATURAL); i = j; }
  for (let i = 0; i + 3 < a.length; i++) { let j = i + 1; const g = a[j].t - a[i].t; if (g < LIMITS.together) continue; while (j + 1 < a.length && Math.abs(a[j + 1].t - a[j].t - g) < 0.012) j++; if (j - i >= 3) { say(a[i].t, `${j - i + 1} things come in exactly equal steps of ${g.toFixed(2)} s, like a machine`, 'leave "t" out so that each comes on its spoken word, or write uneven times'); i = j; } }
  { const c = a.filter((x) => x.way.startsWith('country:')); for (let i = 0; i < c.length; ) { let j = i + 1; while (j < c.length && c[j].way === c[i].way) j++; if (j - i > LIMITS.sameWay) say(c[i + LIMITS.sameWay].t, `${j - i} countries in a row come in the same way (${c[i].way.slice(8)})`, `${NATURAL}, or "enter" on some of them`); i = j; } }
  for (let i = 0; i < a.length; i++) { const n = a.filter((x) => x.t >= a[i].t && x.t < a[i].t + LIMITS.crowdIn).length; if (n > LIMITS.crowd) { say(a[i].t, `${n} new things within ${LIMITS.crowdIn} s, nobody can follow`, 'show fewer, or spread them over the words'); break; } }
  for (const x of a) if (x.until !== undefined && x.until - x.t < LIMITS.life && x.until < dur) say(x.t, `${x.what} is gone after ${s1(x.until - x.t)} s`, 'at least 1.6 s on the picture ("until" later)');
  if (rows.length && dur > 2.5) { const marks = [0, ...a.map((x) => x.t), ...(s.styles ?? []), ...(s.extra ?? [])].filter((t) => t < dur).sort((x, y) => x - y); marks.push(dur); let gap = 0, g0 = 0; for (let i = 1; i < marks.length; i++) if (marks[i] - marks[i - 1] > gap) { gap = marks[i] - marks[i - 1]; g0 = marks[i - 1]; } if (gap > LIMITS.quiet) say(g0, `nothing new for ${s1(gap)} s`, 'add an element on a spoken word (name, arrow, ruler, count), or make the scene shorter'); }
  return bad;
}
/** the whole video. scenes: [{ n, use, start, dur, joined, rows, arrivals, styles, places }]; places = what placeCheck.mjs found */
export function judge(scenes) {
  const list = scenes.map((s) => ({ n: s.n, use: s.use, start: s.start, problems: s.rows ? [...judgeScene(s), ...(s.places ?? [])] : [] })), total = scenes.length ? Math.max(...scenes.map((s) => s.start + s.dur)) : 0, notes = [];
  const cuts = scenes.filter((s, i) => i && !s.joined).length, perMin = total ? (cuts / total) * 60 : 0; if (cuts > 3 && perMin > LIMITS.cutsPerMinute) notes.push(`${cuts} cuts in ${Math.round(total)} s (${s1(perMin)} a minute, the measured Shorts have about 2): let maps follow each other without a transition, or use one map.flight`);
  const maps = scenes.filter((s) => s.rows), arr = maps.flatMap((s) => (s.arrivals ?? []).filter((a) => a.t < s.dur).map((a) => ({ a, s }))), moving = arr.filter(({ a, s }) => { const r = s.rows.reduce((x, y) => (Math.abs(y.t - a.t) < Math.abs(x.t - a.t) ? y : x), s.rows[0]); return r && r.px > 60; }).length;
  if (arr.length >= 6 && moving / arr.length < 0.25) notes.push(`only ${Math.round((100 * moving) / arr.length)} % of the things come while the camera moves (measured: 45 to 65 %)`);
  const robotic = list.filter((s) => s.problems.length); return { scenes: list, robotic: robotic.length, of: maps.length, notes, score: maps.length ? Math.round(100 * (1 - robotic.reduce((a, s) => a + Math.min(1, s.problems.length / 3), 0) / maps.length)) : 100 };
}
/** text for people */
export function report(r) {
  const out = [r.robotic ? `robot check: ${r.robotic} of ${r.of} map scenes look mechanical (${r.score} of 100)` : `robot check: all ${r.of} map scenes move naturally (${r.score} of 100)`];
  for (const s of r.scenes) if (s.problems.length) { out.push(`✖ scene ${s.n} (${s.use}):`); for (const p of s.problems) out.push(`    ${p.t.toFixed(1)} s  ${p.says}`); const f = [...new Set(s.problems.map((p) => p.fix))]; out.push(`    fix: ${f.filter((x) => !f.some((y) => y !== x && y.startsWith(x))).join('; ')}`); }
  for (const n of r.notes) out.push(`· ${n}`); return out.join('\n');
}
