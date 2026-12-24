/**
 * GLB models standing on the satellite map. A second (transparent) three.js layer whose camera is the SAME pinhole as the tile map
 * (mapCamera.ts), so a model placed at lon/lat sits exactly on the ground. Animation clips are sampled with
 * AnimationMixer.setTime(), never the wall clock -> deterministic, headless. Sun light matches the imagery; a soft blob under
 * each model is the contact shadow.
 *
 * Ground frame: X = world-px east, Z = world-px south (at the camera zoom), Y = up (also px). The root is rotated by the camera
 * bearing; the camera is at (0, f*cosP, f*sinP) looking at the origin, which reproduces projectWorld() of mapCamera.ts exactly.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { lonLatToWorld, metresPerPixel, type View } from './mapCamera';

export type LL = [number, number];
export interface ModelKey { t: number; at: LL | string }
export interface MapModel {
  /** served URL (the CLI turns `file` / `library` into one) */
  url?: string; file?: string; library?: string;
  at?: LL | string;
  /** travel path (scene seconds); the model faces its direction of travel */
  path?: ModelKey[];
  t?: number; dur?: number;
  /** size of the model's LARGEST dimension in metres (default: as authored, 1 unit = 1 m) */
  sizeM?: number; scale?: number;
  /** compass heading, degrees clockwise from north (fixed models, or an offset added to the travel direction) */
  heading?: number;
  /** metres above the ground */
  heightM?: number;
  /** animation clip name or index (default 0); animSpeed = clip seconds per scene second; loop (default true) */
  clip?: string | number; animSpeed?: number; loop?: boolean;
  /** pop-in seconds (scale overshoot), default 0.4 */
  pop?: number;
  /** shadow strength 0..1 (real sun shadow on the map; "blob" = old soft contact blob) */
  shadow?: number | 'blob';
  /** C1: spin a named node (rotor) at rpm around its own axis ("y" default); several allowed */
  spin?: { node: string; rpm?: number; axis?: 'x' | 'y' | 'z' } | { node: string; rpm?: number; axis?: 'x' | 'y' | 'z' }[];
  /** C1: roll into turns (degrees per (deg/s) of heading change, max 30 deg); default 0.35 for flying models (heightM > 0) */
  bank?: number;
  /** C1: smooth landing: from t-dur the model eases from its path/height down onto `at` (default: the path end), touches down at t */
  land?: { t: number; at?: LL | string; dur?: number };
  /** C1: smooth take-off at t (rises to heightM over dur, default 3 s) */
  takeoff?: { t: number; dur?: number };
}
/** B2: procedural 3D island on the map: polygon (lon/lat ring) or at + sizeM [w, l] (+ heading); heightM above the sea */
export interface MapIsland {
  polygon?: LL[]; at?: LL | string; sizeM?: number | [number, number]; heading?: number; heightM?: number;
  style?: 'arctic-gravel' | 'tropical' | 'rocky' | 'sand' | 'debris'; t?: number; dur?: number; seed?: number; foam?: boolean; snow?: number;
}
export interface Sun { azimuth?: number; elevation?: number; intensity?: number; ambient?: number }

interface Loaded { m: MapModel; root: THREE.Group; holder: THREE.Group; mixer?: THREE.AnimationMixer; clipDur: number; size: number; spins: { node: string; rpm?: number; axis?: 'x' | 'y' | 'z'; obj: THREE.Object3D }[]; base: Map<THREE.Object3D, THREE.Euler> }
const findByName = (o: THREE.Object3D, n: string): THREE.Object3D | undefined => { let hit: THREE.Object3D | undefined; const ln = n.toLowerCase(); o.traverse((x) => { if (!hit && x.name.toLowerCase().includes(ln)) hit = x; }); return hit; };
const listNames = (o: THREE.Object3D) => { const a: string[] = []; o.traverse((x) => { if (x.name) a.push(x.name); }); return a; };
const loadedBy = new Map<MapModel[], Loaded[]>();   // per geo spec (several map scenes can each have models)
const loader = new GLTFLoader();

