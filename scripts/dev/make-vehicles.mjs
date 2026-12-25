// Writes the built-in vehicles (src/engine/vehicles3d.ts) as GLB files for the Blender shots: public/assets/vehicles/<name>.glb
//   node scripts/dev/make-vehicles.mjs        run it again after a change of vehicles3d.ts
import fs from 'node:fs';
import path from 'node:path';
import { openPage, root } from '../lib/renderer.mjs';
const kinds = ['plane', 'fighter', 'helicopter', 'ship', 'submarine', 'boat', 'car', 'truck', 'train', 'walk', 'soldier', 'camel', 'rocket'], dir = path.join(root, 'public/assets/vehicles'); fs.mkdirSync(dir, { recursive: true });
const p = await openPage();
try { for (const k of kinds) { const b = Buffer.from(await p.page.evaluate((x) => window.venoxal.vehicleGlb(x), k), 'base64'); fs.writeFileSync(path.join(dir, `${k}.glb`), b); console.log(`${k}.glb ${(b.length / 1024).toFixed(0)} KB`); } } finally { await p.close?.(); }
