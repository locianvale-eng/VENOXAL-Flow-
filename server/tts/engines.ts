/**
 * Free, local text-to-speech for voiceovers. Nothing is sent to a paid service:
 *
 *  - piper:    natural neural voices (English, Hindi and many more). Install once with
 *              `pip install piper-tts`; voices download by themselves on first use
 *              (about 60 MB each) into VENOXAL_VOICES_DIR (default .venoxal-voices/).
 *  - windows:  the voices built into Windows (System.Speech). No install.
 *  - mac:      the voices built into macOS (`say`). No install.
 *  - espeak:   espeak-ng on Linux (robotic, but always works offline).
 *
 * "auto" uses Piper when it is installed, else the computer's own voice.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { readWavInfo, silentWav } from './wav';
import {
  defaultPiperVoice,
  detectScriptLanguage,
  normalizeLanguage,
  parsePiperVoiceId,
  PIPER_VOICES,
  piperVoiceUrls,
  SYSTEM_VOICE_HINTS,
} from './voices';

/** "silent" makes no sound: each line gets a quiet gap timed from its word count, so captions still play (used by the demo when no voice is installed). */
export const TTS_ENGINES = ['auto', 'piper', 'windows', 'mac', 'espeak', 'silent'] as const;
export type TtsEngineChoice = (typeof TTS_ENGINES)[number];
export type TtsEngine = Exclude<TtsEngineChoice, 'auto'>;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(cmd: string, args: string[], opts: { input?: string; timeoutMs?: number } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: String(err) });
      return;
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), opts.timeoutMs ?? 120_000);
    child.stdout?.on('data', (d) => (stdout += d.toString()));
    child.stderr?.on('data', (d) => (stderr += d.toString()));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(err) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (opts.input !== undefined) child.stdin?.end(opts.input, 'utf8');
    else child.stdin?.end();
  });
}

export function voicesDir(): string {
  return path.resolve(process.env.VENOXAL_VOICES_DIR || path.join(process.cwd(), '.venoxal-voices'));
}

// ---------------------------------------------------------------- detection

let piperCmd: Promise<string[] | null> | null = null;

/** The command that runs Piper: VENOXAL_PIPER_BIN, `piper`, or `python -m piper`. */
export function findPiper(): Promise<string[] | null> {
  if (!piperCmd) {
    piperCmd = (async () => {
      const candidates: string[][] = [];
      if (process.env.VENOXAL_PIPER_BIN) candidates.push([process.env.VENOXAL_PIPER_BIN]);
      candidates.push(['piper']);
      for (const py of process.platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python']) {
        candidates.push([py, '-m', 'piper']);
      }
      for (const c of candidates) {
        const res = await run(c[0], [...c.slice(1), '--help'], { timeoutMs: 20_000 });
        if (res.code === 0 && /-m|--model/.test(res.stdout + res.stderr)) return c;
      }
      return null;
    })();
  }
  return piperCmd;
}

let espeakCmd: Promise<string | null> | null = null;
function findEspeak(): Promise<string | null> {
  if (!espeakCmd) {
    espeakCmd = (async () => {
      for (const c of ['espeak-ng', 'espeak']) {
        const res = await run(c, ['--version'], { timeoutMs: 10_000 });
        if (res.code === 0) return c;
      }
      return null;
    })();
  }
  return espeakCmd;
}

export interface EngineStatus {
  engine: TtsEngine;
  available: boolean;
  note: string;
}

export async function engineStatus(): Promise<EngineStatus[]> {
  const piper = await findPiper();
  const espeak = process.platform === 'linux' || process.platform === 'freebsd' ? await findEspeak() : null;
  return [
    {
      engine: 'piper',
      available: !!piper,
      note: piper
        ? `Installed (${piper.join(' ')}). Natural voices; each new voice downloads once (~60 MB) into ${voicesDir()}.`
        : 'Not installed. Best free voices (English, Hindi and more): run `pip install piper-tts` once, then restart the app.',
    },
    { engine: 'windows', available: process.platform === 'win32', note: 'Voices built into Windows (English included; other languages such as Hindi need their speech pack under Settings > Time & language > Speech).' },
    { engine: 'mac', available: process.platform === 'darwin', note: 'Voices built into macOS (Samantha, Daniel... for English; Lekha / Kiyara for Hindi, added in System Settings > Accessibility > Spoken Content).' },
    { engine: 'espeak', available: !!espeak, note: espeak ? 'espeak-ng: always works offline, robotic sound.' : 'espeak-ng not found (Linux: sudo apt install espeak-ng).' },
  ];
}

export async function installedPiperVoices(): Promise<string[]> {
  const dir = voicesDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.onnx') && fs.existsSync(path.join(dir, `${f}.json`)))
    .map((f) => f.replace(/\.onnx$/, ''));
}