/** download + analyse every model once (setup) */
export async function prepareModels(models: MapModel[]): Promise<void> {
  if (loadedBy.has(models)) return;
  const loaded: Loaded[] = [];
  for (const m of models) {
    if (!m.url) throw new Error('geo model needs file / library / url');
    const g = await loader.loadAsync(m.url);
    const holder = new THREE.Group(), root = new THREE.Group(); root.add(g.scene); holder.add(root);
    const box = new THREE.Box3().setFromObject(g.scene), size = box.getSize(new THREE.Vector3()), big = Math.max(size.x, size.y, size.z, 1e-6);
    g.scene.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { me.castShadow = m.shadow !== 0 && m.shadow !== 'blob'; me.receiveShadow = true; me.frustumCulled = false; } });
    const spins = (Array.isArray(m.spin) ? m.spin : m.spin ? [m.spin] : []).map((sp) => ({ ...sp, obj: g.scene.getObjectByName(sp.node) ?? findByName(g.scene, sp.node) }));
    for (const sp of spins) if (!sp.obj) console.warn(`geo model: spin node "${sp.node}" not found (nodes: ${listNames(g.scene).slice(0, 20).join(', ')})`);
    let mixer: THREE.AnimationMixer | undefined, clipDur = 1;
    if (g.animations.length) {
      mixer = new THREE.AnimationMixer(g.scene);
      const clip = typeof m.clip === 'string' ? THREE.AnimationClip.findByName(g.animations, m.clip) : g.animations[m.clip ?? 0];
      if (clip) { mixer.clipAction(clip).play(); clipDur = clip.duration || 1; }
    }
    loaded.push({ m, root, holder, mixer, clipDur, size: big, spins: spins.filter((x) => x.obj) as Loaded['spins'], base: new Map(spins.filter((x) => x.obj).map((x) => [x.obj!, x.obj!.rotation.clone()])) });
  }
  loadedBy.set(models, loaded);
}

let R: THREE.WebGLRenderer | null = null, scene: THREE.Scene | null = null, cam: THREE.PerspectiveCamera | null = null, world: THREE.Group | null = null, sunL: THREE.DirectionalLight | null = null, amb: THREE.HemisphereLight | null = null;
let blobTex: THREE.CanvasTexture | null = null, catcher: THREE.Mesh | null = null;
const blobs: THREE.Mesh[] = [];

function init(W: number, H: number) {
  if (R && R.domElement.width === W && R.domElement.height === H) return;
  R?.dispose();
  R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); R.setSize(W, H, false); R.setPixelRatio(1);
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.NoToneMapping;
  scene = new THREE.Scene(); world = new THREE.Group(); scene.add(world);
  amb = new THREE.HemisphereLight(0xdfeaff, 0x5a6a4a, 0.9); scene.add(amb);
  sunL = new THREE.DirectionalLight(0xfff1dc, 2.2); scene.add(sunL); scene.add(sunL.target);
  sunL.castShadow = true; sunL.shadow.mapSize.set(2048, 2048); sunL.shadow.bias = -0.0008; sunL.shadow.normalBias = 0.6;
  catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: true })); catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; catcher.renderOrder = -2;   // also the sea surface: hides geometry below it
  cam = new THREE.PerspectiveCamera(36.87, W / H, 1, 1e6);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c); blobTex.colorSpace = THREE.SRGBColorSpace;
}
const landHeading = new Map<Loaded, number>();
const smooth = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const backOut = (x: number) => { x = Math.max(0, Math.min(1, x)); const c1 = 2.2, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; };

