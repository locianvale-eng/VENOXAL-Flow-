// Word timings with faster-whisper (Python, optional). Install: node scripts/setup-whisper.mjs (part of npm run setup:jobs).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REQUIREMENTS = path.resolve(here, '../requirements.txt');
export const PYENV = path.join(os.homedir(), '.venoxal/pyenv');
const venvPy = path.join(PYENV, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python3');

/** The Python that has faster-whisper: $WHISPER_PYTHON, the app's own ~/.venoxal/pyenv, or the system one. */
export const whisperPython = (env = process.env) => env.WHISPER_PYTHON || (fs.existsSync(venvPy) ? venvPy : process.platform === 'win32' ? 'python' : 'python3');

/** What went wrong and what to do, from Python's error output. */
export function explainWhisperError(text) {
  const last = String(text).trim().split('\n').filter(Boolean).at(-1) ?? 'no output', fix = 'run: node scripts/setup-whisper.mjs';
  if (/metadata_errors|module 'av'/.test(text)) return `faster-whisper does not work with the installed PyAV version (${last}); ${fix}`;
  if (/No module named|ENOENT|not recognized/.test(text)) return `faster-whisper is not installed (${last}); ${fix}`;
  if (/huggingface|LocalEntryNotFound|ConnectError|ProxyError|Max retries|snapshot|Hub/i.test(text)) return `the speech model could not be downloaded from huggingface.co (${last.slice(0, 160)}); check the internet or set WHISPER_MODEL to a model folder`;
  return last.slice(0, 300);
}

/** Writes [{word,start,end}] to outJson and returns the word count. Throws an Error that says what is wrong and how to fix it. */
export function transcribeWords(audio, outJson, { lang = 'auto', model = process.env.WHISPER_MODEL || 'small', python = whisperPython(), timeout = 1800000 } = {}) {
  const r = spawnSync(python, [path.join(here, 'whisper.py'), audio, outJson, lang, model], { encoding: 'utf8', timeout, maxBuffer: 1 << 26 });
  if (r.error || r.status !== 0) throw new Error(`word timings failed: ${explainWhisperError(r.error ? String(r.error) : r.stderr || r.stdout)}`);
  return Number(r.stdout.trim().split('\n').at(-1).split(' ')[0]);
}
