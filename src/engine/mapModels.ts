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
import { clipPlayer } from './modelLoader';
import { measurePose } from './modelMeasure';
import { poseBasis, type Axis } from './modelPose';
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
  /** axis of the file the model looks along (library models know it; a file that travels along `path` is measured; otherwise '+z') */ front?: Axis;
  /** the file's up side (default '+y') */ up?: Axis; /** file name, helps to tell a plane from a ship */ name?: string;
  /** metres above the ground */
  heightM?: number;
  /** animation clip name or index (default 0); animSpeed = clip seconds per scene second; loop (default true) */
  clip?: string | number; animSpeed?: number; loop?: boolean;
  /** pop-in seconds (scale overshoot), default 0.4 */
  pop?: number;
  /** a person of the 3D library (job: "model": "farmer"): walks or runs along its path, stands before and after */ person?: boolean;
  shadow?: number;
}
export interface Sun { azimuth?: number; elevation?: number; intensity?: number; ambient?: number }

interface Loaded { play?: (t: number) => void; m: MapModel; root: THREE.Group; holder: THREE.Group; mixer?: THREE.AnimationMixer; /** wheels: they turn only while it drives */ rolls?: boolean; clipDur: number; size: number }
let loaded: Loaded[] = [], loadedFor: MapModel[] | null = null;
const loader = new GLTFLoader();

/** download + analyse every model once (setup) */
export async function prepareModels(models: MapModel[]): Promise<void> {
  if (loadedFor === models) return;
  loaded = [];
  for (const m of models) {
    if (!m.url) throw new Error('geo model needs file / library / url');
    const g = await loader.loadAsync(m.url);
    const holder = new THREE.Group(), root = new THREE.Group(); root.add(g.scene); holder.add(root);
    // front and up side: as given (or found by model-check); a travelling file that nobody checked is measured here
    const pose = m.front || m.up ? { front: m.front ?? '+z', up: m.up ?? '+y' } as const : m.path?.length && m.heading === undefined ? measurePose(g.scene, m.name ?? m.url) : null;
    if (pose && !(pose.front === '+z' && pose.up === '+y')) { const [r, u, f] = poseBasis(pose); root.applyMatrix4(new THREE.Matrix4().set(r[0], r[1], r[2], 0, u[0], u[1], u[2], 0, f[0], f[1], f[2], 0, 0, 0, 0, 1)); root.updateMatrixWorld(true); }
    const box = new THREE.Box3().setFromObject(g.scene), size = box.getSize(new THREE.Vector3()), big = Math.max(size.x, size.y, size.z, 1e-6), c = box.getCenter(new THREE.Vector3());
    // a file saved far away from its own zero point would stand somewhere else on the map
    if (Math.abs(c.x) > size.x / 2 || Math.abs(c.z) > size.z / 2) { root.position.x -= c.x; root.position.z -= c.z; root.position.y -= box.min.y; }
    g.scene.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { me.castShadow = false; me.frustumCulled = false; } });
    let mixer: THREE.AnimationMixer | undefined, rolls = false, clipDur = 1, play: Loaded['play'];
    if (m.person && g.animations.length && m.clip === undefined && m.path?.length) {
      const ks = [...m.path].sort((a, b) => a.t - b.t), t0 = m.t ?? 0; play = clipPlayer(g.scene, g.animations, [[0, 'idle'], [Math.max(0.01, ks[0].t - t0), 'walk'], [ks[ks.length - 1].t - t0, 'idle']], m.animSpeed) ?? undefined;
    } else if (g.animations.length) {
      mixer = new THREE.AnimationMixer(g.scene);
      const clip = typeof m.clip === 'string' ? THREE.AnimationClip.findByName(g.animations, m.clip) : (m.person && m.clip === undefined && g.animations.find((a) => a.name === 'idle')) || g.animations[m.clip ?? 0];
      if (clip) { rolls = clip.tracks.length > 0 && clip.tracks.every((k) => /^wheel_\d+\./.test(k.name)); mixer.clipAction(clip).play(); clipDur = clip.duration || 1; }
    }
    loaded.push({ m, play, root, holder, mixer, rolls, clipDur, size: big });
  }
  loadedFor = models;
}

let R: THREE.WebGLRenderer | null = null, scene: THREE.Scene | null = null, cam: THREE.PerspectiveCamera | null = null, world: THREE.Group | null = null, sunL: THREE.DirectionalLight | null = null, amb: THREE.HemisphereLight | null = null;
let blobTex: THREE.CanvasTexture | null = null;
const blobs: THREE.Mesh[] = [];

