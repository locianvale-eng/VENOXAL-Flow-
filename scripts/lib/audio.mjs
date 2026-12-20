// Builds the ffmpeg audio graph: voice + music (auto-ducked under voice) + sfx, loudness-normalised.
// Entry: { file, start=0, volume=1, role: 'voice'|'music'|'sfx', offset=0, duration?, fadeIn?, fadeOut?, loop? }
// Project audio-track clips whose asset has a file are included automatically (role music, or sfx if short).
export function collectAudio(job) {
  const list = [...(job.audio ?? [])].map((a) => ({ role: 'music', ...a }));
  for (const t of job.project.tracks ?? []) {
    if (t.type !== 'audio' || t.muted || t.visible === false) continue;
    for (const c of t.clips ?? []) {
      const a = c.assetId ? job.assets?.[c.assetId] : undefined;
      if (!a?.src || c.muted || !/\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(a.src)) continue;
      list.push({ file: a.src, start: c.startTime, offset: c.mediaOffset || 0, duration: c.duration, volume: c.volume ?? 1, fadeIn: c.fadeIn, fadeOut: c.fadeOut, role: c.duration < 6 ? 'sfx' : 'music' });
    }
  }
  return list;
}

export function buildAudio(entries, duration, { loudnorm = true } = {}) {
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
  chains.push(`${final.join('')}amix=inputs=${final.length}:normalize=0:duration=longest,atrim=0:${duration}${loudnorm ? ',loudnorm=I=-14:TP=-1.5:LRA=11' : ''}[aout]`);
  return { inArgs, filter: chains.join(';'), map: '[aout]' };
}
