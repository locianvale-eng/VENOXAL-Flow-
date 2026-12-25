// Words, arrows, rings and rulers that hold on to the named things of a Blender scene (scene field "labels"). render3d.py writes down
// where every thing and the camera is in each picture (track.json); here that becomes one overlay. No 3D program is needed for it.
export const PIN_FIELDS = ['type', 'at', 'from', 'to', 'text', 'word', 'occ', 'offset', 't', 'dur', 'side', 'color', 'scale', 'unit'];
export const PIN_TYPES = ['label', 'arrow', 'ring', 'ruler'];
const SIDES = ['left', 'right', 'front', 'back', 'none'], UPRIGHT = new Set(['top', 'bottom', 'surface', 'waterline', 'inside', 'center']);
const typeOf = (o) => o.type ?? (o.from && o.to ? 'ruler' : 'label'), c01 = (x) => Math.max(0, Math.min(1, x));

/** what is wrong with "labels", in words. names = the things of the scene when they are known before it is built */
export function pinProblems(list, where, names = null) {
  const out = []; if (list === undefined) return out; if (!Array.isArray(list)) return [`${where}: "labels" is a list such as [{"type":"ruler","from":"island.left","to":"island.right","word":"30"}].`];
  list.forEach((o, i) => {
    const at = `${where}, label ${i + 1}`, type = typeOf(o ?? {}); if (!o || typeof o !== 'object') return out.push(`${at}: is not an object.`);
    for (const k of Object.keys(o)) if (!PIN_FIELDS.includes(k)) out.push(`${at}: does not know "${k}". It takes: ${PIN_FIELDS.join(', ')}.`);
    if (!PIN_TYPES.includes(type)) return out.push(`${at}: "type" is one of ${PIN_TYPES.join(', ')}.`);
    if (type === 'ruler' ? !o.from || !o.to : !o.at) out.push(`${at}: needs ${type === 'ruler' ? '"from" and "to", such as "island.left" and "island.right"' : '"at": the name of a thing, such as "heli" or "island.top"'}.`);
    if (type === 'label' && !String(o.text ?? '').trim()) out.push(`${at}: needs "text".`); if (o.side !== undefined && !SIDES.includes(o.side)) out.push(`${at}: "side" is one of ${SIDES.join(', ')}.`);
    if (names) for (const k of ['at', 'from', 'to']) if (o[k] && !names.includes(String(o[k]).split('.')[0])) out.push(`${at}: there is no "${String(o[k]).split('.')[0]}" in the scene. The things are: ${names.join(', ')}.`);
  });
  return out;
}

