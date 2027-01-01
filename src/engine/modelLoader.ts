/**
 * One loader for every 3D model in the app (3D stage and 3D clips on the timeline): GLB, GLTF (with its .bin and textures, picked
 * together or as a .zip), OBJ and FBX; Draco, Meshopt and KTX2 compressed files; rigged and animated models.
 * A model comes back centred, standing on the ground and about 2.4 units big, wherever its own pivot is.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { strFromU8, unzipSync, zipSync, type Zippable } from 'three/examples/jsm/libs/fflate.module.js';
import type { Prop3DItem } from '../types/studio';
import { getDriveFileBlob } from './projectStorage';

export type ModelFormat = 'glb' | 'gltf' | 'obj' | 'fbx' | 'zip';
export interface LoadedModel { object: THREE.Object3D; animations: THREE.AnimationClip[] }

export const MODEL_EXTENSIONS = ['glb', 'gltf', 'obj', 'fbx', 'zip'] as const;
export const MODEL_SIZE = 2.4;
const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase() ?? '';
export const modelFormatOf = (name: string): ModelFormat | null => ((MODEL_EXTENSIONS as readonly string[]).includes(extOf(name)) ? (extOf(name) as ModelFormat) : null);
/** for file pickers; phones often know no type for these, so the endings are listed */
export const MODEL_ACCEPT = '.glb,.gltf,.obj,.fbx,.zip,.bin,.mtl,.png,.jpg,.jpeg,.webp,.ktx2,.tga,model/*,application/zip,application/octet-stream';
const COMPANION = ['bin', 'mtl', 'png', 'jpg', 'jpeg', 'webp', 'ktx2', 'tga', 'bmp'];
/** true when the picked files are one model with its .bin / .mtl / texture files */
export const isModelSet = (names: string[]) => names.some((n) => ['gltf', 'obj', 'fbx'].includes(extOf(n))) && names.every((n) => modelFormatOf(n) || COMPANION.includes(extOf(n)));

/** Several picked files of one model become one zip, so they are stored and exported together. */
export async function packModelFiles(files: File[]): Promise<File> {
  if (files.length === 1) return files[0];
  const main = files.find((f) => ['gltf', 'glb', 'fbx', 'obj'].includes(extOf(f.name)));
  if (!main) throw new Error('No 3D model among these files (GLB, GLTF, OBJ, FBX or ZIP).');
  const z: Zippable = {};
  for (const f of files) z[f.name] = [new Uint8Array(await f.arrayBuffer()), { level: 0 }];
  return new File([zipSync(z) as BlobPart], main.name.replace(/\.[^.]+$/, '.zip'), { type: 'application/zip' });
}

/** Moves the model so its middle is at x = z = 0 and its lowest point at y = 0, at one common size. */
export function normalizeModel(obj: THREE.Object3D): THREE.Group {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj, true);
  if (box.isEmpty()) throw new Error('There is no visible 3D shape in this file.');
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const k = MODEL_SIZE / Math.max(1e-6, size.x, size.y, size.z);
  // the file's own root transform stays as it is; the outer groups do the scaling and centring
  const inner = new THREE.Group(), wrapper = new THREE.Group();
  inner.add(obj); inner.scale.setScalar(k); inner.position.set(-center.x * k, -box.min.y * k, -center.z * k);
  wrapper.add(inner); wrapper.updateMatrixWorld(true); wrapper.userData.fileScale = 1 / k;   // times this = the size in the file
  return wrapper;
}

const tail = (u: string) => decodeURIComponent(u.split(/[?#]/)[0]).replace(/\\/g, '/').replace(/^.*?blob:[^/]*\/+/, '').toLowerCase();
const gltfJson = (buf: ArrayBuffer): any => {
  const dv = new DataView(buf);
  try { return dv.byteLength > 20 && dv.getUint32(0, true) === 0x46546c67 ? JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, dv.getUint32(12, true)))) : JSON.parse(new TextDecoder().decode(buf)); }
  catch { throw new Error('The file is damaged or is not a GLB/GLTF model.'); }
};

