#!/usr/bin/env node
// Installs OpenCV and ONNX Runtime (motion tracking, cut-outs) into the app's own Python environment ~/.venoxal/visionenv.
// Optional: when it cannot be installed the setup goes on and says so.
import './lib/brief.mjs';
import { spawnSync } from 'node:child_process';
import { VISIONENV, VISION_REQUIREMENTS, hasVision, visionPython } from './lib/vision.mjs';

const run = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
if (hasVision()) { console.log('tracking and cut-outs: already installed'); process.exit(0); }
console.log('tracking and cut-outs: installing OpenCV and ONNX Runtime (about 150 MB)...');
let r = run(process.platform === 'win32' ? 'python' : 'python3', ['-m', 'venv', VISIONENV]);
if (r.status === 0) r = run(visionPython({}), ['-m', 'pip', 'install', '-q', '--disable-pip-version-check', '-r', VISION_REQUIREMENTS]);
console.log(r.status === 0 ? 'tracking and cut-outs: installed' : `tracking and cut-outs: NOT installed, "track" and "cutout" will not work. ${String(r.stderr || r.error || '').trim().split('\n').at(-1)}`);