// ---------------------------------------------------------------- Piper voices

const downloads = new Map<string, Promise<string>>();

async function downloadTo(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
  const tmp = `${dest}.part`;
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(tmp, dest);
}

/** Path of a Piper voice model, downloading it the first time. Accepts a path to your own .onnx file too. */
export function ensurePiperVoice(voice: string): Promise<string> {
  if (voice.endsWith('.onnx')) {
    const p = path.resolve(voice.replace(/^~(?=$|[\\/])/, os.homedir()));
    if (!fs.existsSync(p) || !fs.existsSync(`${p}.json`)) {
      return Promise.reject(new Error(`Piper voice not found: ${p} (its .onnx.json must sit next to it).`));
    }
    return Promise.resolve(p);
  }
  if (!parsePiperVoiceId(voice)) return Promise.reject(new Error(`"${voice}" is not a Piper voice name (example: en_US-lessac-medium).`));
  const dir = voicesDir();
  const model = path.join(dir, `${voice}.onnx`);
  if (fs.existsSync(model) && fs.existsSync(`${model}.json`)) return Promise.resolve(model);
  let pending = downloads.get(voice);
  if (!pending) {
    pending = (async () => {
      fs.mkdirSync(dir, { recursive: true });
      const urls = piperVoiceUrls(voice);
      try {
        await downloadTo(urls.config, `${model}.json`);
        await downloadTo(urls.model, model);
      } catch (err) {
        fs.rmSync(`${model}.json`, { force: true });
        throw new Error(
          `Could not download the Piper voice "${voice}" (${err instanceof Error ? err.message : String(err)}). ` +
            `Check the internet connection, or put ${voice}.onnx and ${voice}.onnx.json in ${dir} by hand.`
        );
      }
      return model;
    })().finally(() => downloads.delete(voice));
    downloads.set(voice, pending);
  }
  return pending;
}

// ---------------------------------------------------------------- speaking

export interface SpeakRequest {
  text: string;
  outFile: string;
  engine?: TtsEngineChoice;
  /** Piper voice name / .onnx path, or a system voice name. Empty: the default voice for the language. */
  voice?: string;
  /** "en", "english", "hindi"... Default English, or Hindi when the script is written in Devanagari. */
  language?: string;
  gender?: 'female' | 'male';
  /** 0.5-2, 1 = normal. */
  speed?: number;
}

export interface SpeakResult {
  file: string;
  durationSec: number;
  engine: TtsEngine;
  voice: string;
}

export interface ResolvedVoice {
  engine: TtsEngine;
  voice: string;
  language: string;
  notes: string[];
}

/** Picks the engine and voice for a request (downloading the Piper voice if needed). */
export async function resolveVoice(req: Pick<SpeakRequest, 'engine' | 'voice' | 'language' | 'gender'>, sample = ''): Promise<ResolvedVoice> {
  const language = normalizeLanguage(req.language) ?? detectScriptLanguage(sample);
  const notes: string[] = [];
  let engine = req.engine ?? 'auto';
  const voiceLooksPiper = !!req.voice && (req.voice.endsWith('.onnx') || !!parsePiperVoiceId(req.voice));
  if (engine === 'auto') {
    if ((await findPiper()) && (voiceLooksPiper || !req.voice)) engine = 'piper';
    else if (process.platform === 'win32') engine = 'windows';
    else if (process.platform === 'darwin') engine = 'mac';
    else engine = 'espeak';
  }
  if (engine === 'piper') {
    if (!(await findPiper())) throw new Error('Piper is not installed. Run `pip install piper-tts` once and restart the app, or use engine "auto".');
    const voice = req.voice || defaultPiperVoice(language, req.gender) || defaultPiperVoice('en', req.gender)!;
    if (!req.voice && !PIPER_VOICES.some((v) => v.language === language)) notes.push(`No hand-picked Piper voice for "${language}", using ${voice}.`);
    try {
      await ensurePiperVoice(voice);
      return { engine, voice, language, notes };
    } catch (err) {
      if (req.engine === 'piper') throw err;
      notes.push(`${err instanceof Error ? err.message : String(err)} Used the computer's own voice instead.`);
      engine = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'espeak';
    }
  }
  if (engine === 'silent') return { engine, voice: '', language, notes: ['No voice: the video is silent and shows captions only.'] };
  if (engine === 'espeak' && !(await findEspeak())) {
    throw new Error('No voice engine found. Install Piper (`pip install piper-tts`), or espeak-ng on Linux.');
  }
  if (engine === 'windows' && process.platform !== 'win32') throw new Error('The "windows" voice engine only runs on Windows.');
  if (engine === 'mac' && process.platform !== 'darwin') throw new Error('The "mac" voice engine only runs on macOS.');
  const hints = SYSTEM_VOICE_HINTS[language];
  const voice = req.voice && !voiceLooksPiper ? req.voice : engine === 'espeak' ? (hints?.espeak ?? language) : '';
  if (engine !== 'espeak' && !voice && language === 'hi') notes.push('Using the computer\'s Hindi voice if one is installed.');
  return { engine, voice, language, notes };
}

