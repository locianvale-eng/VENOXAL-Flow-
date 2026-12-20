/**
 * Headless-deterministic 3D scenes (three.js): terrain / water / procedural props / walking figures / GLB models with their
 * own animation clips, camera keys, and a `map` camera key that matches the satellite-map camera exactly (hand-off from the
 * tilted map into 3D with no jump: same pinhole, f = 1.5*H, camera distance = f * metres-per-pixel).
 * frame(t) is a pure function of t: animation clips use mixer.setTime, noise is seeded, nothing uses wall-clock.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TILE } from './mapCamera';

type V3 = [number, number, number];
export interface MapCamKey { center: [number, number]; zoom: number; pitch?: number; bearing?: number }
export interface Cam3Key { t: number; pos?: V3; look?: V3; fov?: number; ease?: 'linear' | 'inOut' | 'out'; map?: MapCamKey; orbit?: { target: V3; radius: number; azimuth: number; elevation: number } }
export type Obj3DKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'tree' | 'house' | 'walker' | 'glb' | 'terrain' | 'water' | 'ground';
export interface Obj3D {
  kind: Obj3DKind; id?: string; pos?: V3; rot?: V3; scale?: number | V3; color?: string; t?: number;
  /** grow-in over this many seconds (pop with overshoot) */
  grow?: number; rise?: number; spin?: number; bob?: number;
  /** walker / glb: follow this XZ path at `speed` m/s starting at `t` */
  path?: [number, number][]; speed?: number; loop?: boolean;
  /** stand on the terrain: y = terrain height at the object's x,z (+ pos[1] as an offset) */
  snap?: boolean;
  url?: string; library?: string; clip?: string | number;
  /** terrain / water */
  size?: number; amp?: number; seed?: number; segments?: number;
}
export interface Scene3DSpec {
  /** lon/lat the scene origin (0,0,0) sits on; lets `map` camera keys and lonlat objects line up with the map */
  origin?: [number, number];
  sky?: string | [string, string]; fog?: { color?: string; near?: number; far?: number };
  sun?: { azimuth?: number; elevation?: number; intensity?: number }; ambient?: number;
  camera: Cam3Key[]; objects: Obj3D[];
}

const c01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (k: Cam3Key['ease'], u: number) => (k === 'linear' ? u : k === 'out' ? 1 - (1 - u) ** 3 : u * u * (3 - 2 * u));
const backOut = (x: number) => { x = c01(x); const c1 = 2.0, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; };
const hash = (x: number, y: number, s: number) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };
function vnoise(x: number, y: number, s: number) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const fbm = (x: number, y: number, s: number) => vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.15;

/** metres per screen pixel of the map camera at a latitude (matches mapCamera.ts: 256 px tiles) */
export const mapMpp = (zoom: number, lat: number) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** zoom);
/** camera distance for a map key: pinhole f = 1.5*H  =>  distance = f * mpp  (the "2880 x metres/pixel" rule at H=1920) */
export const mapCamDistance = (zoom: number, lat: number, H: number) => 1.5 * H * mapMpp(zoom, lat);
const mercatorMetres = (lon: number, lat: number): [number, number] => [(lon * Math.PI * 6378137) / 180, 6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];

function camFromMap(m: MapCamKey, origin: [number, number], H: number): { pos: THREE.Vector3; look: THREE.Vector3 } {
  const o = mercatorMetres(origin[0], origin[1]), c = mercatorMetres(m.center[0], m.center[1]);
  const k = 1 / Math.cos((origin[1] * Math.PI) / 180);                       // web-mercator metres -> true metres near the origin
  const target = new THREE.Vector3((c[0] - o[0]) / k, 0, -(c[1] - o[1]) / k);   // x east, z south
  const d = mapCamDistance(m.zoom, m.center[1], H), p = ((m.pitch ?? 0) * Math.PI) / 180, b = ((m.bearing ?? 0) * Math.PI) / 180;
  const fwd = new THREE.Vector3(Math.sin(b), 0, -Math.cos(b));              // direction the camera faces on the ground
  return { pos: target.clone().addScaledVector(fwd, -d * Math.sin(p)).add(new THREE.Vector3(0, d * Math.cos(p), 0)), look: target };
}

interface Built { spec: Scene3DSpec; scene: THREE.Scene; objs: { o: Obj3D; node: THREE.Object3D; mixer?: THREE.AnimationMixer; base: THREE.Vector3; baseScale: THREE.Vector3; limbs?: Record<string, THREE.Object3D> }[]; cam: THREE.PerspectiveCamera; terrain?: Obj3D }
const built = new WeakMap<Scene3DSpec, Built>();
const gltf = new GLTFLoader();
let renderer: THREE.WebGLRenderer | null = null;
const mat = (c: string, rough = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0.02, flatShading: false });

