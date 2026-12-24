/** One list for the Library screen: files on this device, files of the shared library, and what is built into the app. */
import type { DriveFileRecord } from '../types/studio';
import { SFX_CATALOG } from './sfxLibrary';

export type LibraryKind = '3d' | 'music' | 'sfx' | 'voice' | 'image' | 'video';
/** a file of library/index.json as the server lists it */
export interface LibraryItem { id: string; kind: LibraryKind; title: string; fileName: string; tags: string[]; credit: string; creditNeeded: boolean; shareAlike: boolean; license: string; creator?: string; sourceUrl?: string; durationSec?: number; sizeBytes: number }
export interface ShelfItem { key: string; kind: LibraryKind; title: string; words: string; from: 'device' | 'library' | 'app'; durationSec?: number; sizeBytes?: number; credit?: string; creditNeeded?: boolean; device?: DriveFileRecord; library?: LibraryItem; sfxId?: string }

export const KIND_LABEL: Record<LibraryKind, string> = { '3d': '3D', music: 'Music', sfx: 'Sounds', voice: 'Voice', image: 'Images', video: 'Videos' };
export const FROM_LABEL = { device: 'On this device', library: 'Library', app: 'Built into the app' } as const;

export const kindOfFile = (f: DriveFileRecord): LibraryKind => (f.category === '3d-model' ? '3d' : f.category === 'photo' ? 'image' : f.category === 'video' ? 'video' : f.audioRole ?? 'music');

export function shelf(device: DriveFileRecord[], library: LibraryItem[]): ShelfItem[] {
  return [
    ...device.filter((f) => !f.builtIn).map((f): ShelfItem => ({ key: `d:${f.id}`, kind: kindOfFile(f), title: f.name, words: `${f.name} ${f.formatTag ?? ''}`, from: 'device', sizeBytes: f.sizeBytes, durationSec: f.durationSec, credit: f.credit, creditNeeded: !!f.credit, device: f })),
    ...library.map((i): ShelfItem => ({ key: `l:${i.id}`, kind: i.kind, title: i.title, words: `${i.title} ${i.id} ${i.creator ?? ''} ${i.tags.join(' ')}`, from: 'library', sizeBytes: i.sizeBytes, durationSec: i.durationSec, credit: i.credit, creditNeeded: i.creditNeeded, library: i })),
    ...device.filter((f) => f.builtIn).map((f): ShelfItem => ({ key: `d:${f.id}`, kind: '3d', title: f.name, words: f.name, from: 'app', device: f })),
    ...SFX_CATALOG.map((s): ShelfItem => ({ key: `s:${s.id}`, kind: 'sfx', title: s.name, words: `${s.name} ${s.category} ${s.description}`, from: 'app', durationSec: s.durationSec, sfxId: s.id })),
  ];
}
export function findOnShelf(items: ShelfItem[], query: string, kind?: LibraryKind): ShelfItem[] {
  const w = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => (!kind || i.kind === kind) && w.every((x) => i.words.toLowerCase().includes(x)));
}