function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

/** Speaks one line into a WAV file with an already resolved voice. */
export async function speakLine(text: string, outFile: string, v: ResolvedVoice, speed = 1): Promise<SpeakResult> {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Nothing to say.');
  const rate = Math.max(0.5, Math.min(2, speed));
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const textFile = `${outFile}.txt`;
  fs.writeFileSync(textFile, clean, 'utf8');
  let res: RunResult;
  try {
    switch (v.engine) {
      case 'silent': {
        // About 2.6 words a second, like a calm narrator, and at least 1.2 s.
        const words = clean.split(' ').length;
        fs.writeFileSync(outFile, silentWav(Math.max(1.2, words / 2.6 / rate)));
        res = { code: 0, stdout: '', stderr: '' };
        break;
      }
      case 'piper': {
        const cmd = (await findPiper())!;
        const model = await ensurePiperVoice(v.voice);
        res = await run(cmd[0], [...cmd.slice(1), '-m', model, '-f', outFile, '--length-scale', (1 / rate).toFixed(3)], { input: clean });
        break;
      }
      case 'espeak': {
        const cmd = (await findEspeak())!;
        res = await run(cmd, ['-v', v.voice || 'en-us', '-s', String(Math.round(165 * rate)), '-w', outFile, '-f', textFile]);
        break;
      }
      case 'mac': {
        const hints = SYSTEM_VOICE_HINTS[v.language]?.mac ?? [];
        const voices = v.voice ? [v.voice] : [...hints, ''];
        res = { code: 1, stdout: '', stderr: 'no voice' };
        for (const name of voices) {
          const args = [...(name ? ['-v', name] : []), '-r', String(Math.round(180 * rate)), '--data-format=LEI16@22050', '-o', outFile, '-f', textFile];
          res = await run('say', args);
          if (res.code === 0) break;
        }
        break;
      }
      case 'windows': {
        const culture = SYSTEM_VOICE_HINTS[v.language]?.windowsCulture ?? '';
        const script = [
          'Add-Type -AssemblyName System.Speech',
          '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
          v.voice
            ? `$s.SelectVoice(${psQuote(v.voice)})`
            : `$v = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq ${psQuote(culture)} } | Select-Object -First 1; if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }`,
          `$s.Rate = ${Math.max(-10, Math.min(10, Math.round((rate - 1) * 10)))}`,
          `$s.SetOutputToWaveFile(${psQuote(outFile)})`,
          `$s.Speak((Get-Content -LiteralPath ${psQuote(textFile)} -Raw -Encoding UTF8))`,
          '$s.Dispose()',
        ].join('; ');
        res = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
        break;
      }
    }
  } finally {
    fs.rmSync(textFile, { force: true });
  }
  if (res.code !== 0 || !fs.existsSync(outFile)) {
    throw new Error(`The ${v.engine} voice could not speak this line: ${(res.stderr || res.stdout).trim().slice(0, 400) || `exit ${res.code}`}`);
  }
  const info = readWavInfo(fs.readFileSync(outFile));
  if (info.durationSec < 0.05) throw new Error(`The ${v.engine} voice produced an empty recording.`);
  return { file: outFile, durationSec: Number(info.durationSec.toFixed(3)), engine: v.engine, voice: v.voice };
}

/** Lists the computer's own voices (Windows / macOS / espeak-ng), for list_voices. */
export async function systemVoices(): Promise<{ name: string; language: string }[]> {
  if (process.platform === 'win32') {
    const res = await run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Culture.Name }',
    ]);
    return res.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        const [name, language] = l.split('|');
        return { name: name.trim(), language: (language ?? '').trim() };
      });
  }
  if (process.platform === 'darwin') {
    const res = await run('say', ['-v', '?']);
    return res.stdout
      .split('\n')
      .map((l) => /^(.+?)\s{2,}([a-z]{2}[_-][A-Z]{2})/.exec(l))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ name: m[1].trim(), language: m[2] }));
  }
  const espeak = await findEspeak();
  if (!espeak) return [];
  const res = await run(espeak, ['--voices']);
  return res.stdout
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p.length >= 4)
    .map((p) => ({ name: p[1], language: p[1] }))
    .filter((v) => /^(hi|en)/.test(v.name));
}
