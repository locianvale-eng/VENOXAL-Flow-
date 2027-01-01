// Work on a GLB file without Blender: read and write it, pack loose files into it, make its pictures smaller, and turn and scale it as a whole.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const pad4 = (b, fill = 0) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
export function readGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) throw new Error('this is not a GLB file');
  const n = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + n)), at = 20 + n;
  return { json, bin: at + 8 <= buf.length ? Buffer.from(buf.subarray(at + 8, at + 8 + buf.readUInt32LE(at))) : Buffer.alloc(0) };
}
export function writeGlb({ json, bin }) {
  const b = pad4(bin); if (b.length) { json.buffers = [{ byteLength: b.length }]; } else delete json.buffers;
  const j = pad4(Buffer.from(JSON.stringify(json)), 0x20), head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + j.length + (b.length ? 8 + b.length : 0), 8); head.writeUInt32LE(j.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  if (!b.length) return Buffer.concat([head, j]); const h2 = Buffer.alloc(8); h2.writeUInt32LE(b.length, 0); h2.writeUInt32LE(0x004e4942, 4); return Buffer.concat([head, j, h2, b]);
}
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ktx2': 'image/ktx2' };
/** every buffer view again, one after the other; `swap` = { view index: new bytes } */
function repack(json, chunk, swap = {}) {
  const out = []; let at = 0;
  for (const [i, v] of (json.bufferViews ?? []).entries()) { const data = pad4(swap[i] ?? chunk(v)); v.buffer = 0; v.byteOffset = at; v.byteLength = (swap[i] ?? chunk(v)).length; out.push(data); at += data.length; }
  return Buffer.concat(out);
}
/** a .gltf or .glb with loose files beside it -> one file. `read(uri)` gives the bytes of a loose file */
export function packGlb({ json, bin }, read) {
  const bytes = (uri) => (/^data:/.test(uri) ? Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64') : read(decodeURIComponent(uri)));
  const bufs = (json.buffers ?? []).map((b) => (b.uri ? bytes(b.uri) : bin)); json.bufferViews ??= []; const swap = {};
  for (const im of json.images ?? []) if (im.uri) { im.mimeType ??= /^data:([^;,]+)/.exec(im.uri)?.[1] ?? MIME[path.extname(im.uri).toLowerCase()] ?? 'image/png'; swap[json.bufferViews.length] = bytes(im.uri); delete im.uri; im.bufferView = json.bufferViews.length; json.bufferViews.push({ buffer: 0 }); }
  if (!json.bufferViews.length) delete json.bufferViews;
  return { json, bin: repack(json, (v) => bufs[v.buffer ?? 0].subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), swap) };
}
/** pictures not larger than `max` pixels a side; those that need no see-through part become JPEG */
export function shrinkImages({ json, bin }, max = 1024, quality = 4) {
  const see = new Set(); for (const m of json.materials ?? []) if (m.alphaMode && m.alphaMode !== 'OPAQUE') { const t = json.textures?.[m.pbrMetallicRoughness?.baseColorTexture?.index]; if (t) see.add(t.source); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-')), swap = {};
  try {
    for (const [i, im] of (json.images ?? []).entries()) {
      if (im.bufferView === undefined || !/^image\/(png|jpeg)$/.test(im.mimeType ?? '')) continue; const v = json.bufferViews[im.bufferView], data = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), png = see.has(i) && im.mimeType === 'image/png';
      const a = path.join(dir, `a${i}`), b = path.join(dir, `b${i}.${png ? 'png' : 'jpg'}`); fs.writeFileSync(a, data);
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-vf', `scale='min(${max},iw)':'min(${max},ih)':force_original_aspect_ratio=decrease`, ...(png ? [] : ['-q:v', String(quality), '-pix_fmt', 'yuvj444p']), '-frames:v', '1', b]); if (r.status !== 0 || !fs.existsSync(b)) continue;
      const small = fs.readFileSync(b); if (small.length < data.length) { swap[im.bufferView] = small; im.mimeType = png ? 'image/png' : 'image/jpeg'; }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return { json, bin: repack(json, (v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), swap) };
}

// 4x4 matrices, column by column as in the file
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const at = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
function local(n) {
  if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [p, q, r] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1];
}
const TYPE = { 5120: ['readInt8', 1, 127], 5121: ['readUInt8', 1, 255], 5122: ['readInt16LE', 2, 32767], 5123: ['readUInt16LE', 2, 65535], 5125: ['readUInt32LE', 4, 1], 5126: ['readFloatLE', 4, 1] }, SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** numbers of one accessor, one list per entry; null when they are packed in a way only Blender or the browser reads */
function numbers({ json, bin }, i) {
  const a = json.accessors?.[i], v = json.bufferViews?.[a?.bufferView]; if (!a || !v || a.sparse || v.extensions) return null;
  const [read, size, top] = TYPE[a.componentType], n = SIZE[a.type], step = v.byteStride || size * n, from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float64Array(a.count * n);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = bin[read](from + k * step + c * size) / (a.normalized ? top : 1); return out;
}
/** the box around everything that is drawn: { lo, hi } in the units of the file */
export function boxOf(glb) {
  const { json } = glb, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], world = [], add = (p) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }, roots = json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_, i) => i), todo = [];
  const walk = (i, m) => { const n = json.nodes[i]; world[i] = mul(m, local(n)); if (n.mesh !== undefined) todo.push(i); for (const c of n.children ?? []) walk(c, world[i]); }; for (const r of roots) walk(r, ID);
  for (const i of todo) { const n = json.nodes[i], skin = n.skin !== undefined && json.skins[n.skin], ibm = skin && numbers(glb, skin.inverseBindMatrices), bones = skin && skin.joints.map((j, k) => mul(world[j] ?? ID, ibm ? [...ibm.slice(k * 16, k * 16 + 16)] : ID));
    for (const p of json.meshes[n.mesh].primitives) {
      const pos = p.extensions?.KHR_draco_mesh_compression ? null : numbers(glb, p.attributes.POSITION), a = json.accessors[p.attributes.POSITION], J = bones && pos && numbers(glb, p.attributes.JOINTS_0), W = bones && pos && numbers(glb, p.attributes.WEIGHTS_0);
      if (!pos) { if (!a?.min) continue; for (let k = 0; k < 8; k++) add(at(world[i], ...[0, 1, 2].map((c) => (k >> c & 1 ? a.max : a.min)[c]))); continue; }
      for (let k = 0; k < pos.length; k += 3) { if (!J || !W) { add(at(world[i], pos[k], pos[k + 1], pos[k + 2])); continue; } const q = [0, 0, 0], v = (k / 3) * 4; for (let w = 0; w < 4; w++) if (W[v + w]) { const t = at(bones[J[v + w]], pos[k], pos[k + 1], pos[k + 2]); for (let c = 0; c < 3; c++) q[c] += t[c] * W[v + w]; } add(q); }
    } }
  if (!Number.isFinite(lo[0])) throw new Error('there is no shape in this file'); return { lo, hi };
}
const AXIS = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };
/** turns the whole model so that it looks along +Z with +Y up, makes its longest side `lengthM` metres (0 = keeps its size; tall: its height) and puts it on the ground in the middle. Movements and skeletons go along */
export function place(glb, { front = '+z', up = '+y', lengthM = 0, tall = false } = {}) {
  const { json } = glb, f = AXIS[front], u = AXIS[up]; if (!f || !u || f.some((x, i) => x && u[i])) throw new Error(`front ${front} and up ${up} do not go together`);
  const s = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]], turn = [s[0], u[0], f[0], 0, s[1], u[1], f[1], 0, s[2], u[2], f[2], 0, 0, 0, 0, 1];
  const b = boxOf(glb), c = Array.from({ length: 8 }, (_, k) => at(turn, ...[0, 1, 2].map((i) => (k >> i & 1 ? b.hi : b.lo)[i]))), lo = [0, 1, 2].map((i) => Math.min(...c.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...c.map((p) => p[i]))), long = tall ? hi[1] - lo[1] : Math.max(...hi.map((h, i) => h - lo[i])), k = lengthM ? lengthM / long : 1;
  const matrix = turn.map((x) => x * k); matrix[12] = (-(lo[0] + hi[0]) / 2) * k; matrix[13] = -lo[1] * k; matrix[14] = (-(lo[2] + hi[2]) / 2) * k; matrix[15] = 1;
  const scene = (json.scenes ??= [{ nodes: json.nodes.map((_, i) => i) }])[json.scene ?? 0], same = matrix.every((x, i) => Math.abs(x - ID[i]) < 1e-6);
  if (!same) { json.nodes.push({ name: 'placed', children: scene.nodes, matrix: matrix.map((x) => +x.toPrecision(9)) }); scene.nodes = [json.nodes.length - 1]; }
  return { size: hi.map((h, i) => +((h - lo[i]) * k).toPrecision(4)), scale: k };
}
export const triangles = ({ json }) => (json.meshes ?? []).flatMap((m) => m.primitives).reduce((n, p) => n + ((p.mode ?? 4) === 4 ? json.accessors[p.indices ?? p.attributes.POSITION].count / 3 : 0), 0);

