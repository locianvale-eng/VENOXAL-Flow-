/** Saves an imported 3D model on this device, after checking that it really can be shown. */
import type { DriveFileRecord } from '../types/studio';
import { modelFormatOf, parseModel, rememberModel, type ModelFormat } from './modelLoader';
import { saveDriveFile } from './projectStorage';

export interface StoredModel { record: DriveFileRecord; driveFileId: string; name: string; format: ModelFormat; animations: string[] }
export async function storeModelFile(file: File): Promise<StoredModel> {
  const model = await parseModel(file, file.name), format = modelFormatOf(file.name)!;
  const record: DriveFileRecord = {
    id: `drv_3d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: file.name, category: '3d-model',
    mimeType: file.type || 'model/gltf-binary', sizeBytes: file.size, createdAt: Date.now(), formatTag: format.toUpperCase(),
  };
  await saveDriveFile(record, file);
  rememberModel(record.id, model);
  window.dispatchEvent(new CustomEvent('venoxal:drive-file', { detail: record }));   // the Drive list shows it
  return { record, driveFileId: record.id, name: file.name.replace(/\.[^.]+$/, ''), format, animations: model.animations.map((a) => a.name) };
}