/** terrain height (metres) at x,z for a terrain object: shared by the mesh and by `snap` objects standing on it */
export function terrainHeight(o: Obj3D, x: number, z: number): number {
  const size = o.size ?? 4000, amp = o.amp ?? 300, seed = o.seed ?? 1, h = fbm(x / size * 4, z / size * 4, seed), edge = 1 - Math.pow(Math.hypot(x, z) / (size * 0.5), 3);
  return (h - 0.38) * amp * c01(edge + 0.2);
}
const STOPS: [number, number[]][] = [[-0.06, [0.10, 0.28, 0.45]], [-0.005, [0.20, 0.45, 0.55]], [0.01, [0.80, 0.72, 0.50]], [0.05, [0.30, 0.55, 0.25]], [0.2, [0.22, 0.42, 0.20]], [0.34, [0.45, 0.42, 0.36]], [0.5, [0.96, 0.97, 0.99]]];
function terrainColor(hn: number): [number, number, number] {
  if (hn <= STOPS[0][0]) return STOPS[0][1] as [number, number, number];
  for (let i = 1; i < STOPS.length; i++) if (hn <= STOPS[i][0]) { const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], u = (hn - a) / (b - a); return [ca[0] + (cb[0] - ca[0]) * u, ca[1] + (cb[1] - ca[1]) * u, ca[2] + (cb[2] - ca[2]) * u]; }
  return STOPS[STOPS.length - 1][1] as [number, number, number];
}
function terrainMesh(o: Obj3D): THREE.Mesh {
  const size = o.size ?? 4000, seg = o.segments ?? 128, amp = o.amp ?? 300;
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const y = terrainHeight(o, pos.getX(i), pos.getZ(i)); pos.setY(i, y); col.set(terrainColor(y / amp), i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
}
function walker(color: string) {
  const g = new THREE.Group(), skin = mat('#f1c27d'), cloth = mat(color), dark = mat('#2d3142');
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, par: THREE.Object3D = g) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); par.add(me); return me; };
  add(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10), cloth, 0, 1.15, 0); add(new THREE.SphereGeometry(0.2, 16, 12), skin, 0, 1.78, 0);
  const mk = (x: number, y: number, len: number, m: THREE.Material) => { const piv = new THREE.Group(); piv.position.set(x, y, 0); g.add(piv); add(new THREE.CapsuleGeometry(0.075, len, 4, 8), m, 0, -len / 2 - 0.05, 0, piv); return piv; };
  return { g, limbs: { armL: mk(-0.33, 1.45, 0.5, cloth), armR: mk(0.33, 1.45, 0.5, cloth), legL: mk(-0.12, 0.8, 0.6, dark), legR: mk(0.12, 0.8, 0.6, dark) } as Record<string, THREE.Object3D> };
}
function nodeFor(o: Obj3D): { node: THREE.Object3D; limbs?: Record<string, THREE.Object3D> } {
  const c = o.color ?? '#cfd8dc';
  switch (o.kind) {
    case 'box': return { node: new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat(c)) };
    case 'sphere': return { node: new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 20), mat(c, 0.5)) };
    case 'cylinder': return { node: new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 32), mat(c)) };
    case 'cone': return { node: new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 32), mat(c)) };
    case 'torus': return { node: new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.15, 16, 48), mat(c, 0.4)) };
    case 'tree': { const g = new THREE.Group(); const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 8), mat('#6b4423')); trunk.position.y = 0.25; g.add(trunk); for (let i = 0; i < 3; i++) { const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42 - i * 0.09, 0.55, 12), mat(o.color ?? '#2e7d32')); cone.position.y = 0.6 + i * 0.32; g.add(cone); } return { node: g }; }
    case 'house': { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 0.9), mat('#f4efe6')); b.position.y = 0.35; g.add(b); const r = new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.45, 4), mat(o.color ?? '#b5483a')); r.rotation.y = Math.PI / 4; r.position.y = 0.92; g.add(r); return { node: g }; }
    case 'walker': { const w = walker(c); return { node: w.g, limbs: w.limbs }; }
    case 'terrain': return { node: terrainMesh(o) };
    case 'ground': { const m = new THREE.Mesh(new THREE.PlaneGeometry(o.size ?? 4000, o.size ?? 4000), mat(c, 1)); m.rotation.x = -Math.PI / 2; return { node: m }; }
    case 'water': { const m = new THREE.Mesh(new THREE.PlaneGeometry(o.size ?? 4000, o.size ?? 4000, 1, 1), new THREE.MeshStandardMaterial({ color: c || '#1c6e8c', roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.9 })); m.rotation.x = -Math.PI / 2; return { node: m }; }
    default: return { node: new THREE.Group() };
  }
}