/** unpacks Draco shapes (NASA's models): Blender cannot read them everywhere. Other packings that only a browser opens are refused */
export async function unpackShapes(glb) {
  const { json, bin } = glb, need = json.extensionsRequired ?? [], no = need.find((x) => /meshopt|basisu/.test(x)); if (no) throw new Error(`the model is packed with ${no}, which Blender cannot open`);
  if (!(json.extensionsUsed ?? []).includes('KHR_draco_mesh_compression')) return glb;
  const file = path.resolve(import.meta.dirname, '../../node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js'), module = { exports: {} }; new Function('module', 'exports', 'require', '__dirname', '__filename', fs.readFileSync(file, 'utf8'))(module, module.exports, () => fs, path.dirname(file), file);
  const draco = await new Promise((ok) => { const m = module.exports({ onModuleLoaded: (d) => ok({ d }) }); m?.then?.((d) => ok({ d: d ?? m })); }).then((x) => x.d), decoder = new draco.Decoder(), parts = [bin.length % 4 ? pad4(bin) : bin]; let end = parts[0].length;
  const keep = (data) => { const b = pad4(Buffer.from(data.buffer, data.byteOffset, data.byteLength)); json.bufferViews.push({ buffer: 0, byteOffset: end, byteLength: data.byteLength }); parts.push(b); end += b.length; return json.bufferViews.length - 1; }, done = new Map(), gone = new Set();
  for (const p of (json.meshes ?? []).flatMap((m) => m.primitives)) {
    const x = p.extensions?.KHR_draco_mesh_compression; if (!x) continue; const v = json.bufferViews[x.bufferView], data = new Int8Array(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0), v.byteLength), mesh = new draco.Mesh(), st = decoder.DecodeArrayToMesh(data, data.byteLength, mesh); if (!st.ok()) throw new Error(`the packed shape could not be read: ${st.error_msg()}`);
    gone.add(x.bufferView); const n = mesh.num_points(), faces = mesh.num_faces();
    for (const [name, id] of Object.entries(x.attributes)) { const a = json.accessors[p.attributes[name]]; if (done.has(p.attributes[name])) continue; done.set(p.attributes[name], 1); const at = decoder.GetAttributeByUniqueId(mesh, id), [C, T] = { 5126: [Float32Array, draco.DT_FLOAT32], 5121: [Uint8Array, draco.DT_UINT8], 5123: [Uint16Array, draco.DT_UINT16], 5120: [Int8Array, draco.DT_INT8], 5122: [Int16Array, draco.DT_INT16] }[a.componentType], size = n * at.num_components() * C.BYTES_PER_ELEMENT, ptr = draco._malloc(size); decoder.GetAttributeDataArrayForAllPoints(mesh, at, T, size, ptr);
      const raw = new C(draco.HEAPU8.slice(ptr, ptr + size).buffer), w = at.num_components() * C.BYTES_PER_ELEMENT, step = Math.ceil(w / 4) * 4; draco._free(ptr); let out = raw; if (step !== w) { const from = new Uint8Array(raw.buffer); out = new Uint8Array(n * step); for (let k = 0; k < n; k++) out.set(from.subarray(k * w, k * w + w), k * step); } a.bufferView = keep(out); a.byteOffset = 0; a.count = n; if (step !== w) json.bufferViews[a.bufferView].byteStride = step; }
    const size = faces * 12, ptr = draco._malloc(size); decoder.GetTrianglesUInt32Array(mesh, size, ptr); const ix = json.accessors[p.indices]; if (ix) { ix.bufferView = keep(new Uint32Array(draco.HEAPU8.slice(ptr, ptr + size).buffer)); ix.byteOffset = 0; ix.componentType = 5125; ix.count = faces * 3; } draco._free(ptr); draco.destroy(mesh);
    delete p.extensions.KHR_draco_mesh_compression; if (!Object.keys(p.extensions).length) delete p.extensions;
  }
  draco.destroy(decoder); for (const k of ['extensionsUsed', 'extensionsRequired']) if (json[k]) { json[k] = json[k].filter((e) => e !== 'KHR_draco_mesh_compression'); if (!json[k].length) delete json[k]; }
  const all = Buffer.concat(parts); return { json, bin: repack(json, (v) => all.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), Object.fromEntries([...gone].map((i) => [i, Buffer.alloc(4)]))) };
}

