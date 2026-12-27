import './keys.mjs';
// Gemini REST helpers (image + speech). Key: GEMINI_API_KEY (free tier from aistudio.google.com/apikey; limits apply).
// Model names change often -> override with --model or GEMINI_IMAGE_MODEL / GEMINI_TTS_MODEL.
export const DEFAULT_IMAGE_MODEL = 'gemini-2.5-flash-image';
// Models seen on our key: gemini-3.8-flash-tts, gemini-2.5-pro-preview-tts (override: --model or GEMINI_TTS_MODEL).
export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-tts';
export const FALLBACK_TTS_MODELS = ['gemini-2.5-pro-preview-tts', 'gemini-2.5-flash-preview-tts'];
export const DEFAULT_VOICE = 'Puck'; // channel voice

/** question + pictures -> answer in words or JSON. The alias always is the current free Flash model; own choice: GEMINI_TEXT_MODEL.
 *  Every model has its own free quota (aistudio.google.com/docs/pricing, read 2026-12-27): when one has none left, or is gone or busy, the next is asked. */
export const FALLBACK_TEXT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-2.5-flash-lite'];
export const DEFAULT_TEXT_MODEL = 'gemini-flash-latest';
export async function ask({ text, images = [], json = false, model }, { f = fetch, env = process.env } = {}) {
  const key = env.GEMINI_API_KEY; if (!key) throw new Error('GEMINI_API_KEY not set'); const list = model ? [model] : [...new Set([env.GEMINI_TEXT_MODEL, DEFAULT_TEXT_MODEL, ...FALLBACK_TEXT_MODELS].filter(Boolean))], no = [];
  for (const m of list) { try { return await askOne({ text, images, json, m, key, f }); } catch (e) { if (!/HTTP (404|429|500|503)|HTTP 400 .*(not found|not supported)|gave no answer|answered no JSON/i.test(e.message) || list.length === 1) throw e; no.push([m, e.message]); } }
  const empty = no.filter(([, e]) => /HTTP 429/.test(e)).length; throw new Error(empty === no.length ? `all ${no.length} free Gemini models have no quota left today, try again tomorrow` : `no Gemini model answered (${no.map(([m, e]) => `${m}: ${/HTTP \d+/.exec(e)?.[0] ?? 'no answer'}`).join(', ')})`);
}
async function askOne({ text, images, json, m, key, f }) {
  const r = await f(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data.toString('base64') } })), { text }] }], ...(json ? { generationConfig: { responseMimeType: 'application/json' } } : {}) }) });
  const d = await r.json(); if (!r.ok) throw new Error(`Gemini ${m}: HTTP ${r.status} ${d?.error?.message ?? ''}`); const t = (d.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join(''); if (!t) throw new Error(`Gemini ${m} gave no answer`);
  if (!json) return t; try { const o = JSON.parse(t.replace(/^```(json)?|```$/g, '')); return Array.isArray(o) ? o[0] : o; } catch { throw new Error(`Gemini ${m} answered no JSON`); }
}

async function call(model, body, { f = fetch, env = process.env }) {
  const key = env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set. Get a free key at aistudio.google.com/apikey and put it in .env');
  const r = await f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Gemini ${model}: HTTP ${r.status} ${d?.error?.message ?? ''}`);
  const part = d.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!part) throw new Error(`Gemini ${model} returned no media (${d.candidates?.[0]?.finishReason ?? d.promptFeedback?.blockReason ?? 'unknown reason'})`);
  return { data: Buffer.from(part.inlineData.data, 'base64'), mime: part.inlineData.mimeType };
}

export async function generateImage({ prompt, model, aspect }, opts = {}) {
  const env = opts.env ?? process.env;
  const generationConfig = { responseModalities: ['IMAGE'] };
  if (aspect) generationConfig.imageConfig = { aspectRatio: aspect };
  const r = await call(model || env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL, { contents: [{ parts: [{ text: prompt }] }], generationConfig }, opts);
  return { ...r, ext: r.mime.includes('jpeg') ? '.jpg' : '.png' };
}

export function pcmToWav(pcm, rate = 24000, channels = 1) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Cuts a long narration at sentence ends into pieces the speech model reads well (one request reads about 3 minutes; longer ones drift or stop early). */
export function splitForSpeech(text, max = 2500) {
  const out = [];
  for (const s of text.split(/(?<=[.!?।])\s+/)) { if (out.length && out.at(-1).length + s.length < max) out[out.length - 1] += ' ' + s; else out.push(s); }
  return out;
}

/** Speech for a text of any length: long texts are read in pieces and joined. Waits and tries again when the free limit says so. */
export async function generateSpeech({ text, ...rest }, opts = {}) {
  const parts = splitForSpeech(text), wait = opts.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms))), got = [];
  for (const [i, part] of parts.entries()) {
    for (let n = 0; ; n++) {
      try { got.push(await speakOnce({ text: part, ...rest }, opts)); break; }
      catch (e) { if (parts.length === 1 || n >= 4 || !/HTTP (429|500|503)/.test(e.message) || /per ?day/i.test(e.message)) throw parts.length > 1 ? new Error(`voice part ${i + 1} of ${parts.length}: ${e.message}`) : e; await wait((Number(/retry in ([\d.]+)s/i.exec(e.message)?.[1]) || 15 * (n + 1)) * 1000 + 500); }
    }
  }
  if (got.length === 1) return got[0];
  const rate = got[0].data.readUInt32LE(24), wav = pcmToWav(Buffer.concat(got.map((g) => g.data.subarray(44))), rate);
  return { ...got[0], data: wav, seconds: (wav.length - 44) / (rate * 2) };
}

async function speakOnce({ text, voice = DEFAULT_VOICE, model, style }, opts = {}) {
  const env = opts.env ?? process.env;
  const spoken = style ? `${String(style).trim().replace(/:?$/, ':')} ${text}` : text; // delivery instruction prefixed to the text
  const body = {
    contents: [{ parts: [{ text: spoken }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  };
  const first = model || env.GEMINI_TTS_MODEL || DEFAULT_TTS_MODEL;
  const tries = model || env.GEMINI_TTS_MODEL ? [first] : [first, ...FALLBACK_TTS_MODELS]; // unknown default model -> fall back
  let r, err;
  for (const m of tries) { try { r = await call(m, body, opts); break; } catch (e) { err = e; if (!/HTTP (400|404)/.test(e.message)) throw e; } }
  if (!r) throw err;
  const rate = Number(/rate=(\d+)/.exec(r.mime)?.[1] ?? 24000);
  const wav = r.mime.includes('wav') ? r.data : pcmToWav(r.data, rate);
  return { data: wav, mime: 'audio/wav', ext: '.wav', seconds: (wav.length - 44) / (rate * 2) };
}

export { transcribeWords } from './whisper.mjs';
