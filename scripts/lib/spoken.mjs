/** spoken words with their second in the video: from the captions, else spread over each scene */
export function spokenWords(job) {
  const out = []; for (const t of job.project?.tracks ?? []) if (t.id === 'track_text_subtitles') for (const c of t.clips) if (/^cap/.test(c.name ?? c.id)) { const w = c.textStyle?.words; if (w?.length) for (const x of w) out.push({ text: x.text, t: x.start ?? c.startTime }); else String(c.textStyle?.content ?? '').split(/\s+/).filter(Boolean).forEach((text, i, a) => out.push({ text, t: c.startTime + (c.duration * i) / a.length })); }
  if (!out.length) (job.scenes ?? []).forEach((s, k) => { const w = String(s.narration ?? '').split(/\s+/).filter(Boolean), end = job.scenes[k + 1]?.start ?? job.project.duration; w.forEach((text, i) => out.push({ text, t: s.start + ((end - s.start) * i) / w.length })); });
  return out.sort((a, b) => a.t - b.t);
}
