/**
 * MCP tools to save the open project to a JSON file and open one again, so
 * Claude can keep its work on disk and render it later with `npm run render`.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { serveMediaFile } from './mediaFiles';
import { callBrowser, takeUpload } from './browserBridge';

export const PROJECTS_DIR = path.resolve(process.env.VENOXAL_PROJECTS_DIR || 'projects');

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

/** A bare name goes into the projects folder; a path is used as given. Always ends in .json. */
export function resolveProjectPath(nameOrPath: string): string {
  const trimmed = nameOrPath.trim();
  if (!trimmed) throw new Error('Give a file name or path.');
  const withExt = trimmed.toLowerCase().endsWith('.json') ? trimmed : `${trimmed}.json`;
  if (path.isAbsolute(withExt) || withExt.includes('/') || withExt.includes('\\')) return path.resolve(withExt);
  return path.join(PROJECTS_DIR, withExt.replace(/[^\w.\-]/g, '_'));
}

const mediaFileOf = (jsonPath: string) => jsonPath.replace(/\.json$/i, '.venoxal.zip');

export function registerProjectFileTools(server: McpServer): void {
  server.registerTool(
    'save_project',
    {
      title: 'Save project to file',
      description:
        `Saves the open project as JSON. A bare name is saved in ${PROJECTS_DIR}; a path is used as given. ` +
        'Render the file later without opening a browser: npm run render -- <file>. ' +
        'Media and 3D models the person imported are saved beside it as <name>.venoxal.zip; open_project loads both, and the app opens that zip on its own too.',
      inputSchema: { name: z.string().describe('File name (e.g. "teaser") or a full path ending in .json.') },
    },
    async ({ name }) => {
      try {
        const filePath = resolveProjectPath(name);
        const { project, mediaUploadId } = await callBrowser<{ project: unknown; mediaUploadId?: string }>('get_project', { media: true }, 5 * 60_000);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(project, null, 2));
        const mediaPath = mediaFileOf(filePath);
        if (mediaUploadId) takeUpload(mediaUploadId, mediaPath);
        return text({ savedTo: filePath, ...(mediaUploadId ? { media: mediaPath } : {}) });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'open_project',
    {
      title: 'Open project file',
      description:
        'Opens a project JSON file (saved by save_project, or written by hand) in the editor, replacing the open project as one undo step. ' +
        'Reports clips whose media is not loaded in this editor (missingMedia).',
      inputSchema: { name: z.string().describe('File name in the projects folder, or a full path to a .json file.') },
    },
    async ({ name }) => {
      try {
        const filePath = resolveProjectPath(name);
        if (!fs.existsSync(filePath)) throw new Error(`No project file at ${filePath}.`);
        const project = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const media = mediaFileOf(filePath);
        const mediaUrl = fs.existsSync(media) ? serveMediaFile({ path: media, name: path.basename(media) }) : undefined;
        return text(await callBrowser('load_project', { project, ...(mediaUrl ? { mediaUrl } : {}) }, 5 * 60_000));
      } catch (err) {
        return fail(err);
      }
    }
  );
}
