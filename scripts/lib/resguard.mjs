// A4 resolution guard: imagery is "blurry" where one final-export pixel shows less ground than native/1.5
// (the picture is magnified more than 1.5x). Samples come from the renderer (window.venoxal.geoStats).
/** samples: [{t, mpp, nativeRes, blurry, source}] -> merged time ranges [{from, to, worstMag, nativeRes, source}] */
export function blurRanges(samples, { gap = 0.6 } = {}) {
  const out = []; let cur = null;
  for (const s of [...samples].sort((a, b) => a.t - b.t)) {
    if (!s.blurry) { cur = null; continue; }
    const mag = +(s.nativeRes / Math.max(1e-6, s.mpp)).toFixed(1);
    if (cur && s.t - cur.to <= gap) { cur.to = s.t; cur.worstMag = Math.max(cur.worstMag, mag); }
    else { cur = { from: s.t, to: s.t, worstMag: mag, nativeRes: s.nativeRes, source: s.source }; out.push(cur); }
  }
  return out;
}
export const describeRanges = (rs) => rs.map((r) => `${r.from.toFixed(1)}-${r.to.toFixed(1)}s (imagery ${r.nativeRes} m/px magnified up to ${r.worstMag}x, ${r.source})`).join('; ');
/** sample a job through an open renderer: one frame every `step` s (low-res), returns the stats */
export async function sampleGeoStats(r, step = 0.5) {
  const all = [];
  await r.geoStats();   // drop stats of earlier frames
  for (let t = 0; t < r.info.duration; t += step) { await r.frame(t); all.push(...(await r.geoStats())); }
  return all;
}