/** a point of the world (metres) in picture number f (0 = first): x and y as a share of the picture, and how far away it is */
export function project(track, f, p) {
  const c = track.cam[Math.max(0, Math.min(track.cam.length - 1, f))], d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], on = (k) => d[0] * c[k] + d[1] * c[k + 1] + d[2] * c[k + 2], z = -on(9); if (z < 0.01) return [NaN, NaN, z];
  return [0.5 + on(3) / z / c[12] / track.aspect / 2, 0.5 - on(6) / z / c[12] / 2, z];
}
/** the world point of "thing" or "thing.part" in picture f; `add` = metres to move it, along the axes of the world */
export function pointOf(track, name, f, add = [0, 0, 0]) {
  const [thing, part = 'center'] = String(name).split('.'); let n = track.names[thing]; const all = Object.keys(track.names).join(', ');
  if (!n) throw new Error(`there is no "${thing}" in the scene. The things are: ${all}.`);
  if (part === 'tip' && n.tip) { n = track.names[n.tip]; const a = n.at[Math.min(f, n.at.length - 1)]; return a.map((v, i) => v + add[i]); }
  const h = n.holds[part]; if (!h) throw new Error(`"${thing}" has no "${part}". It has: ${Object.keys(n.holds).join(', ')}.`);
  const a = n.at[Math.min(f, n.at.length - 1)], w = n.turn[Math.min(f, n.turn.length - 1)], s = Math.sin(w), c = Math.cos(w); return [a[0] + h[0] * c - h[1] * s + add[0], a[1] + h[0] * s + h[1] * c + add[1], a[2] + h[2] + add[2]];
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const metres = (d, unit) => (unit === 'km' || (!unit && d >= 9950) ? { value: d / 1000, unit: 'km', dec: d < 99500 ? 1 : 0 } : { value: d, unit: 'm', dec: d < 9.5 ? 1 : 0 });
export const written = (m, k = 1) => `${(m.value * k).toLocaleString('en-US', { minimumFractionDigits: k === 1 && m.value % 1 < 0.05 ? 0 : m.dec, maximumFractionDigits: m.dec })} ${m.unit}`;
/** the length somebody wrote ("30 m wide") must be the real one: [text before, number, text after] */
export function checkedText(text, d) {
  const m = /([\d][\d,.]*)\s*(km|kilomet(?:re|er)s?|m|met(?:re|er)s?)\b/i.exec(text); if (!m) return null;
  const v = Number(m[1].replace(/,/g, '')) * (/^k/i.test(m[2]) ? 1000 : 1); if (Math.abs(v - d) > Math.max(0.06 * d, 0.6)) throw new Error(`says "${m[0]}", but in the scene it is ${written(metres(d))}. Leave "text" out to get the real length, or change the size of the thing.`);
  return { before: text.slice(0, m.index), value: Number(m[1].replace(/,/g, '')), dec: (m[1].split('.')[1] ?? '').length, after: text.slice(m.index + m[1].length) };
}

const size = (text, fs) => { const ls = String(text).split('\n'); return [Math.max(...ls.map((l) => l.length)) * fs * 0.64 + fs * 0.3, ls.length * fs * 1.15]; };
const over = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
const outside = (a, s) => Math.max(0, s.x - a[0]) + Math.max(0, a[0] + a[2] - s.x - s.w) + Math.max(0, s.y - a[1]) + Math.max(0, a[1] + a[3] - s.y - s.h);

/**
 * labels -> overlay items. `safe` = { x, y, w, h } in pixels of a W x H picture: inside the edges and above the captions.
 * `ends` = seconds at which the camera leaves for another view: a label without "dur" stays until the next one.
 * Every place is picked once for the whole time a label is there, so nothing jumps.
 */
export function buildPins(list, track, dur, { W, H, safe, ends = [], where = 'Scene', say = () => {} }) {
  const placed = []; return list.map((o, i) => {
    try {
      const type = typeOf(o), t = Math.max(0, Math.min(dur - 0.3, Number(o.t ?? 0.4))), next = ends.filter((x) => x > t + 0.5).sort((a, b) => a - b)[0] ?? dur, end = Math.min(dur, o.dur ? t + Number(o.dur) : next + (next < dur ? 0.15 : 0)), f0 = Math.floor(t * track.fps + 0.01), f1 = Math.min(track.frames - 1, Math.ceil(end * track.fps)), n = f1 - f0 + 1;
      // the first moments may still be the way there: a place is judged by the rest
      const look = Array.from({ length: Math.min(8, n) }, (_, k, m = Math.min(8, n)) => Math.round(n * 0.35 + ((n - 1) * 0.65 * k) / Math.max(1, m - 1))).filter((k) => k < n), fs = 0.052 * Math.min(W, H) * (o.scale ?? 1), px = (p) => [p[0] * W, p[1] * H], run = (name, add) => Array.from({ length: n }, (_, k) => project(track, f0 + k, pointOf(track, name, f0 + k, add)));
      const near = placed.filter((q) => q.t < end && q.end > t), clash = (b, k) => near.reduce((s, q) => { const g = q.box(f0 + k); return s + (g ? over(b, g) / Math.max(1, Math.min(b[2] * b[3], g[2] * g[3])) : 0); }, 0), base = { type: 'pin3d', kind: type, t, dur: +(end - t).toFixed(3), fps: track.fps, first: f0, safe: { x: safe.x / W, y: safe.y / H, w: safe.w / W, h: safe.h / H }, ...(o.color ? { color: o.color } : {}), ...(o.scale ? { scale: o.scale } : {}) }, r4 = (l) => l.map((p) => (Number.isFinite(p[0]) ? [+p[0].toFixed(4), +p[1].toFixed(4)] : [9, 9]));
      if (type === 'ruler') {
        const mid = f0 + look[look.length >> 1], [ta, pa = 'center'] = o.from.split('.'), [tb, pb = 'center'] = o.to.split('.'), A = pointOf(track, o.from, mid), B = pointOf(track, o.to, mid), up = ta === tb && UPRIGHT.has(pa) && UPRIGHT.has(pb) && pa !== pb;
        let addB = [0, 0, 0]; if (up) addB = [A[0] - B[0], A[1] - B[1], 0]; const d = up ? Math.abs(A[2] - B[2]) : dist(A, B); if (d < 1e-3) throw new Error('"from" and "to" are the same place.');
        if (!track.metres && !o.text) throw new Error('a cut-away has no real metres in it: write the length as "text".');
        let real = metres(d, o.unit), said = null; if (o.text && track.metres) said = checkedText(o.text, d); if (said) real = { value: said.value, dec: said.dec, unit: '' };
        const holds = track.names[ta].holds, W3 = Math.abs((holds.right?.[0] ?? 0) - (holds.left?.[0] ?? 0)), L3 = Math.abs((holds.back?.[1] ?? 0) - (holds.front?.[1] ?? 0)), flat = ta === tb && !up;
        const across = Math.abs(A[0] - B[0]) > Math.abs(A[1] - B[1]), moves = { front: [0, -L3 / 2 - d * 0.1, 0], back: [0, L3 / 2 + d * 0.1, 0], left: [-W3 / 2 - Math.max(W3 * 0.12, d * 0.05), 0, 0], right: [W3 / 2 + Math.max(W3 * 0.12, d * 0.05), 0, 0], none: [0, 0, 0] }, tries = o.side ? [o.side] : up ? ['right', 'left'] : flat ? (across ? ['front', 'back'] : ['left', 'right']) : ['none'];
        const word = o.text ?? written(real), box = size(word, fs * 1.12); let best = null;
        for (const side of tries) for (const turn of [1, -1]) {
          const a = run(o.from, moves[side]), b = run(o.to, moves[side].map((v, k) => v + addB[k])); const boxes = (k) => { const p = px(a[k]), q = px(b[k]); return rulerBox(p, q, box, fs, turn); };
          // the number stands on the far side of the ruler, away from the thing
          let s = turn < 0 ? 0.02 : 0; if (side !== 'none') { const k = look[look.length >> 1], g = boxes(k), p = px(a[k]), q = px(b[k]), c = px(project(track, f0 + k, pointOf(track, ta, f0 + k))), mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; if ((g[0] + g[2] / 2 - mx) * (mx - c[0]) + (g[1] + g[3] / 2 - my) * (my - c[1]) < 0) s += 0.25; }
          for (const k of look) { const g = boxes(k), p = px(a[k]), q = px(b[k]); if (!Number.isFinite(g[0])) { s += 9; continue; } s += outside(g, safe) / W * 6 + (outside([p[0], p[1], 0, 0], safe) + outside([q[0], q[1], 0, 0], safe)) / W * 8 + clash(g, k) * 3; for (const h of ['center', 'top']) if (holds[h]) { const c = px(project(track, f0 + k, pointOf(track, `${ta}.${h}`, f0 + k))); if (c[0] > g[0] && c[0] < g[0] + g[2] && c[1] > g[1] && c[1] < g[1] + g[3]) s += 0.4; } }
          if (!best || s < best.s) best = { s, side, turn, a, b, boxes };
        }
        const cut = look.filter((k) => [best.a[k], best.b[k]].some((p) => !(p[0] > 0.01 && p[0] < 0.99 && p[1] > 0.01 && p[1] < 0.99))).length; if (cut) say(`${where}, label ${i + 1}: a part of the ruler is outside the picture for a while. Take a wider view ("distance": 1.3).`);
        placed.push({ t, end, box: (f) => (f >= f0 && f <= f1 ? best.boxes(f - f0) : null) }); say(`${where}, label ${i + 1}: ruler ${o.from} to ${o.to} = ${track.metres ? written(metres(d)) : word}`);
        return { ...base, a: r4(best.a), b: r4(best.b), ...(best.side !== 'none' ? { a0: r4(run(o.from)), b0: r4(run(o.to, addB)) } : {}), turn: best.turn, value: said ? said.value : track.metres ? real.value : null, dec: real.dec, before: said?.before ?? '', after: said ? said.after : track.metres ? ` ${real.unit}` : word };
      }
      const pts = run(o.at), thing = String(o.at).split('.')[0], holds = track.names[thing].holds, ring = type === 'ring' ? Array.from({ length: n }, (_, k) => { const c = px(pts[k]); return Math.max(0.03, ...['left', 'right', 'top', 'front', 'back'].filter((h) => holds[h] && !String(o.at).includes('.')).map((h) => { const q = px(project(track, f0 + k, pointOf(track, `${thing}.${h}`, f0 + k))); return (Math.hypot(q[0] - c[0], q[1] - c[1]) * 1.18) / W; })); }) : null;
      let off = [0, 0], boxAt = () => null;
      if (o.text) {
        const [bw, bh] = size(o.text, fs), far = (k) => (ring ? ring[k] * W + bh * 0.7 : fs * (type === 'arrow' ? 3.6 : 2.6)); let best = null;
        for (const deg of [-90, -50, -130, -25, -155, 0, 180, 40, 140, 90]) for (const more of [1, 1.8]) {
          const a = (deg * Math.PI) / 180, k0 = look[look.length >> 1], r = far(k0) * more, dx = Math.cos(a) * (r + bw * 0.5 * Math.abs(Math.cos(a))), dy = Math.sin(a) * r, at = (k) => { const p = px(pts[k]); return [p[0] + dx - bw / 2, p[1] + dy - bh / 2, bw, bh]; };
          let s = (more - 1) * 0.12 + Math.abs(deg + 90) / 3000; for (const k of look) { const g = at(k); s += Number.isFinite(g[0]) ? (outside(g, safe) / W) * 6 + clash(g, k) * 3 : 5; for (const h of Object.keys(holds)) { const q = px(project(track, f0 + k, pointOf(track, `${thing}.${h}`, f0 + k))); if (q[0] > g[0] && q[0] < g[0] + bw && q[1] > g[1] && q[1] < g[1] + bh) s += 0.05; } }
          if (!best || s < best.s) best = { s, d: [dx, dy], at };
        }
        off = [best.d[0] / W, best.d[1] / W]; boxAt = best.at;
      }
      placed.push({ t, end, box: (f) => (f >= f0 && f <= f1 ? boxAt(f - f0) : null) }); const gone = look.filter((k) => !(pts[k][0] > 0 && pts[k][0] < 1 && pts[k][1] > 0 && pts[k][1] < 1)).length; if (gone > look.length / 2) say(`${where}, label ${i + 1}: "${o.at}" is outside the picture most of the time.`);
      return { ...base, a: r4(pts), off: off.map((v) => +v.toFixed(4)), ...(o.text ? { text: String(o.text) } : {}), ...(ring ? { r: ring.map((v) => +c01(v).toFixed(4)) } : {}) };
    } catch (e) { throw new Error(`${where}, label ${i + 1}: ${e.message}`); }
  });
}
/** where the number of a ruler stands: beside its middle (the same rule as in src/engine/pin3d.ts) */
export function rulerBox(p, q, [bw, bh], fs, turn) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (-(q[1] - p[1]) / L) * turn, ny = ((q[0] - p[0]) / L) * turn, r = fs * 0.55 + (Math.abs(nx) * bw + Math.abs(ny) * bh) / 2; return [(p[0] + q[0]) / 2 + nx * r - bw / 2, (p[1] + q[1]) / 2 + ny * r - bh / 2, bw, bh]; }
/** sounds that go with them */
export const pinSounds = (items) => items.flatMap((x) => (x.kind === 'ruler' ? [{ t: x.t, kind: 'ruler' }, ...[1, 2, 3, 4, 5].map((k) => ({ t: x.t + k * 0.14, kind: 'tick' })), { t: x.t + 0.85, kind: 'number' }] : [{ t: x.t, kind: { arrow: 'arrow', ring: 'ring' }[x.kind] ?? 'key' }]));
