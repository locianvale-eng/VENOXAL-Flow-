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
export async function sampleGeoStats(r, step = 0.5, layout = null) {
  const all = [];
  await r.geoStats(); if (r.layoutStats) await r.layoutStats();   // drop stats of earlier frames
  for (let t = 0; t < r.info.duration; t += step) {
    await r.frame(t); all.push(...(await r.geoStats()));
    if (layout && r.layoutStats) layout.push({ t: +t.toFixed(2), boxes: await r.layoutStats() });
  }
  return all;
}
/** E3: overlaps between map texts (labels, decals, sprite labels) and with the captions visible at that time.
 *  frames: [{t, boxes:[{kind,text,x,y,w,h,ok}]}] (0..1 units); captions: [{t0,t1,text,x,y,w,h}] (0..1) */
export function layoutProblems(frames, captions = []) {
  const ov = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, out = new Map();
  for (const f of frames) {
    const bs = f.boxes.filter((b) => b.w > 0 && b.h > 0), caps = captions.filter((c) => f.t >= c.t0 && f.t < c.t1);
    for (let i = 0; i < bs.length; i++) {
      for (const c of caps) if (ov(bs[i], c)) { const k = `${bs[i].kind} "${bs[i].text}" covers caption "${c.text.slice(0, 24)}"`; if (!out.has(k)) out.set(k, f.t); }
      for (let j = i + 1; j < bs.length; j++) if (ov(bs[i], bs[j]) && bs[i].text !== bs[j].text) { const k = `${bs[i].kind} "${bs[i].text}" overlaps ${bs[j].kind} "${bs[j].text}"`; if (!out.has(k)) out.set(k, f.t); }
    }
  }
  return [...out].map(([m, t]) => `${m} (first at ${t}s)`);
}