/** every drawn piece: { node, prim, world, points (where it stands in the scene), index (three corners for each triangle) }; null when a piece cannot be read here or is bent by a skeleton */
export function meshes(glb) {
  const { json } = glb, out = [], roots = json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_, i) => i); let bad = false;
  const walk = (i, m) => { const n = json.nodes[i], world = mul(m, local(n)); if (n.mesh !== undefined) for (const prim of json.meshes[n.mesh].primitives) { const pos = prim.extensions?.KHR_draco_mesh_compression ? null : numbers(glb, prim.attributes.POSITION), ix = prim.indices === undefined ? null : numbers(glb, prim.indices); if (!pos || n.skin !== undefined || prim.targets || (prim.mode ?? 4) !== 4 || (prim.indices !== undefined && !ix)) { bad = true; continue; }
    out.push({ node: i, prim, world, points: Array.from({ length: pos.length / 3 }, (_, k) => at(world, pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2])), index: ix ? Array.from(ix) : Array.from({ length: pos.length / 3 }, (_, k) => k) }); } for (const c of n.children ?? []) walk(c, world); };
  for (const r of roots) walk(r, ID); return bad ? null : out;
}
/**
 * Cuts parts out of the model and lets them turn for ever, in one clip "Move" of `seconds`.
 * parts: [{ name, center, axis [x, y, z], turns (whole ones in the clip), tris: [[piece, triangle], ...], stay: those of them that the body keeps as well }], pieces as in meshes()
 */
