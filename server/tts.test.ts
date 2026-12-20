import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { readWavInfo, silentWav } from './tts/wav';
import { defaultPiperVoice, detectScriptLanguage, normalizeLanguage, parsePiperVoiceId, PIPER_VOICES, piperVoiceUrls } from './tts/voices';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'venoxal-tts-'));

// A stand-in Piper: answers --help and writes 1.5 s of silence to -f. Set before engines.ts looks for Piper.
const fakePiper = path.join(tmp, 'fake-piper.sh');
fs.writeFileSync(
  fakePiper,
  `#!/bin/sh
if [ "$1" = "--help" ]; then echo "usage: piper -m MODEL"; exit 0; fi
out=""; model=""
while [ $# -gt 0 ]; do case "$1" in -f) out="$2"; shift;; -m) model="$2"; shift;; esac; shift; done
cat > "$out.input"
cp "${path.join(tmp, 'silence.wav')}" "$out"
`,
  { mode: 0o755 }
);
fs.writeFileSync(path.join(tmp, 'silence.wav'), silentWav(1.5));
process.env.VENOXAL_PIPER_BIN = fakePiper;
process.env.VENOXAL_VOICES_DIR = path.join(tmp, 'voices');

test('readWavInfo measures length, also for streamed WAVs with no data size', () => {
  const wav = silentWav(2.5, 16000);
  const info = readWavInfo(wav);
  assert.equal(info.sampleRate, 16000);
  assert.equal(info.channels, 1);
  assert.equal(Number(info.durationSec.toFixed(3)), 2.5);
  const streamed = Buffer.from(wav);
  streamed.writeUInt32LE(0xffffffff, 40);
  assert.equal(Number(readWavInfo(streamed).durationSec.toFixed(3)), 2.5);
  assert.throws(() => readWavInfo(Buffer.from('hello world, not a wav')), /Not a WAV/);
});

test('Piper voice names map to their download URLs', () => {
  assert.deepEqual(parsePiperVoiceId('hi_IN-pratham-medium'), { lang: 'hi', locale: 'hi_IN', speaker: 'pratham', quality: 'medium' });
  assert.equal(parsePiperVoiceId('Microsoft Kalpana'), null);
  assert.equal(
    piperVoiceUrls('en_US-lessac-medium').model,
    'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx'
  );
  assert.ok(PIPER_VOICES.every((v) => parsePiperVoiceId(v.id)));
  // English is the default; Hindi stays available.
  assert.equal(PIPER_VOICES[0].language, 'en');
  assert.equal(defaultPiperVoice('en'), 'en_US-lessac-medium');
  assert.equal(defaultPiperVoice('en', 'male'), 'en_US-ryan-medium');
  assert.equal(defaultPiperVoice('hi', 'male'), 'hi_IN-pratham-medium');
  assert.equal(defaultPiperVoice('hi'), 'hi_IN-priyamvada-medium');
});

test('language from a name or from the script letters', () => {
  assert.equal(normalizeLanguage('Hindi'), 'hi');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage(undefined), undefined);
  assert.equal(detectScriptLanguage('नमस्ते दोस्तों, आज Goa चलते हैं'), 'hi');
  assert.equal(detectScriptLanguage('Namaste doston, aaj Goa chalte hain'), 'en');
});

test('speaks a line with Piper (stand-in binary) using an installed voice file', { skip: process.platform === 'win32' }, async () => {
  const { resolveVoice, speakLine, installedPiperVoices } = await import('./tts/engines');
  const dir = process.env.VENOXAL_VOICES_DIR!;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hi_IN-pratham-medium.onnx'), 'model');
  fs.writeFileSync(path.join(dir, 'hi_IN-pratham-medium.onnx.json'), '{}');
  assert.deepEqual(await installedPiperVoices(), ['hi_IN-pratham-medium']);
  const v = await resolveVoice({ gender: 'male' }, 'नमस्ते दोस्तों');
  assert.deepEqual([v.engine, v.voice, v.language], ['piper', 'hi_IN-pratham-medium', 'hi']);
  const out = path.join(tmp, 'out', 'line.wav');
  const res = await speakLine('  नमस्ते   दोस्तों। ', out, v, 1.25);
  assert.equal(res.durationSec, 1.5);
  assert.equal(fs.readFileSync(`${out}.input`, 'utf8'), 'नमस्ते दोस्तों।');
  assert.ok(!fs.existsSync(`${out}.txt`), 'temporary text file is cleaned up');
  await assert.rejects(speakLine('   ', out, v), /Nothing to say/);
});

test('the silent engine times each line from its words and makes a quiet WAV', async () => {
  const { resolveVoice, speakLine } = await import('./tts/engines');
  const v = await resolveVoice({ engine: 'silent' }, 'Hello there');
  assert.equal(v.engine, 'silent');
  const out = path.join(tmp, 'silent', 'line.wav');
  const res = await speakLine('One two three four five six seven eight nine ten eleven twelve thirteen.', out, v);
  assert.equal(res.durationSec, 5);
  assert.equal(readWavInfo(fs.readFileSync(out)).durationSec, 5);
  const short = await speakLine('Hi.', out, v, 2);
  assert.equal(short.durationSec, 1.2);
});
