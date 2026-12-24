/**
 * /exports: a simple page listing the videos, thumbnails and subtitle files Claude exported, so they can be
 * watched or downloaded, also from a phone through the share link.
 */
import type { Express } from 'express';
import express from 'express';
import fs from 'fs';
import path from 'path';

const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.gif', '.png', '.jpg', '.srt']);
const IMAGE_EXT = /\.(gif|png|jpg)$/i;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface ExportEntry {
  name: string;
  sizeBytes: number;
  modifiedAt: number;
}

export function listExports(exportDir: string): ExportEntry[] {
  if (!fs.existsSync(exportDir)) return [];
  return fs
    .readdirSync(exportDir, { withFileTypes: true })
    // whole story videos (make_story_video) have a folder each: only the finished video and its thumbnail
    .flatMap((d) => (d.isDirectory() ? ['video.mp4', 'thumbnail.png'].map((f) => `${d.name}/${f}`).filter((f) => fs.existsSync(path.join(exportDir, f))) : [d.name]))
    .filter((name) => VIDEO_EXT.has(path.extname(name).toLowerCase()))
    .map((name) => {
      const st = fs.statSync(path.join(exportDir, name));
      return { name, sizeBytes: st.size, modifiedAt: st.mtimeMs };
    })
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export function renderExportsPage(entries: ExportEntry[]): string {
  const items = entries
    .map((e) => {
      const href = `/exports/files/${e.name.split('/').map(encodeURIComponent).join('/')}`;
      const mb = (e.sizeBytes / 1024 / 1024).toFixed(1);
      const when = new Date(e.modifiedAt).toLocaleString();
      const media = /\.srt$/i.test(e.name)
        ? '<p>Subtitle file (SRT): upload it to YouTube next to the video.</p>'
        : IMAGE_EXT.test(e.name)
        ? `<img src="${href}" alt="">`
        : `<video src="${href}" controls playsinline preload="metadata"></video>`;
      return `<li>${media}<div><a href="${href}" download>${escapeHtml(e.name)}</a><span>${mb} MB · ${escapeHtml(when)}</span></div></li>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Venoxal Flow exports</title>
<style>
body{margin:0;font:15px/1.4 system-ui,sans-serif;background:#0b0b10;color:#eee;padding:16px}
h1{font-size:20px;margin:0 0 12px}a{color:#a78bfa}ul{list-style:none;padding:0;margin:0;display:grid;gap:16px}
li{background:#16161f;border-radius:12px;padding:10px}video,img{width:100%;max-height:70vh;border-radius:8px;background:#000}
li div{display:flex;flex-direction:column;gap:2px;margin-top:6px;word-break:break-all}span{color:#999;font-size:13px}
</style></head><body>
<h1>Exported videos, thumbnails and subtitles</h1><p><a href="/">Open the editor</a></p>
${entries.length ? `<ul>${items}</ul>` : '<p>No exports yet. Ask Claude to export a video, or use Export in the editor.</p>'}
</body></html>`;
}

export function registerExportsPage(app: Express, exportDir: string): void {
  app.use('/exports/files', express.static(exportDir, { index: false, dotfiles: 'deny' }));
  app.get('/api/exports', (_req, res) => res.json(listExports(exportDir)));
  app.get(['/exports', '/exports/'], (_req, res) => {
    res.type('html').send(renderExportsPage(listExports(exportDir)));
  });
}
