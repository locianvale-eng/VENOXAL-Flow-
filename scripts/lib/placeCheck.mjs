// Is the spoken place in the picture when it is spoken, and large enough? From the job file alone, before anything is rendered (called by the robot check).
// Also: stickers on each other and under the captions, from what the renderer noted (called by the look check). Pure functions.
const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), bare = (s) => String(s).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/['’]s$/, '');
/** seconds a place may come after its word; one that is the very first word of a scene which flies there from the last one needs the flight; smallest share of the picture width */
export const PLACE = { late: 0.5, flight: 2.6, opening: 1.2, small: 0.06, step: 0.1 };

/** places spoken: words [{ text, t }], known(name) -> place or null; the longest name wins ("South Korea" before "Korea") */
export function spokenPlaces(words, known) {
  const out = []; for (let i = 0; i < words.length; i++) for (let n = Math.min(3, words.length - i); n > 0; n--) {
    const part = words.slice(i, i + n); if (!/^\p{Lu}/u.test(bare(part[0].text)) || !/^\p{Lu}/u.test(bare(part.at(-1).text)) || part.slice(0, -1).some((w) => /[.,!?;:]$/.test(w.text))) continue;
    const name = part.map((w) => bare(w.text)).join(' '), p = known(name); if (!p) continue; out.push({ name, t: part[0].t, place: p }); i += n - 1; break;
  }
  return out;
}
/** all texts and coordinates of a scene: only a place that the scene is about is expected in the picture */
function about(spec) {
  const names = new Set(), spots = []; const walk = (o, d = 0) => { if (d > 7 || o === null || o === undefined) return; if (typeof o === 'string') { names.add(norm(o)); return; } if (Array.isArray(o)) { if (o.length === 2 && o.every((x) => typeof x === 'number')) spots.push(o); else o.forEach((x) => walk(x, d + 1)); return; } if (typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!['after', 'from', 'seed', 'credits'].includes(k)) walk(v, d + 1); };
  for (const k of ['camera', 'highlights', 'pins', 'labels', 'elements', 'ride', 'routes', 'place']) walk(spec?.[k]); return { names, spots };
}
const far = ([a, b], [c, d]) => { const r = Math.PI / 180, q = Math.sin(b * r) * Math.sin(d * r) + Math.cos(b * r) * Math.cos(d * r) * Math.cos((a - c) * r); return 6371 * Math.acos(Math.min(1, Math.max(-1, q))); };
/** how much of a place is seen at one moment: { inside: its middle or a good part is in the picture, wide: its width as a share of the picture } */
export function seen(view, points, middle, W, H) {
  const m = view.at(middle), on = (q) => q && q[0] >= 0 && q[0] <= W && q[1] >= 0 && q[1] <= H, q = points.map((p) => view.at(p)).filter(Boolean), inn = q.filter(on).length; if (!q.length) return { inside: !!on(m), wide: 0 };
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / W; const n = view.at([middle[0], middle[1] + (middle[1] > 80 ? -0.5 : 0.5)]), deg = m && n ? Math.hypot(n[0] - m[0], n[1] - m[1]) * 2 : 0;
  return { inside: !!on(m) || (points.length > 2 && inn / points.length > 0.35), wide, near: deg > W / 60 };   // near: a town means nothing on half a globe
}
/**
 * scenes: [{ n, start, dur, joined, spec, view(t), W, H }], words of the whole video, known(name) -> { name, lonLat, points, area }
 * -> [{ n, t, says, fix }], t in seconds of the video
 */
export function placeProblems(scenes, words, known) {
  const out = [];
  for (const s of scenes) {
    if (!s.view) continue; const ab = about(s.spec), done = new Set();
    for (const w of spokenPlaces(words.filter((x) => x.t >= s.start - 0.05 && x.t < s.start + s.dur - 0.3), known)) {
      const p = w.place, key = norm(p.name); if (done.has(key)) continue; done.add(key);
      if (![...ab.names].some((n) => n === key || n === norm(w.name)) && !ab.spots.some((q) => far(q, p.lonLat) < Math.max(60, (p.km ?? 0) / 2))) continue;
      const t0 = Math.max(0, w.t - s.start), first = s.joined && t0 < PLACE.opening, free = first ? PLACE.flight : PLACE.late; let came = null, big = 0, bigAt = null;
      for (let t = t0; t < s.dur; t += PLACE.step) { const v = seen(s.view(t), p.points, p.lonLat, s.W, s.H); if (v.inside) { came ??= t; if (v.wide > big) big = v.wide; if (bigAt === null && (p.area ? v.wide >= PLACE.small : v.near)) bigAt = t; } }
      const late = came === null ? null : (bigAt ?? came) - t0;
      if (came === null) out.push({ n: s.n, t: w.t, says: `"${w.name}" is spoken, but the camera never shows it in this scene`, fix: 'let the camera fly there ("place", or a key with "word")' });
      else if (late > free + 0.05) out.push({ n: s.n, t: w.t, says: `"${w.name}" is spoken ${late.toFixed(1)} s before it can be seen${came - t0 > PLACE.late ? '' : ' large enough'}`, fix: first ? 'say the place later in this scene, or let the flight begin in the scene before' : 'put "word" on the camera key of this place (it arrives on the word)' });
      else if (p.area && bigAt === null) out.push({ n: s.n, t: w.t, says: `"${w.name}" is only ${Math.max(1, Math.round(big * 100))} % of the picture wide, too small to see`, fix: 'fly closer ("zoom" or "width"), or mark it with a pin' });
    }
  }
  return out;
}

const area = (b) => Math.max(1e-9, b.w * b.h), over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** stickers of one frame: [{ name, x, y, w, h, a }] as shares of the picture; caps = lines of the captions. The see-through rim of a sticker does not count */
export function stickerHits(stickers, caps) {
  const S = (stickers ?? []).filter((s) => s.a > 0.5 && s.w > 0), core = (s) => ({ x: s.x + s.w * 0.12, y: s.y + s.h * 0.12, w: s.w * 0.76, h: s.h * 0.76 }), out = [];
  S.forEach((a, i) => { const A = core(a);
    for (const b of S.slice(i + 1)) if (over(A, core(b)) > 0.12 * Math.min(area(A), area(core(b)))) out.push({ kind: 'stickers overlap', key: `${a.name}|${b.name}`, text: `the stickers ${a.name} and ${b.name} lie on each other`, box: a });
    const hid = caps.reduce((n, c) => n + over(A, c), 0) / area(A); if (hid > 0.15) out.push({ kind: 'sticker under captions', key: a.name, text: `the sticker ${a.name} lies under the captions`, box: a }); });
  return out;
}