/** world-px (east, south) of a lon/lat relative to the camera centre, at the camera zoom */
const rel = (v: View, p: LL): [number, number] => { const [x, y] = lonLatToWorld(p[0], p[1], v.cam.zoom); return [x - v.cx, y - v.cy]; };
function posAt(m: MapModel, t: number, resolve: (p: LL | string) => LL): { p: LL; dirDeg: number | null } {
  if (!m.path?.length) return { p: resolve(m.at ?? [0, 0]), dirDeg: null };
  const ks = [...m.path].sort((a, b) => a.t - b.t);
  const at = (tt: number): LL => {
    if (tt <= ks[0].t) return resolve(ks[0].at);
    for (let i = 1; i < ks.length; i++) if (tt <= ks[i].t) { const a = resolve(ks[i - 1].at), b = resolve(ks[i].at), u = (tt - ks[i - 1].t) / Math.max(1e-6, ks[i].t - ks[i - 1].t); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; }
    return resolve(ks[ks.length - 1].at);
  };
  const p = at(t), a = at(t - 0.05), b = at(t + 0.05);
  const dx = (b[0] - a[0]) * Math.cos((p[1] * Math.PI) / 180), dy = b[1] - a[1];
  return { p, dirDeg: Math.hypot(dx, dy) > 1e-9 ? ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 : null };
}

