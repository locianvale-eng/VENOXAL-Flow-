/** Imported media kept on this device (IndexedDB), so a project still has its videos, pictures and sounds after a reload. */
import type { MediaAsset } from '../types/studio';
import { openStudioDb } from './projectStorage';

export const MEDIA_STORE = 'media_assets';
interface StoredAsset { id: string; asset: Omit<MediaAsset, 'objectUrl'>; blob: Blob }
const kept = new Map<string, string>();   // id -> the metadata that is stored

const run = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openStudioDb(); if (!db) throw new Error('This browser does not allow saving files (private mode?).');
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, mode), req = fn(tx.objectStore(MEDIA_STORE));
      tx.oncomplete = () => resolve(req.result); tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('not enough free space on this device'));
    });
  } finally { db.close(); }
};
const meta = ({ objectUrl: _url, ...a }: MediaAsset) => a;

/** Saves one asset if it is not saved yet (or its details changed). */
export async function keepAsset(asset: MediaAsset): Promise<void> {
  if (!asset.objectUrl) return;
  const m = JSON.stringify(meta(asset)); if (kept.get(asset.id) === m) return;
  const before = kept.get(asset.id); kept.set(asset.id, m);
  try {
    const old = before ? await run<StoredAsset | undefined>('readonly', (s) => s.get(asset.id)) : undefined;
    const blob = old?.blob ?? (await (await fetch(asset.objectUrl)).blob());
    await run('readwrite', (s) => s.put({ id: asset.id, asset: meta(asset), blob } satisfies StoredAsset));
  } catch (e) { kept.delete(asset.id); throw e; }
}
/** Everything saved on this device, with fresh links. */
export async function restoreAssets(): Promise<MediaAsset[]> {
  let all: StoredAsset[]; try { all = await run<StoredAsset[]>('readonly', (s) => s.getAll()); } catch { return []; }
  return all.map((x) => { const a: MediaAsset = { ...x.asset, objectUrl: URL.createObjectURL(x.blob) }; kept.set(x.id, JSON.stringify(x.asset)); return a; });
}
