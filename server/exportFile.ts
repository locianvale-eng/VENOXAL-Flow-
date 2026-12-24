/**
 * Renders the open project in the editor tab and writes the file on this
 * computer. Shared by export_video, make_shorts and make_episode.
 */
import fs from 'fs';
import path from 'path';
import { callBrowser } from './browserBridge';
import { autoApplyBrand } from './brandKit';

export interface ExportedFile {
  savedTo: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  /** What the brand kit put on the video, when it applies automatically. */
  brand?: unknown;
}

/** File-name-safe text. */
export function safeFileName(name: string, fallback = 'export.webm'): string {
  return path.basename(name).replace(/[^\w.\-]/g, '_') || fallback;
}

/**
 * full=false renders a 5 s preview. With baseName the file is called
 * <baseName>.<ext> (inside dir); otherwise <timestamp>_<editor's name>.
 * The saved brand kit goes on first when it is set to apply automatically (brand=false skips it).
 */
export async function exportVideoToFile(dir: string, opts: { full?: boolean; baseName?: string; brand?: boolean } = {}): Promise<ExportedFile> {
  const brandNote = await autoApplyBrand(opts.brand === false);
  const res = await callBrowser<{
    base64: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    width?: number;
    height?: number;
    fps?: number;
    durationSec?: number;
  }>('export_video', { full: opts.full !== false }, 15 * 60_000);
  fs.mkdirSync(dir, { recursive: true });
  const safeName = safeFileName(res.fileName);
  const ext = path.extname(safeName) || '.mp4';
  const filePath = opts.baseName ? path.join(dir, `${safeFileName(opts.baseName, 'video')}${ext}`) : path.join(dir, `${Date.now()}_${safeName}`);
  fs.writeFileSync(filePath, Buffer.from(res.base64, 'base64'));
  const { base64: _omit, ...info } = res;
  return { savedTo: filePath, ...info, ...(brandNote ? { brand: brandNote } : {}) };
}
