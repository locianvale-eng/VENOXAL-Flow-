/**
 * Renders the open project in the editor tab and writes the file on this
 * computer. Shared by export_video, make_shorts and make_episode.
 */
import fs from 'fs';
import path from 'path';
import { callBrowser } from './browserBridge';

export interface ExportedFile {
  savedTo: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
}

/** File-name-safe text. */
export function safeFileName(name: string, fallback = 'export.webm'): string {
  return path.basename(name).replace(/[^\w.\-]/g, '_') || fallback;
}

/**
 * full=false renders a 5 s preview. With baseName the file is called
 * <baseName>.<ext> (inside dir); otherwise <timestamp>_<editor's name>.
 */
export async function exportVideoToFile(dir: string, opts: { full?: boolean; baseName?: string } = {}): Promise<ExportedFile> {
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
  return { savedTo: filePath, ...info };
}