async function gltfLoader(manager: THREE.LoadingManager, json: any): Promise<GLTFLoader> {
  const loader = new GLTFLoader(manager), ext: string[] = json.extensionsUsed ?? [];
  if (ext.some((e) => e.includes('meshopt'))) loader.setMeshoptDecoder((await import('three/examples/jsm/libs/meshopt_decoder.module.js')).MeshoptDecoder);
  if (ext.includes('KHR_draco_mesh_compression')) loader.setDRACOLoader(new (await import('three/examples/jsm/loaders/DRACOLoader.js')).DRACOLoader());
  if (ext.includes('KHR_texture_basisu')) {
    const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js'), r = new THREE.WebGLRenderer();
    loader.setKTX2Loader(new KTX2Loader().detectSupport(r)); r.dispose(); r.forceContextLoss();
  }
  return loader;
}

/** Reads a model file. Throws an Error in plain words when it cannot be shown. */
export async function parseModel(blob: Blob, name: string): Promise<LoadedModel> {
  let format = modelFormatOf(name), data = await blob.arrayBuffer(), mainName = name;
  if (!format) throw new Error(`"${name}" is not a 3D model the app can read (GLB, GLTF, OBJ, FBX or ZIP).`);
  if (!data.byteLength) throw new Error(`"${name}" is empty.`);
  const manager = new THREE.LoadingManager(), urls: string[] = [], files = new Map<string, Uint8Array>();
  if (format === 'zip') {
    let un: Record<string, Uint8Array>;
    try { un = unzipSync(new Uint8Array(data)); } catch { throw new Error(`"${name}" is not a readable ZIP file.`); }
    for (const [k, v] of Object.entries(un)) if (v.length && !k.startsWith('__MACOSX/')) files.set(k.toLowerCase(), v);
    const main = ['glb', 'gltf', 'fbx', 'obj'].map((e) => [...files.keys()].filter((k) => extOf(k) === e).sort((a, b) => a.length - b.length)[0]).find(Boolean);
    if (!main) throw new Error(`"${name}" has no GLB, GLTF, FBX or OBJ model inside.`);
    mainName = main; format = modelFormatOf(main)!; data = files.get(main)!.slice().buffer as ArrayBuffer;
  }
  const lookup = (url: string) => { const u = tail(url), base = u.split('/').pop()!; return [...files.keys()].find((k) => k === u || k.endsWith('/' + u)) ?? [...files.keys()].find((k) => k.split('/').pop() === base); };
  const blobUrls = new Map<string, string>();
  manager.setURLModifier((url) => {
    if (/^(data:|https?:)/.test(url)) return url;
    const k = lookup(url); if (!k) return url;
    if (!blobUrls.has(k)) { const u = URL.createObjectURL(new Blob([files.get(k)! as BlobPart])); urls.push(u); blobUrls.set(k, u); }
    return blobUrls.get(k)!;
  });
  // textures load after the parse: wait for them, so the first picture is complete
  let settle: () => void = () => {}; let pending = false;
  const texturesDone = new Promise<void>((r) => { settle = r; });
  manager.onStart = () => { pending = true; }; manager.onLoad = () => settle();
  try {
    let out: LoadedModel;
    if (format === 'glb' || format === 'gltf') {
      const json = gltfJson(data);
      const missing = [...(json.buffers ?? []), ...(json.images ?? [])].map((x: any) => x.uri).filter((u: any) => typeof u === 'string' && !/^(data:|https?:)/.test(u) && !lookup(u));
      if (missing.length) throw new Error(`"${mainName}" also needs ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` and ${missing.length - 4} more` : ''}. Pick all the files together, or a ZIP with all of them.`);
      const g = await (await gltfLoader(manager, json)).parseAsync(data, '');
      out = { object: g.scene ?? g.scenes[0], animations: g.animations };
    } else if (format === 'fbx') {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js'), o = new FBXLoader(manager).parse(data, '');
      out = { object: o, animations: o.animations ?? [] };
    } else {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js'), loader = new OBJLoader(manager);
      const mtl = [...files.keys()].find((k) => extOf(k) === 'mtl');
      if (mtl) { const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js'); const m = new MTLLoader(manager).parse(strFromU8(files.get(mtl)!), ''); m.preload(); loader.setMaterials(m); }
      out = { object: loader.parse(new TextDecoder().decode(data)), animations: [] };
    }
    if (pending) await Promise.race([texturesDone, new Promise((r) => setTimeout(r, 15000))]);
    out.object.traverse((c) => {
      const m = c as THREE.Mesh; if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.frustumCulled = false;   // its box does not follow the bones
    });
    return { object: normalizeModel(out.object), animations: out.animations.filter((a) => a.duration > 0) };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    throw new Error(why.includes(mainName) || why.includes(name) ? why : `Could not read "${name}": ${why}`);
  } finally { setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 20000); }
}