/** Loads GLBs and builds the three.js scene once per spec (call before the first frame). */
export async function prepareScene3D(spec: Scene3DSpec): Promise<void> {
  if (built.has(spec)) return;
  const scene = new THREE.Scene();
  const [top, bot] = Array.isArray(spec.sky) ? spec.sky : [spec.sky ?? '#8fc4ea', spec.sky ?? '#dcecf7'];
  const cv = document.createElement('canvas'); cv.width = 2; cv.height = 256; const cx = cv.getContext('2d')!; const gr = cx.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, top); gr.addColorStop(1, bot); cx.fillStyle = gr; cx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; scene.background = tex;
  if (spec.fog) scene.fog = new THREE.Fog(spec.fog.color ?? bot, spec.fog.near ?? 500, spec.fog.far ?? 6000);
  const az = ((spec.sun?.azimuth ?? 40) * Math.PI) / 180, el = ((spec.sun?.elevation ?? 45) * Math.PI) / 180;
  const sun = new THREE.DirectionalLight('#fff4e0', spec.sun?.intensity ?? 2.0); sun.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(3000); scene.add(sun);
  scene.add(new THREE.HemisphereLight('#bcd8f5', '#5a6b4a', spec.ambient ?? 0.9));
  const objs: Built['objs'] = [];
  for (const o of spec.objects) {
    let node: THREE.Object3D, mixer: THREE.AnimationMixer | undefined, limbs: Record<string, THREE.Object3D> | undefined;
    if (o.kind === 'glb') {
      if (!o.url) throw new Error('scene3d: glb object needs "url" (or "library")');
      const g = await gltf.loadAsync(o.url); node = g.scene;
      if (g.animations.length) { mixer = new THREE.AnimationMixer(g.scene); const clip = typeof o.clip === 'string' ? THREE.AnimationClip.findByName(g.animations, o.clip) : g.animations[o.clip ?? 0]; if (clip) mixer.clipAction(clip).play(); }
    } else ({ node, limbs } = nodeFor(o));
    const holder = new THREE.Group(); holder.add(node); scene.add(holder);
    const base = new THREE.Vector3(...(o.pos ?? [0, 0, 0])), sc = typeof o.scale === 'number' ? new THREE.Vector3(o.scale, o.scale, o.scale) : new THREE.Vector3(...(o.scale ?? [1, 1, 1]));
    objs.push({ o, node: holder, mixer, base, baseScale: sc, limbs });
  }
  built.set(spec, { spec, scene, objs, terrain: spec.objects.find((o) => o.kind === 'terrain'), cam: new THREE.PerspectiveCamera(36.87, 1, 1, 200000) });
}

function camAt(spec: Scene3DSpec, t: number, W: number, H: number): { pos: THREE.Vector3; look: THREE.Vector3; fov: number; up: THREE.Vector3 } {
  const keys = [...spec.camera].sort((a, b) => a.t - b.t), origin = spec.origin ?? [0, 0];
  const at = (k: Cam3Key) => {
    const UP = new THREE.Vector3(0, 1, 0);
    if (k.map) { const m = camFromMap(k.map, origin, H), b = ((k.map.bearing ?? 0) * Math.PI) / 180; return { ...m, fov: 36.87, up: new THREE.Vector3(Math.sin(b), 0, -Math.cos(b)).multiplyScalar(1 - Math.cos(((k.map.pitch ?? 0) * Math.PI) / 180) > 0.02 ? 0 : 1).add(UP.clone().multiplyScalar(1 - Math.cos(((k.map.pitch ?? 0) * Math.PI) / 180) > 0.02 ? 1 : 0)) }; }
    if (k.orbit) { const { target, radius, azimuth, elevation } = k.orbit, a = (azimuth * Math.PI) / 180, e = (elevation * Math.PI) / 180, tg = new THREE.Vector3(...target); return { pos: tg.clone().add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(radius)), look: tg, fov: k.fov ?? 40, up: UP }; }
    return { pos: new THREE.Vector3(...(k.pos ?? [0, 200, 400])), look: new THREE.Vector3(...(k.look ?? [0, 0, 0])), fov: k.fov ?? 40, up: UP };
  };
  if (t <= keys[0].t) return at(keys[0]);
  for (let i = 1; i < keys.length; i++) if (t <= keys[i].t) {
    const a = at(keys[i - 1]), b = at(keys[i]), u = ease(keys[i].ease, c01((t - keys[i - 1].t) / Math.max(1e-6, keys[i].t - keys[i - 1].t)));
    return { pos: a.pos.clone().lerp(b.pos, u), look: a.look.clone().lerp(b.look, u), fov: a.fov + (b.fov - a.fov) * u, up: a.up.clone().lerp(b.up, u).normalize() };
  }
  return at(keys[keys.length - 1]);
}