export function turnParts(glb, parts, { seconds = 0.7 } = {}) {
  const { json } = glb, list = meshes(glb), chunks = [pad4(glb.bin)]; let end = chunks[0].length; if (!list || json.animations?.length) throw new Error('the model has movements or a skeleton already');
  const keep = (data, type, componentType, count, more = {}) => { const b = pad4(Buffer.from(data.buffer, data.byteOffset, data.byteLength)); json.bufferViews.push({ buffer: 0, byteOffset: end, byteLength: data.byteLength }); chunks.push(b); end += b.length; json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType, count, type, ...more }); return json.accessors.length - 1; };
  const corners = (piece, tris) => keep(Uint32Array.from(tris.flatMap((t) => list[piece].index.slice(t * 3, t * 3 + 3))), 'SCALAR', 5125, tris.length * 3), gone = list.map(() => new Set()), scene = json.scenes[json.scene ?? 0], anim = { name: 'Move', samplers: [], channels: [] };
  for (const p of parts) {
    const per = new Map(); const stay = new Set((p.stay ?? []).map((x) => x.join())); for (const [n, t] of p.tris) { if (!stay.has(`${n},${t}`)) gone[n].add(t); if (!per.has(n)) per.set(n, []); per.get(n).push(t); } const kids = [];
    for (const [n, tris] of per) { const { indices: _i, ...prim } = list[n].prim, back = [...ID]; for (let k = 0; k < 3; k++) back[12 + k] = -p.center[k]; json.meshes.push({ name: p.name, primitives: [{ ...structuredClone(prim), indices: corners(n, tris) }] }); json.nodes.push({ name: `${p.name} shape`, mesh: json.meshes.length - 1, matrix: mul(back, list[n].world) }); kids.push(json.nodes.length - 1); }
    json.nodes.push({ name: p.name, translation: p.center, rotation: [0, 0, 0, 1], children: kids, ...(p.radius ? { extras: { radius: p.radius } } : {}) }); scene.nodes.push(json.nodes.length - 1); const steps = Math.max(1, Math.abs(p.turns)) * 12, time = new Float32Array(steps + 1), turn = new Float32Array((steps + 1) * 4);
    for (let i = 0; i <= steps; i++) { const a = (i / steps) * p.turns * Math.PI; time[i] = (i / steps) * seconds; turn.set([...p.axis.map((x) => x * Math.sin(a)), Math.cos(a)], i * 4); }
    anim.samplers.push({ input: keep(time, 'SCALAR', 5126, steps + 1, { min: [0], max: [time[steps]] }), output: keep(turn, 'VEC4', 5126, steps + 1), interpolation: 'LINEAR' }); anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: json.nodes.length - 1, path: 'rotation' } });
  }
  list.forEach((m, n) => { if (!gone[n].size) return; const rest = Array.from({ length: m.index.length / 3 }, (_, t) => t).filter((t) => !gone[n].has(t)); if (rest.length) m.prim.indices = corners(n, rest); else for (const x of json.meshes) x.primitives = x.primitives.filter((q) => q !== m.prim); });
  json.animations = [anim]; return tidy({ json, bin: Buffer.concat(chunks) });
}
/**
 * Splits triangles along a surface, so that a part can be cut out with a clean edge. cuts: [{ near: (point) => does it matter here?, d: (point) => distance to the surface }]
 * New corners get everything (direction, picture place, colour) from the two corners they lie between.
 */
