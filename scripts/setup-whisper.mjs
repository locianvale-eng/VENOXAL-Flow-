#!/usr/bin/env node
// Installs faster-whisper (word timings) into the app's own Python environment ~/.venoxal/pyenv with the pinned versions
// of scripts/requirements.txt. Optional: when it cannot be installed the setup goes on and says so.
import './lib/brief.mjs';
import { spawnSync } from 'node:child_process';
import { PYENV, REQUIREMENTS, whisperPython } from './lib/whisper.mjs';

const run = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
const base = process.platform === 'win32' ? 'python' : 'python3';
const have = run(whisperPython(), ['-c', 'import faster_whisper, av; assert int(av.__version__.split(".")[0]) < 16']);
if (have.status === 0) { console.log('faster-whisper: already installed'); process.exit(0); }
console.log('faster-whisper: installing (about 200 MB)...');
let r = run(base, ['-m', 'venv', PYENV]);
if (r.status === 0) r = run(whisperPython({}), ['-m', 'pip', 'install', '-q', '--disable-pip-version-check', '-r', REQUIREMENTS]);
if (r.status === 0) console.log('faster-whisper: installed');
else console.log(`faster-whisper: NOT installed, word timings will be estimated. ${String(r.stderr || r.error || '').trim().split('\n').at(-1)}`);