/** renders all models for scene time `t`; returns the transparent canvas, or null if nothing is visible */
export function renderModels(v: View, models: MapModel[], t: number, resolve: (p: LL | string) => LL, sun?: Sun, islands?: MapIsland[]): HTMLCanvasElement | null {
  const loaded = loadedBy.get(models) ?? [];
  if (models.length && !loadedBy.has(models)) throw new Error('geo models: prepareModels() was not awaited');
  init(v.W, v.H);
  const f = v.f, sinP = v.sinP, cosP = v.cosP;
  world!.clear(); blobs.length = 0; let shown = 0, span = 1;
  world!.rotation.y = (v.cam.bearing * Math.PI) / 180;
  for (const L of loaded) {
    const m = L.m, t0 = m.t ?? 0, end = m.dur != null ? t0 + m.dur : Infinity;
    if (t < t0 || t > end + 0.01) continue;
    const { p, dirDeg } = posAt(m, t, resolve), [dx, dz] = rel(v, p);
    const mpp = metresPerPixel(v.cam.zoom, p[1]);           // metres per world-px at the camera zoom
    const unit = (m.sizeM ? m.sizeM / L.size : (m.scale ?? 1)) / mpp;   // model units -> world px
    const popD = m.pop ?? 0.4, pop = popD > 0 ? Math.max(0.001, backOut((t - t0) / popD)) : 1;
    const out = end === Infinity ? 1 : smooth((end + 0.01 - t) / 0.3);
    let hd = (m.heading ?? 0) + (dirDeg ?? 0), hM = m.heightM ?? 0, px_ = dx, pz_ = dz;
    // C1: landing / take-off: ease the height (and position for landing) with a smooth S-curve
    if (m.land) {
      const ld = m.land.dur ?? 4, u = smooth((t - (m.land.t - ld)) / ld);
      if (u > 0) { const tgt = resolve(m.land.at ?? (m.path?.length ? [...m.path].sort((a, b) => a.t - b.t).at(-1)!.at : (m.at ?? p))), [tx, tz] = rel(v, tgt);
        px_ = dx + (tx - dx) * u; pz_ = dz + (tz - dz) * u; hM = hM * (1 - u) ** 1.6; if (t >= m.land.t) { const lastDir = landHeading.get(L) ?? hd; hd = lastDir; } else landHeading.set(L, hd); }
    }
    if (m.takeoff) { const td = m.takeoff.dur ?? 3, u = smooth((t - m.takeoff.t) / td); hM = hM * u; }
    // C1: banking: roll proportional to heading rate (flying models only)
    let roll = 0;
    if ((m.bank ?? (hM > 0.5 ? 0.35 : 0)) > 0 && m.path?.length && hM > 0.5) {
      const h1 = posAt(m, t - 0.25, resolve).dirDeg, h2 = posAt(m, t + 0.25, resolve).dirDeg;
      if (h1 != null && h2 != null) { let d = h2 - h1; if (d > 180) d -= 360; if (d < -180) d += 360; roll = Math.max(-30, Math.min(30, (d / 0.5) * (m.bank ?? 0.35))); }
    }
    L.holder.position.set(px_, hM / mpp, pz_);
    L.holder.rotation.set(0, Math.PI - (hd * Math.PI) / 180, 0);      // model forward = +Z; compass heading is clockwise from north (-Z)
    L.root.rotation.z = (-roll * Math.PI) / 180;
    L.holder.scale.setScalar(unit * pop * Math.max(0.001, out));
    for (const sp of L.spins) {   // rotor: absolute angle from scene time (deterministic); spins down after touch-down
      const b = L.base.get(sp.obj)!, rpm = (sp.rpm ?? 300) * (m.land && t > m.land.t ? Math.max(0, 1 - (t - m.land.t) / 4) : 1);
      const ang = ((t - t0) * rpm / 60) * Math.PI * 2 * (m.land && t > m.land.t ? 0.5 : 1);
      sp.obj.rotation.set(b.x + (sp.axis === 'x' ? ang : 0), b.y + ((sp.axis ?? 'y') === 'y' ? ang : 0), b.z + (sp.axis === 'z' ? ang : 0));
    }
    span = Math.max(span, Math.hypot(px_, pz_) + (m.sizeM ?? L.size) / mpp * 2, hM / mpp * 3);
    if (L.mixer) { const lt = Math.max(0, t - t0) * (m.animSpeed ?? 1); L.mixer.setTime(m.loop === false ? Math.min(lt, L.clipDur - 1e-3) : lt % L.clipDur); }
    world!.add(L.holder); shown++;
    if (m.shadow === 'blob') { const foot = (m.sizeM ? m.sizeM : L.size) / mpp, bm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: pop * out }));
      bm.rotation.x = -Math.PI / 2; bm.position.set(px_, 0.2, pz_); bm.scale.setScalar(foot * 0.9 * Math.min(pop, 1.2)); bm.renderOrder = -1; world!.add(bm); blobs.push(bm); }
  }
  for (const isl of islands ?? []) {   // B2: procedural islands (geometry in metres, scaled to world px)
    const t0 = isl.t ?? 0, end = isl.dur != null ? t0 + isl.dur : Infinity; if (t < t0 || t > end + 0.01) continue;
    const c = isl.polygon?.length ? centroidLL(isl.polygon) : resolve(isl.at ?? [0, 0]), [ix, iz] = rel(v, c), mpp = metresPerPixel(v.cam.zoom, c[1]);
    const g = islandMesh(isl, c, t); g.position.set(ix, 0, iz); g.scale.setScalar(1 / mpp); world!.add(g); shown++;
    span = Math.max(span, Math.hypot(ix, iz) + islandRadius(isl, c) / mpp * 1.4);
  }
  if (!shown) return null;
  // real sun shadows land on the map through a transparent shadow-catcher plane
  catcher!.scale.set(span * 2.2, span * 2.2, 1); catcher!.position.set(0, 0.0, 0); world!.add(catcher!);
  const sc = sunL!.shadow.camera as THREE.OrthographicCamera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 0.1; sc.far = f * 4; sc.updateProjectionMatrix();
  // sun: matches the imagery's illumination (default: from the south-east, 50 deg up)
  const az = ((sun?.azimuth ?? 150) * Math.PI) / 180, el = ((sun?.elevation ?? 50) * Math.PI) / 180;
  sunL!.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(f * 1.5); sunL!.target.position.set(0, 0, 0);
  sunL!.intensity = sun?.intensity ?? 2.2; amb!.intensity = sun?.ambient ?? 0.9;
  // sun is given in map (north-up) space; the world group is rotated by the bearing, so rotate the light with it
  const rotY = world!.rotation.y; const sp = sunL!.position; const cx = sp.x * Math.cos(rotY) + sp.z * Math.sin(rotY), cz = -sp.x * Math.sin(rotY) + sp.z * Math.cos(rotY); sp.x = cx; sp.z = cz;
  cam!.aspect = v.W / v.H; cam!.near = f * 0.02; cam!.far = f * 40; cam!.updateProjectionMatrix();
  cam!.position.set(0, f * cosP, f * sinP); cam!.up.set(0, sinP, -cosP); cam!.lookAt(0, 0, 0);
  R!.render(scene!, cam!);
  return R!.domElement;
}

