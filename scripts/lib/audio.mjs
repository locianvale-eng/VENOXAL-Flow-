// Builds the ffmpeg audio graph: voice + music (auto-ducked under voice) + sfx, loudness-normalised.
// Entry: { file, start=0, volume=1, role: 'voice'|'music'|'sfx', offset=0, duration?, fadeIn?, fadeOut?, loop? }
// Project audio-track clips whose asset has a file are included automatically (role music, or sfx if short).
export function collectAudio(job) {
  const list = [...(job.audio ?? [])].map((a) => ({ role: 'music', ...a }));
  for (const t of job.project.tracks ?? []) {
    if (t.type !== 'audio' || t.muted || t.visible === false) continue;
    for (const c of t.clips ?? []) {
      const a = c.assetId ? job.assets?.[c.assetId] : undefined;
      if (!a?.src || c.muted || !/\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|webm)$/i.test(a.src)) continue;
      list.push({ file: a.src, start: c.startTime, offset: c.mediaOffset || 0, duration: c.duration, volume: c.volume ?? 1, fadeIn: c.fadeIn, fadeOut: c.fadeOut, role: c.duration < 6 ? 'sfx' : 'music' });
    }
  }
  return list;
}

export const TARGET_LUFS = -14;
export function buildAudio(entries, duration, { loudnorm = true, gainDb = null, print = false } = {}) {
  if (!entries.length) return null;
  const inArgs = [], chains = [], byRole = { voice: [], music: [], sfx: [] };
  entries.forEach((e, i) => {
    if (e.loop) inArgs.push('-stream_loop', '-1');
    inArgs.push('-i', e.file);
    const idx = i + 1; // input 0 is the video pipe
    const dur = Math.min(e.duration ?? Infinity, Math.max(0.1, duration - (e.start ?? 0)));
    const f = [`atrim=start=${e.offset ?? 0}${Number.isFinite(dur) ? `:duration=${dur}` : ''}`, 'asetpts=PTS-STARTPTS', `volume=${e.volume ?? 1}`];
    if (e.fadeIn) f.push(`afade=t=in:d=${e.fadeIn}`);
    const fo = e.fadeOut ?? (e.role === 'music' ? 1.5 : 0);
    if (fo && Number.isFinite(dur)) f.push(`afade=t=out:st=${Math.max(0, dur - fo)}:d=${fo}`);
    const ms = Math.round((e.start ?? 0) * 1000);
    f.push(`adelay=${ms}|${ms}`);
    chains.push(`[${idx}:a]${f.join(',')}[a${i}]`);
    (byRole[e.role] ?? byRole.music).push(`[a${i}]`);
  });
  const mix = (labels, out) => {
    if (labels.length === 1) { chains.push(`${labels[0]}anull[${out}]`); } else chains.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest[${out}]`);
  };
  const final = [];
  if (byRole.voice.length) mix(byRole.voice, 'voice');
  if (byRole.music.length) mix(byRole.music, 'music');
  if (byRole.sfx.length) mix(byRole.sfx, 'sfx');
  if (byRole.voice.length && byRole.music.length) {
    chains.push('[voice]asplit=2[v1][v2]');
    chains.push('[music][v2]sidechaincompress=threshold=0.03:ratio=9:attack=20:release=600:makeup=1[ducked]');
    final.push('[v1]', '[ducked]');
  } else {
    if (byRole.voice.length) final.push('[voice]');
    if (byRole.music.length) final.push('[music]');
  }
  if (byRole.sfx.length) final.push('[sfx]');
  chains.push(`${final.join('')}amix=inputs=${final.length}:normalize=0:duration=longest,apad=whole_dur=${duration},atrim=0:${duration}${loudnorm ? ',' + loudnormFilter(gainDb, print) : ''}[aout]`);
  return { inArgs, filter: chains.join(';'), map: '[aout]' };
}

function loudnormFilter(gainDb, print) {
  const meas = `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11:print_format=json`;
  if (gainDb === null) return print ? meas : `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`;
  // exact gain + true-peak limiter (sfx peaks get tamed, speech reaches the target); `print` appends a meter to verify
  // true-peak safe: limit at 4x oversampling to -2 dBFS (AAC encoding adds ~0.5 dB of overshoot), then back to 48 kHz
  const chain = `volume=${gainDb.toFixed(2)}dB,aresample=192000,alimiter=limit=0.79:attack=2:release=80:level=false,aresample=48000`;
  return print ? `${chain},${meas}` : chain;
}

/** Loudness-matched mix: measure, apply gain+limiter, re-measure and correct once (limiter eats loudness). */
export function buildAudioTwoPass(entries, duration, run) {
  if (!entries.length) return null;
  const measure = (gainDb) => {
    const a = buildAudio(entries, duration, { print: true, gainDb });
    const out = run(['-y', '-hide_banner', '-nostats', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${duration}`, ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, '-f', 'null', '-']);
    const j = /\{[^{}]*"input_i"[^{}]*\}/.exec(out)?.[0];
    try { const v = Number(JSON.parse(j).input_i); return Number.isFinite(v) ? v : null; } catch { return null; }
  };
  const i0 = measure(null);
  if (i0 === null) return buildAudio(entries, duration);          // silent / unmeasurable -> plain single pass
  let gain = TARGET_LUFS - i0;
  for (let k = 0; k < 4; k++) {            // limiter eats loudness: nudge until within 0.4 LU (or give up)
    const ik = measure(gain);
    if (ik === null || Math.abs(TARGET_LUFS - ik) < 0.4) break;
    gain += TARGET_LUFS - ik;
  }
  return buildAudio(entries, duration, { gainDb: Math.min(gain, 30) });
}

/**
 * Seamless-loop audio: `mix` is the full-length mixed audio file (D s). Returns a wav of length D-L whose first L seconds
 * crossfade the end of the track (last L s) into its start, so playback wraps without a click.
 * Uses two separate inputs of the same file (an asplit+atrim+amix graph stalls in ffmpeg).
 */
export function loopAudioFile(mix, out, D, L, run) {
  const f = `[0:a]atrim=start=0:end=${D - L},asetpts=PTS-STARTPTS,volume='sin(min(1,t/${L})*PI/2)':eval=frame[a];` +
    `[1:a]atrim=start=${D - L}:end=${D},asetpts=PTS-STARTPTS,volume='cos(min(1,t/${L})*PI/2)':eval=frame[b];` +
    `[2:a]atrim=start=${L}:end=${D - L},asetpts=PTS-STARTPTS[body];` +
    `[a][b]amix=inputs=2:normalize=0:duration=longest[head];[head]atrim=0:${L}[h2];[h2][body]concat=n=2:v=0:a=1[o]`;
  run(['-y', '-loglevel', 'error', '-i', mix, '-i', mix, '-i', mix, '-filter_complex', f, '-map', '[o]', '-c:a', 'pcm_s16le', out]);
}
