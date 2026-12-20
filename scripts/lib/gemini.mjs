// Gemini REST helpers (image + speech). Key: GEMINI_API_KEY (free tier from aistudio.google.com/apikey; limits apply).
// Model names change often -> override with --model or GEMINI_IMAGE_MODEL / GEMINI_TTS_MODEL.
export const DEFAULT_IMAGE_MODEL = 'gemini-2.5-flash-image';
export const DEFAULT_TTS_MODEL = 'gemini-2.5-flash-preview-tts';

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

export async function generateSpeech({ text, voice = 'Kore', model }, opts = {}) {
  const env = opts.env ?? process.env;
  const r = await call(model || env.GEMINI_TTS_MODEL || DEFAULT_TTS_MODEL, {
    contents: [{ parts: [{ text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  }, opts);
  const rate = Number(/rate=(\d+)/.exec(r.mime)?.[1] ?? 24000);
  const wav = r.mime.includes('wav') ? r.data : pcmToWav(r.data, rate);
  return { data: wav, mime: 'audio/wav', ext: '.wav', seconds: (wav.length - 44) / (rate * 2) };
}