// ---------------------------------------------------------------- B2 islands
const centroidLL = (r: LL[]): LL => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
function hash2(x: number, y: number, s: number) { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x: number, y: number, s: number) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w; }
const fbm2 = (x: number, y: number, s: number) => vnoise(x, y, s) * 0.5 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.25 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.125 + vnoise(x * 8.7, y * 8.7, s + 3) * 0.0625;
/** island outline in local metres (x east, z south) */
function outline(isl: MapIsland, c: LL): [number, number][] {
  if (isl.polygon?.length) { const k = 111320, kc = k * Math.cos((c[1] * Math.PI) / 180); return isl.polygon.map((p) => [(p[0] - c[0]) * kc, -(p[1] - c[1]) * k]); }
  const sz = isl.sizeM ?? 40, [w, l] = Array.isArray(sz) ? sz : [sz, sz], hd = ((isl.heading ?? 0) * Math.PI) / 180, seed = isl.seed ?? 7, out: [number, number][] = [];
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2, r = 0.82 + 0.3 * fbm2(Math.cos(a) * 2 + 3, Math.sin(a) * 2 + 3, seed); const x = Math.cos(a) * w / 2 * r, z = Math.sin(a) * l / 2 * r;
    out.push([x * Math.cos(hd) + z * Math.sin(hd), -x * Math.sin(hd) + z * Math.cos(hd)]); }
  return out;
}
const islandRadius = (isl: MapIsland, c: LL) => Math.max(...outline(isl, c).map(([x, z]) => Math.hypot(x, z)));
const STYLE: Record<string, { base: [number, number, number]; alt: [number, number, number]; wet: [number, number, number]; snow: number; h: number; beach?: [number, number, number] }> = {
  'arctic-gravel': { base: [0.70, 0.66, 0.60], alt: [0.52, 0.48, 0.43], wet: [0.30, 0.28, 0.26], snow: 0.25, h: 2.5 },
  debris: { base: [0.66, 0.60, 0.53], alt: [0.46, 0.40, 0.35], wet: [0.26, 0.24, 0.22], snow: 0.12, h: 1.2 },
  rocky: { base: [0.45, 0.43, 0.40], alt: [0.33, 0.32, 0.31], wet: [0.21, 0.21, 0.21], snow: 0, h: 18 },
  sand: { base: [0.84, 0.76, 0.58], alt: [0.76, 0.66, 0.48], wet: [0.60, 0.52, 0.38], snow: 0, h: 3, beach: [0.90, 0.84, 0.66] },
  tropical: { base: [0.22, 0.42, 0.18], alt: [0.16, 0.32, 0.13], wet: [0.62, 0.55, 0.40], snow: 0, h: 12, beach: [0.93, 0.88, 0.72] },
};
const islandCache = new Map<string, THREE.Group>();
function islandMesh(isl: MapIsland, c: LL, t: number): THREE.Group {
  const key = JSON.stringify(isl), hit = islandCache.get(key);
  if (hit) { const foam = hit.getObjectByName('foam') as THREE.Mesh | undefined; if (foam) ((foam.material as THREE.MeshBasicMaterial).map!.offset.set(t * 0.02, t * 0.013)); return hit; }
  const st = STYLE[isl.style ?? 'arctic-gravel'] ?? STYLE['arctic-gravel'], H = isl.heightM ?? st.h, seed = isl.seed ?? 7, ring0 = outline(isl, c), R = 64;
  const ring: [number, number][] = []; for (let i = 0; i < ring0.length; i++) { const a = ring0[i], b = ring0[(i + 1) % ring0.length]; for (let k = 0; k < 3; k++) ring.push([a[0] + (b[0] - a[0]) * k / 3, a[1] + (b[1] - a[1]) * k / 3]); }
  const n = ring.length, ext = Math.max(...ring.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z)))) * 1.2;
  // radial grid from the centre to 1.15 x the outline (the outer 15 % slopes under water: wet band + seabed)
  const pos: number[] = [], col: number[] = [], idx: number[] = [], uv: number[] = [];
  for (let j = 0; j <= R; j++) {
    const r = (j / R) * 1.15;
    for (let i = 0; i < n; i++) {
      const [ox, oz] = ring[i], x = ox * r, z = oz * r, nz = fbm2(x / 6 + 11, z / 6 + 5, seed), nz2 = fbm2(x / 1.4, z / 1.4, seed + 9);
      const prof = r < 1 ? Math.pow(Math.max(0, 1 - r * r), 0.65) : -(r - 1) / 0.15 * 0.25;
      const hum = fbm2(x / 3.2 + 40, z / 3.2 + 9, seed + 13);   // hummocks / ice-pushed ridges of gravel
      const y = r < 1 ? H * prof * (0.7 + 0.6 * nz) + 0.35 * (hum - 0.5) * Math.min(1, (1 - r) * 4) + 0.1 * (nz2 - 0.5) : prof * H - 0.4;
      pos.push(x, y, z); uv.push(0.5 + x / (2 * ext), 0.5 + z / (2 * ext));
      // colours: gravel with mottling, darker wet band near the waterline, snow patches on the shaded (north) side of the top
      let cc = st.base.map((b, k) => b + (st.alt[k] - b) * nz2) as number[];
      const wet = 1 - Math.min(1, Math.max(0, (y - 0.05) / 0.35));
      cc = cc.map((v2, k) => v2 + ((st.beach && r > 0.8 && r < 1 ? st.beach[k] : st.wet[k]) - v2) * (st.beach && r > 0.8 && r < 1 ? 0.6 : wet));
      const snow = (isl.snow ?? st.snow) * Math.max(0, Math.min(1, (fbm2(x / 9 + 2, z / 9, seed + 4) - 0.55) * 6)) * (z < 0 ? 1 : 0.4) * (y > H * 0.25 ? 1 : 0);
      cc = cc.map((v2) => v2 + (0.92 - v2) * snow);
      col.push(...cc);
    }
  }
  for (let j = 0; j < R; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n), c2 = (j + 1) * n + i, d = (j + 1) * n + ((i + 1) % n); idx.push(a, b, c2, b, d, c2); }   // counter-clockwise seen from above (else the top is culled and only its shadow shows)
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  // ground texture at ~6 cm/px: mud/gravel mottling + thousands of pebbles and stones (multiplied with the vertex colours)
  const TS = 1024, cv0 = document.createElement('canvas'); cv0.width = cv0.height = TS; const g0 = cv0.getContext('2d')!, im0 = g0.createImageData(TS, TS);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const mx = (x / TS - 0.5) * 2 * ext, mz = (y / TS - 0.5) * 2 * ext; const v2 = 0.62 + 0.55 * fbm2(mx / 1.6, mz / 1.6, seed + 30) + 0.22 * (hash2(x, y, seed) - 0.5);
    const o = (y * TS + x) * 4; im0.data[o] = im0.data[o + 1] = im0.data[o + 2] = Math.min(255, v2 * 205); im0.data[o + 3] = 255; }
  g0.putImageData(im0, 0, 0);
  for (let k = 0; k < 9000; k++) { const x = hash2(k, 1, seed) * TS, y = hash2(k, 2, seed) * TS, r0 = 1 + Math.pow(hash2(k, 3, seed), 3) * 9, sh = 70 + hash2(k, 4, seed) * 170, warm = hash2(k, 5, seed) * 18;
    g0.fillStyle = `rgb(${sh + warm | 0},${sh + warm * 0.5 | 0},${sh | 0})`; g0.beginPath(); g0.ellipse(x, y, r0, r0 * (0.6 + 0.4 * hash2(k, 6, seed)), hash2(k, 7, seed) * 3.1, 0, 7); g0.fill();
    g0.fillStyle = 'rgba(0,0,0,0.25)'; g0.beginPath(); g0.ellipse(x + r0 * 0.35, y + r0 * 0.35, r0, r0 * 0.6, 0, 0, 7); g0.globalCompositeOperation = 'destination-over'; g0.fill(); g0.globalCompositeOperation = 'source-over'; }
  const gt = new THREE.CanvasTexture(cv0); gt.colorSpace = THREE.SRGBColorSpace; gt.anisotropy = 8;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: gt, roughness: 0.96, metalness: 0 })); mesh.castShadow = true; mesh.receiveShadow = true;
  const grp = new THREE.Group(); grp.add(mesh);
  // boulders: instanced low-poly rocks on the mound (3D at close range, real shadows)
  const NR = isl.style === 'sand' || isl.style === 'tropical' ? 0 : 320, rg = new THREE.IcosahedronGeometry(1, 1);
  { const pa = rg.attributes.position as THREE.BufferAttribute; for (let i = 0; i < pa.count; i++) { const k = 0.75 + 0.5 * hash2(i, 9, seed); pa.setXYZ(i, pa.getX(i) * k, pa.getY(i) * k * 0.62, pa.getZ(i) * k); } rg.computeVertexNormals(); }
  const rocks = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), NR); rocks.castShadow = true; rocks.receiveShadow = true;
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), cl = new THREE.Color();
  for (let k = 0; k < NR; k++) {
    const i = Math.floor(hash2(k, 11, seed) * n), r = Math.sqrt(hash2(k, 12, seed)) * 0.95, [ox, oz] = ring[i], x = ox * r, z = oz * r;
    const prof = Math.pow(Math.max(0, 1 - r * r), 0.65), y = H * prof * (0.7 + 0.6 * fbm2(x / 6 + 11, z / 6 + 5, seed));
    const sz = 0.15 + Math.pow(hash2(k, 13, seed), 2.5) * 1.1; e.set(hash2(k, 14, seed) * 3, hash2(k, 15, seed) * 6, hash2(k, 16, seed) * 3); q.setFromEuler(e);
    mt.compose(new THREE.Vector3(x, y + sz * 0.15, z), q, new THREE.Vector3(sz, sz, sz)); rocks.setMatrixAt(k, mt);
    const gsh = 0.28 + 0.25 * hash2(k, 17, seed); cl.setRGB(gsh * 1.05, gsh, gsh * 0.95); rocks.setColorAt(k, cl);
  }
  if (NR) grp.add(rocks);
  if (isl.foam !== false) {   // foam / broken-ice ring at the waterline (noise texture, slowly drifting)
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g2 = cv.getContext('2d')!, im = g2.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const v2 = fbm2(x / 18, y / 18, seed + 20), a = Math.max(0, (v2 - 0.45) * 3.2); const o = (y * 256 + x) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = 245; im.data[o + 3] = Math.min(255, a * 255); }
    g2.putImageData(im, 0, 0); const tx = new THREE.CanvasTexture(cv); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(3, 3);
    const fp: number[] = [], fu: number[] = [], fi: number[] = [];
    for (let i = 0; i <= n; i++) { const [ox, oz] = ring[i % n], len = Math.hypot(ox, oz) || 1; for (const [rr, v2] of [[0.97, 0], [1.22, 1]] as const) { fp.push(ox * rr, 0.08, oz * rr); fu.push(i / n * 6, v2); } void len; }
    for (let i = 0; i < n; i++) { const a = i * 2; fi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2)); fg.setIndex(fi);
    const foam = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: tx, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })); foam.name = 'foam'; foam.renderOrder = 2; grp.add(foam);
  }
  islandCache.set(key, grp); return grp;
}