const cache = new Map<string, Promise<LoadedModel>>();
export interface ModelRef { driveFileId?: string; url?: string; name?: string; format?: string }
export const propModelRef = (p: Prop3DItem): ModelRef => ({ driveFileId: p.driveFileId, url: p.customModelUrl, name: p.name, format: p.customModelFormat });
const keyOf = (r: ModelRef) => r.driveFileId ?? r.url ?? '';

/** Keeps a model that was just read, so it does not have to be read again. */
export function rememberModel(driveFileId: string, model: LoadedModel): void { cache.set(driveFileId, Promise.resolve(model)); }

/** The model of a prop or clip, from the app's storage (it is still there after a reload) or from a link. Do not change it: use instantiateModel. */
export function loadModel(ref: ModelRef): Promise<LoadedModel> {
  const key = keyOf(ref);
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      let blob = ref.driveFileId ? await getDriveFileBlob(ref.driveFileId) : null;
      if (!blob && ref.url) { try { const r = await fetch(ref.url); if (r.ok) blob = await r.blob(); } catch { /* an old temporary link */ } }
      if (!blob) throw new Error(`The file of "${ref.name ?? '3D model'}" is not on this device any more. Import it again.`);
      const file = (blob as File).name ?? '', fmt = modelFormatOf(file) ?? ref.format ?? modelFormatOf(ref.name ?? '') ?? modelFormatOf((ref.url ?? '').split(/[?#]/)[0]) ?? 'glb';
      return parseModel(blob, modelFormatOf(ref.name ?? '') ? ref.name! : `${ref.name ?? 'model'}.${fmt}`);
    })();
    cache.set(key, p); p.catch(() => cache.delete(key));
  }
  return p;
}
export const isModelLoaded = (ref: ModelRef) => cache.has(keyOf(ref));

/** An own copy (rigged models too), with its own materials and animation player. */
/** one clip, or several one after the other: [[second, clip], ...]; each goes over into the next in 0.2 seconds */
export type Clips = string | number | [number, string][];
export function clipPlayer(object: THREE.Object3D, animations: THREE.AnimationClip[], clips: [number, string][], speed = 1): ((t: number) => void) | null {
  const mixer = new THREE.AnimationMixer(object), list = clips.flatMap(([at, name]) => { const c = animations.find((x) => x.name === name); return c ? [{ at, c, a: mixer.clipAction(c.clone()) }] : []; }).sort((p, q) => p.at - q.at);
  if (!list.length) return null;
  return (t) => {
    const i = Math.max(0, list.filter((x) => x.at <= t).length - 1), k = i ? Math.min(1, Math.max(0, (t - list[i].at) / 0.2)) : 1, w = k * k * (3 - 2 * k), now = [[list[i], w], ...(w < 1 ? [[list[i - 1], 1 - w]] : [])] as [(typeof list)[0], number][];
    mixer.stopAllAction();
    for (const [x, weight] of now) { x.a.reset().play(); x.a.setEffectiveWeight(weight); x.a.time = Math.max(0, (t - x.at) * speed) % x.c.duration; }
    mixer.update(0);
  };
}
export function instantiateModel(model: LoadedModel): { object: THREE.Object3D; play: (o?: { clip?: Clips; speed?: number; loop?: boolean }) => ((t: number) => void) | null } {
  const object = cloneSkinned(model.object);
  object.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone(); });
  return {
    object,
    play: ({ clip, speed = 1, loop = true } = {}) => {
      if (clip === 'none') return null;
      if (Array.isArray(clip)) return clipPlayer(object, model.animations, clip, speed);
      const a = typeof clip === 'string' ? model.animations.find((x) => x.name === clip) ?? model.animations[0] : model.animations[clip ?? 0];
      if (!a) return null;
      const mixer = new THREE.AnimationMixer(object), action = mixer.clipAction(a);
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); action.clampWhenFinished = true; action.play();
      // time is a pure function of t, so the export and the preview show the same pose
      return (t: number) => { const s = Math.max(0, t * speed); action.reset().play(); mixer.setTime(loop ? s % a.duration : Math.min(s, a.duration - 1e-4)); };
    },
  };
}
