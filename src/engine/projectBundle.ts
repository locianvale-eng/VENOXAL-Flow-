/**
 * One project as one .zip file: project.json plus every imported video, picture, sound and 3D model it uses, so it opens complete on
 * another phone or computer.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'three/examples/jsm/libs/fflate.module.js';
import type { DriveFileRecord, MediaAsset, StudioProject } from '../types/studio';
import { getDriveFileBlob, hydrateProject, listDriveFiles, saveDriveFile } from './projectStorage';

interface Manifest { version: 1; assets: (Omit<MediaAsset, 'objectUrl'> & { file: string })[]; models: (DriveFileRecord & { file: string })[] }

/** Ids of the stored 3D files a project needs: on the 3D stage and in 3D clips. */
export function modelIdsOf(project: StudioProject): string[] {
  const ids = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'driveFileId' && typeof x === 'string') ids.add(x); else walk(x); }
  };
  walk(project.scene3D); project.tracks.forEach((t) => t.clips.forEach((c) => walk(c.scene3d)));
  return [...ids];
}
const usedAssets = (p: StudioProject, assets: Record<string, MediaAsset>) =>
  [...new Set(p.tracks.flatMap((t) => t.clips.map((c) => c.assetId)))].map((id) => (id ? assets[id] : undefined)).filter((a): a is MediaAsset => !!a?.objectUrl);
export const hasMedia = (p: StudioProject, assets: Record<string, MediaAsset>) => usedAssets(p, assets).length + modelIdsOf(p).length > 0;

export async function packProject(project: StudioProject, assets: Record<string, MediaAsset>): Promise<Blob> {
  const z: Zippable = {}, m: Manifest = { version: 1, assets: [], models: [] }, clean = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(-60);
  const add = async (path: string, b: Blob) => { z[path] = [new Uint8Array(await b.arrayBuffer()), { level: 0 }]; };
  for (const { objectUrl, ...a } of usedAssets(project, assets)) { const file = `media/${a.id}_${clean(a.name)}`; await add(file, await (await fetch(objectUrl!)).blob()); m.assets.push({ ...a, file }); }
  const records = await listDriveFiles();
  for (const id of modelIdsOf(project)) {
    const blob = await getDriveFileBlob(id), rec = records.find((r) => r.id === id); if (!blob || !rec) continue;   // removed from the Drive by the person
    const file = `models/${id}_${clean(rec.name)}`; await add(file, blob); m.models.push({ ...rec, file });
  }
  z['project.json'] = strToU8(JSON.stringify(project)); z['media.json'] = strToU8(JSON.stringify(m));
  return new Blob([zipSync(z) as BlobPart], { type: 'application/zip' });
}

/** Opens a .zip made by packProject, or a plain project .json. The models are stored on this device; the assets come back with links. */
export async function unpackProject(file: Blob): Promise<{ project: StudioProject; assets: MediaAsset[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer()), bad = new Error('This is not a Venoxal Flow project file.');
  let files: Record<string, Uint8Array>;
  try { files = bytes[0] === 0x50 && bytes[1] === 0x4b ? unzipSync(bytes) : { 'project.json': bytes }; } catch { throw bad; }
  let raw: Partial<StudioProject>, m: Manifest | null;
  try { raw = JSON.parse(strFromU8(files['project.json'])); m = files['media.json'] ? JSON.parse(strFromU8(files['media.json'])) : null; } catch { throw bad; }
  if (!Array.isArray(raw?.tracks)) throw bad;
  for (const { file: f, ...rec } of m?.models ?? []) if (files[f] && !(await getDriveFileBlob(rec.id))) { await saveDriveFile(rec, new Blob([files[f] as BlobPart])); window.dispatchEvent(new CustomEvent('venoxal:drive-file', { detail: rec })); }
  const MIME: Record<string, string> = { opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };
  const assets = (m?.assets ?? []).filter((a) => files[a.file]).map(({ file: f, ...a }): MediaAsset => ({ ...a, objectUrl: URL.createObjectURL(new Blob([files[f] as BlobPart], { type: MIME[f.split('.').pop()!.toLowerCase()] })) }));
  return { project: hydrateProject(raw), assets };
}