export function slice(glb, cuts) {
  const { json } = glb, list = meshes(glb); if (!list) return glb; const chunks = [pad4(glb.bin)]; let end = chunks[0].length;
  const keep = (data, like, n) => { const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); json.bufferViews.push({ buffer: 0, byteOffset: end, byteLength: b.length }); chunks.push(b); end += b.length; json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: like.componentType, count: n, type: like.type }); return json.accessors.length - 1; };
  for (const [n, m] of list.entries()) {
    const names = Object.keys(m.prim.attributes), data = Object.fromEntries(names.map((k) => [k, numbers(glb, m.prim.attributes[k])])), wide = Object.fromEntries(names.map((k) => [k, SIZE[json.accessors[m.prim.attributes[k]].type]])); if (names.some((k) => !data[k])) continue;
    const more = Object.fromEntries(names.map((k) => [k, []])), points = m.points.map((p) => p); let tris = []; for (let i = 0; i < m.index.length; i += 3) tris.push([m.index[i], m.index[i + 1], m.index[i + 2]]); let changed = false; const first = points.length, value = (k, i, c) => (i < first ? data[k][i * wide[k] + c] : more[k][(i - first) * wide[k] + c]);
    for (const cut of cuts) {
      const next = [], mid = new Map(), between = (i, j, a, b) => { const key = i < j ? `${i},${j}` : `${j},${i}`; if (mid.has(key)) return mid.get(key); const f = a / (a - b), at = points.length; points.push(points[i].map((v, c) => v + (points[j][c] - v) * f)); for (const k of names) for (let c = 0; c < wide[k]; c++) more[k].push(value(k, i, c) + (value(k, j, c) - value(k, i, c)) * f); mid.set(key, at); return at; };
      for (const t of tris) { if (!t.slice(0, 3).some((i) => cut.near(points[i]))) { next.push(t); continue; } const d = t.slice(0, 3).map((i) => cut.d(points[i])); if (d.every((x) => x >= 0) || d.every((x) => x <= 0)) { next.push(t); continue; }
        const one = [0, 1, 2].find((c) => d[c] !== 0 && [0, 1, 2].every((o) => o === c || Math.sign(d[o]) !== Math.sign(d[c]))), a = one, b = (one + 1) % 3, c = (one + 2) % 3, ab = d[b] === 0 ? t[b] : between(t[a], t[b], d[a], d[b]), ac = d[c] === 0 ? t[c] : between(t[a], t[c], d[a], d[c]); changed = true;
        next.push([t[a], ab, ac]); if (d[b] !== 0) next.push([ab, t[b], t[c]]); if (d[c] !== 0) next.push([ab, t[c], ac]); }
      tris = next;
    }
    if (!changed) continue;
    for (const k of names) { const old = json.accessors[m.prim.attributes[k]], top = TYPE[old.componentType][2], C = old.componentType === 5126 || !old.normalized ? Float32Array : { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array }[old.componentType], all = new Float64Array(data[k].length + more[k].length); all.set(data[k]); all.set(more[k], data[k].length);
      let out = Float32Array.from(all), type = 5126; if (C !== Float32Array && wide[k] * C.BYTES_PER_ELEMENT % 4 === 0) { out = C.from(all, (v) => Math.round(v * top)); type = old.componentType; }
      const i = keep(out, { componentType: type, type: old.type }, points.length); if (type !== 5126) json.accessors[i].normalized = true; if (k === 'POSITION') { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; out.forEach((v, q) => { lo[q % 3] = Math.min(lo[q % 3], v); hi[q % 3] = Math.max(hi[q % 3], v); }); Object.assign(json.accessors[i], { min: lo, max: hi }); } m.prim.attributes[k] = i; }
    m.prim.indices = keep(Uint32Array.from(tris.flat()), { componentType: 5125, type: 'SCALAR' }, tris.length * 3);
  }
  const all = Buffer.concat(chunks); return tidy({ json, bin: all });
}
/** throws away the numbers nobody uses any more */
function tidy({ json, bin }) {
  const used = new Set(); for (const p of (json.meshes ?? []).flatMap((m) => m.primitives)) { for (const a of Object.values(p.attributes)) used.add(a); if (p.indices !== undefined) used.add(p.indices); for (const t of p.targets ?? []) for (const a of Object.values(t)) used.add(a); } for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) used.add(s.inverseBindMatrices); for (const a of json.animations ?? []) for (const s of a.samplers) { used.add(s.input); used.add(s.output); }
  const live = new Set((json.images ?? []).map((i) => i.bufferView)), swap = {}; json.accessors.forEach((a, i) => { if (used.has(i) || a.sparse) live.add(a.bufferView); }); json.accessors.forEach((a, i) => { if (!used.has(i) && !live.has(a.bufferView)) { Object.assign(a, { componentType: 5121, type: 'SCALAR', count: 1, byteOffset: 0 }); delete a.min; delete a.max; delete a.normalized; } });
  json.bufferViews.forEach((v, i) => { if (!live.has(i) && !v.extensions) { swap[i] = Buffer.alloc(4); delete v.byteStride; } }); return { json, bin: repack(json, (v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), swap) };
}
