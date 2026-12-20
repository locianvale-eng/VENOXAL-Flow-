// bun scripts/make-example.ts  -> examples/shrine.job.json (the built-in demo project as a job file)
import { createInitialAssets, createInitialProject } from '../src/engine/initialProject';
import fs from 'node:fs';
const project = createInitialProject();
fs.writeFileSync('examples/shrine.job.json', JSON.stringify({ project, assets: createInitialAssets() }, null, 2));
console.log('wrote examples/shrine.job.json');
