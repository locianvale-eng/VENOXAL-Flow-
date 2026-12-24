/**
 * MCP tools for the ready-made scenes: maps, charts, explainers, overlays and whole-video recipes.
 * Claude names a scene and fills in words and numbers; nothing has to be drawn or coded.
 */
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describeScenes } from '../src/engine/scenes/catalog';
import { buildRecipe, checkScenes, RECIPES, type Order } from '../src/engine/scenes/presets';
import { callBrowser } from './browserBridge';
import { runScriptToVideo, scriptToVideoShape, servedImages } from './voiceoverTools';

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] });

export function registerSceneTools(server: McpServer): void {
  server.registerTool('list_scenes', { title: 'List ready-made scenes', description: 'Ready-made maps, charts, explainer scenes, overlays, looks and whole-video recipes. Use these instead of drawing anything yourself. Without a name: one line each. With a name: all fields and an example.', inputSchema: { name: z.string().optional().describe('A scene, overlay or recipe, e.g. "map.route" or "top5".') } }, async ({ name }) => { try { return text(describeScenes(name)); } catch (e) { return fail(e); } });
  server.registerTool('add_scene', {
    title: 'Add ready-made scene', description: 'Puts one ready-made scene on the open timeline as one undo step, e.g. {"use":"map.country","place":"India"} or {"use":"chart.bars","items":[...]}. For overlays on top of a video use {"use":"overlay","overlay":[{"type":"name","text":"Asha Rao","sub":"Historian"}]}. See list_scenes.',
    inputSchema: { order: z.record(z.string(), z.any()).describe('The scene order: "use" plus its fields.'), startTime: z.number().min(0).optional().describe('Timeline seconds. Default: after the last picture (overlays: 0).'), duration: z.number().min(0.5).max(600).default(5) },
  }, async (a) => { try { const order = servedImages(a.order) as Order; checkScenes([order.use === 'overlay' ? { ...order, use: 'background' } : order]); return text(await callBrowser('add_scene', { ...a, order }, 180_000)); } catch (e) { return fail(e); } });
  const { scenes: _s, title: _t, idea: _i, ...rest } = scriptToVideoShape;
  server.registerTool('make_recipe_video', {
    title: 'Make a video from a recipe', description: `Builds a whole narrated video from a ready-made recipe (${Object.keys(RECIPES).join(', ')}): you only give the words and numbers. Records the free voice, places maps, charts and captions, and reviews the result. Replaces the timeline. Get the fields with list_scenes and the recipe name.`,
    inputSchema: { recipe: z.enum(Object.keys(RECIPES) as [string, ...string[]]), data: z.record(z.string(), z.any()).describe('Fields of the recipe. "say" is what the voice says in that part.'), ...rest },
  }, async ({ recipe, data, ...a }) => {
    try {
      const r = buildRecipe(recipe, data);
      return text(await runScriptToVideo(z.object(scriptToVideoShape).parse({ ...a, look: a.look ?? r.look, idea: r.title, scenes: r.scenes.map(({ say, duration, ...scene }) => ({ narration: say, scene })) })));
    } catch (e) { return fail(e); }
  });
}
