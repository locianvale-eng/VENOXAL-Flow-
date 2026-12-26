// job.json as it is; a story.json is made into a job first (Blender scenes as drafts)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export function readJob(file, root) {
  const job = JSON.parse(fs.readFileSync(file, 'utf8')); if (job.project) return job;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-')), f = path.join(dir, 'job.json'), r = spawnSync(process.execPath, [path.join(root, 'scripts/story.mjs'), path.resolve(file), f, '--draft'], { encoding: 'utf8', cwd: root }); if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }
  const j = JSON.parse(fs.readFileSync(f, 'utf8')); fs.rmSync(dir, { recursive: true, force: true }); return j;
}
