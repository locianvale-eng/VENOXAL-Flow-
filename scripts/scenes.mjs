// node scripts/scenes.mjs            -> every ready-made scene, overlay, look and recipe, one line each
// node scripts/scenes.mjs map.route  -> fields and an example of one of them
import { tsImport } from 'tsx/esm/api';
const { describeScenes } = await tsImport('../src/engine/scenes/catalog.ts', import.meta.url);
try { console.log(describeScenes(process.argv[2])); } catch (e) { console.error(e.message); process.exit(1); }