function pathPos(path: [number, number][], dist: number, loop: boolean): { x: number; z: number; ang: number } {
  const seg: number[] = []; let L = 0; for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(d); L += d; }
  let s = loop ? ((dist % L) + L) % L : Math.min(dist, L);
  for (let i = 0; i < seg.length; i++) { if (s <= seg[i] || i === seg.length - 1) { const u = seg[i] ? Math.min(1, s / seg[i]) : 0, a = path[i], b = path[i + 1]; return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, ang: Math.atan2(b[0] - a[0], b[1] - a[1]) }; } s -= seg[i]; }
  return { x: path[0][0], z: path[0][1], ang: 0 };
}

export function renderScene3D(ctx: CanvasRenderingContext2D, W: number, H: number, spec: Scene3DSpec, t: number): void {
  const b = built.get(spec); if (!b) throw new Error('scene3d: call prepareScene3D(spec) first');
  if (!renderer || renderer.domElement.width !== W || renderer.domElement.height !== H) {
    renderer?.dispose();
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false }); renderer.setSize(W, H, false); renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  }
  for (const it of b.objs) {
    const { o, node, base, baseScale } = it, lt = t - (o.t ?? 0);
    node.visible = lt >= 0; if (lt < 0) continue;
    const g = o.grow ? backOut(lt / o.grow) : 1, rise = o.rise ? (1 - c01(lt / o.rise)) * -(typeof o.scale === 'number' ? o.scale : 1) * 2 : 0;
    node.scale.copy(baseScale).multiplyScalar(Math.max(0.0001, g));
    node.position.copy(base);
    if (o.snap && b.terrain) { const p0 = o.path?.length && o.speed ? pathPos(o.path, lt * o.speed, o.loop ?? false) : { x: base.x, z: base.z }; node.position.y += terrainHeight(b.terrain, p0.x, p0.z); }
    node.position.y += rise + (o.bob ? Math.sin(lt * 2.4) * o.bob : 0);
    node.rotation.set(...(o.rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180) as V3);
    if (o.spin) node.rotation.y += (lt * o.spin * Math.PI) / 180;
    if (o.kind === 'water') node.position.y += Math.sin(lt * 0.8) * 0.4;
    if (o.path?.length && o.speed) {
      const p = pathPos(o.path, lt * o.speed, o.loop ?? false); node.position.x = p.x; node.position.z = p.z; node.rotation.y = p.ang;
      const ph = lt * o.speed * 1.8, l = it.limbs;
      if (l) { l.legL.rotation.x = Math.sin(ph) * 0.7; l.legR.rotation.x = -Math.sin(ph) * 0.7; l.armL.rotation.x = -Math.sin(ph) * 0.6; l.armR.rotation.x = Math.sin(ph) * 0.6; node.position.y += Math.abs(Math.cos(ph)) * 0.06; }
    }
    it.mixer?.setTime(lt);
  }
  const c = camAt(spec, t, W, H); b.cam.aspect = W / H; b.cam.fov = c.fov; b.cam.near = Math.max(0.5, c.pos.length() * 0.0005); b.cam.far = 400000; b.cam.updateProjectionMatrix();
  b.cam.position.copy(c.pos); b.cam.up.copy(c.up); b.cam.lookAt(c.look);
  if (b.scene.fog instanceof THREE.Fog && spec.fog) { const k = Math.max(1, c.pos.distanceTo(c.look) / ((spec.fog.far ?? 6000) * 0.35)); b.scene.fog.near = (spec.fog.near ?? 500) * k; b.scene.fog.far = (spec.fog.far ?? 6000) * k; }   // fog follows the camera distance so high shots stay clear
  renderer.render(b.scene, b.cam);
  ctx.drawImage(renderer.domElement, 0, 0, W, H);
}