function init(W: number, H: number) {
  if (R && R.domElement.width === W && R.domElement.height === H) return;
  R?.dispose();
  R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); R.setSize(W, H, false); R.setPixelRatio(1);
  R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.NoToneMapping;
  scene = new THREE.Scene(); world = new THREE.Group(); scene.add(world);
  amb = new THREE.HemisphereLight(0xdfeaff, 0x5a6a4a, 0.9); scene.add(amb);
  sunL = new THREE.DirectionalLight(0xfff1dc, 2.2); scene.add(sunL); scene.add(sunL.target);
  cam = new THREE.PerspectiveCamera(36.87, W / H, 1, 1e6);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c); blobTex.colorSpace = THREE.SRGBColorSpace;
}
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
export function renderModels(v: View, models: MapModel[], t: number, resolve: (p: LL | string) => LL, sun?: Sun): HTMLCanvasElement | null {
  if (loadedFor !== models) throw new Error('geo models: prepareModels() was not awaited');
  init(v.W, v.H);
  const f = v.f, sinP = v.sinP, cosP = v.cosP;
  world!.clear(); blobs.length = 0; let shown = 0;
  world!.rotation.y = (v.cam.bearing * Math.PI) / 180;
  for (const L of loaded) {
    const m = L.m, t0 = m.t ?? 0, end = m.dur != null ? t0 + m.dur : Infinity;
    if (t < t0 || t > end + 0.01) continue;
    const { p, dirDeg } = posAt(m, t, resolve), [dx, dz] = rel(v, p);
    const mpp = metresPerPixel(v.cam.zoom, p[1]);           // metres per world-px at the camera zoom
    const unit = (m.sizeM ? m.sizeM / L.size : (m.scale ?? 1)) / mpp;   // model units -> world px
    const popD = m.pop ?? 0.4, pop = popD > 0 ? Math.max(0.001, backOut((t - t0) / popD)) : 1;
    const out = end === Infinity ? 1 : smooth((end + 0.01 - t) / 0.3);
    const hd = (m.heading ?? 0) + (dirDeg ?? 0);
    L.holder.position.set(dx, ((m.heightM ?? 0) / mpp), dz);
    L.holder.rotation.y = Math.PI - (hd * Math.PI) / 180;      // model forward = +Z; compass heading is clockwise from north (-Z)
    L.holder.scale.setScalar(unit * pop * Math.max(0.001, out));
    if (L.play) L.play(Math.max(0, t - t0)); else if (L.mixer) { const drives = L.rolls ? m.path?.map((k) => k.t) ?? [0] : null, lt = (drives ? Math.max(0, Math.min(t, Math.max(...drives)) - Math.min(...drives)) : Math.max(0, t - t0)) * (m.animSpeed ?? 1); L.mixer.setTime(m.loop === false ? Math.min(lt, L.clipDur - 1e-3) : lt % L.clipDur); }
    world!.add(L.holder);
    const foot = (m.sizeM ? m.sizeM : L.size) / mpp, bm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: (m.shadow ?? 1) * pop * out }));
    bm.rotation.x = -Math.PI / 2; bm.position.set(dx, 0.2, dz); bm.scale.setScalar(foot * 0.9 * Math.min(pop, 1.2)); bm.renderOrder = -1; world!.add(bm); blobs.push(bm); shown++;
  }
  if (!shown) return null;
  // sun: matches the imagery's illumination (default: from the south-east, 50 deg up)
  const az = ((sun?.azimuth ?? 150) * Math.PI) / 180, el = ((sun?.elevation ?? 50) * Math.PI) / 180;
  sunL!.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(f); sunL!.target.position.set(0, 0, 0);
  sunL!.intensity = sun?.intensity ?? 2.2; amb!.intensity = sun?.ambient ?? 0.9;
  // sun is given in map (north-up) space; the world group is rotated by the bearing, so rotate the light with it
  const rotY = world!.rotation.y; const sp = sunL!.position; const cx = sp.x * Math.cos(rotY) + sp.z * Math.sin(rotY), cz = -sp.x * Math.sin(rotY) + sp.z * Math.cos(rotY); sp.x = cx; sp.z = cz;
  cam!.aspect = v.W / v.H; cam!.near = f * 0.02; cam!.far = f * 40; cam!.updateProjectionMatrix();
  cam!.position.set(0, f * cosP, f * sinP); cam!.up.set(0, sinP, -cosP); cam!.lookAt(0, 0, 0);
  R!.render(scene!, cam!);
  return R!.domElement;
}
