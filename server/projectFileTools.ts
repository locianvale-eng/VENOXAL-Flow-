/**
 * MCP tools to save the open project to a JSON file and open one again, so
 * Claude can keep its work on disk and render it later with `npm run render`.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { callBrowser } from './browserBridge';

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

export function registerProjectFileTools(server: McpServer): void {
  server.registerTool(
    'save_project',
    {
      title: 'Save project to file',
      description:
        `Saves the open project as JSON. A bare name is saved in ${PROJECTS_DIR}; a path is used as given. ` +
        'Render the file later without opening a browser: npm run render -- <file>. ' +
        'Media the person imported in their browser is not inside the file.',
      inputSchema: { name: z.string().describe('File name (e.g. "teaser") or a full path ending in .json.') },
    },
    async ({ name }) => {
      try {
        const filePath = resolveProjectPath(name);
        const { project } = await callBrowser<{ project: unknown }>('get_project');
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(project, null, 2));
        return text({ savedTo: filePath });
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
        return text(await callBrowser('load_project', { project }));
      } catch (err) {
        return fail(err);
      }
    }
  );
}
