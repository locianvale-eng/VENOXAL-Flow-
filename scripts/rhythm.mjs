#!/usr/bin/env node
// Camera rhythm of the ready-made maps, measured:  node scripts/rhythm.mjs job.json [sheet.jpg] [--json]
// Says how many moves a minute there are, the longest time without one, whether the camera ever stands still, and whether what is
// spoken about stays in the safe area. The sheet shows the speed over time and one picture of every move.
import './lib/brief.mjs';
import fs from 'node:fs';
import { sheetOf } from './lib/sheet.mjs';
import { openJob } from './lib/renderer.mjs';

export function measure(rows, step) {
  const maps = rows.filter(Boolean), moves = [...new Map(maps.flatMap((r) => (r.moves ?? []).map((m) => [`${r.clip}|${m.t}`, { t: +(r.start + m.t).toFixed(2), kind: m.kind, clip: r.clip }]))).values()].filter((m) => rows.some((r) => r && r.clip === m.clip && r.t >= m.t - step)).sort((a, b) => a.t - b.t);
  let gap = 0, at = 0, still = 0, run = 0, stillAt = 0, last = null; for (const r of rows) { if (!r) { last = null; run = 0; continue; } if (last === null) last = r.t; const m = moves.filter((x) => x.t <= r.t + 1e-6).at(-1); if (m && m.t > last) last = m.t; if (r.t - last > gap) { gap = r.t - last; at = last; } if (r.px < 2) { run += step; if (run > still) { still = run; stillAt = r.t - run; } } else run = 0; }
  const outside = maps.filter((r) => r.objects && (r.wanted ?? 0) < 12 && r.out > 14), twice = moves.filter((m, i) => i && m.clip === moves[i - 1].clip && m.kind !== 'fly' && m.kind === moves[i - 1].kind);
  return { seconds: +(maps.length * step).toFixed(1), moves, perMinute: +((moves.length / Math.max(0.1, maps.length * step)) * 60).toFixed(1), longest: +gap.toFixed(2), at: +at.toFixed(2), still: +still.toFixed(2), stillAt: +stillAt.toFixed(2), outside: [...new Set(outside.map((r) => +r.t.toFixed(1)))], twice: twice.map((m) => m.t) };
}
/** speed over time as an SVG strip */
export function graph(rows, moves, W, H) {
  const T = rows.length ? rows.at(-1)?.t ?? 1 : 1, vals = rows.filter(Boolean).map((r) => r.px).sort((a, b) => a - b), top = Math.max(60, vals[Math.floor(vals.length * 0.985)] ?? 60) * 1.1, end = Math.max(T, ...rows.filter(Boolean).map((r) => r.t)), x = (t) => 40 + (t / end) * (W - 60), y = (v) => H - 34 - Math.min(1, v / top) * (H - 74);
  let d = '', on = false; for (const r of rows) { if (!r) { on = false; continue; } d += `${on ? 'L' : 'M'}${x(r.t).toFixed(1)},${y(r.px).toFixed(1)}`; on = true; }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#0f1720"/>${moves.map((m) => `<line x1="${x(m.t)}" x2="${x(m.t)}" y1="34" y2="${H - 34}" stroke="#ffb020" stroke-opacity=".5"/><text x="${x(m.t) + 3}" y="30" font-family="sans-serif" font-size="14" fill="#ffb020">${m.kind}</text>`).join('')}<path d="${d}" fill="none" stroke="#5cc8ff" stroke-width="2.5"/>${Array.from({ length: Math.floor(end) + 1 }, (_, i) => `<text x="${x(i)}" y="${H - 12}" font-family="sans-serif" font-size="13" fill="#9fb0c0">${i}</text>`).join('')}<text x="${W - 20}" y="${H - 12}" text-anchor="end" font-family="sans-serif" font-size="13" fill="#9fb0c0">s</text></svg>`;
}
if (process.argv[1]?.endsWith('rhythm.mjs')) {
  const pos = process.argv.slice(2).filter((a) => !a.startsWith('--')), json = process.argv.includes('--json'); if (!pos[0]) { console.error('usage: node scripts/rhythm.mjs job.json [sheet.jpg] [--json]'); process.exit(2); }
  const job = JSON.parse(fs.readFileSync(pos[0], 'utf8')), step = 1 / 15, J = await openJob(job, { scale: 0.25 }), rows = []; let r;
  try { const ts = Array.from({ length: Math.floor(job.project.duration / step) }, (_, i) => +(i * step).toFixed(4)); for (let i = 0; i < ts.length; i += 60) rows.push(...(await J.page.evaluate((t) => window.venoxal.camera(t), ts.slice(i, i + 60)))); r = measure(rows, step);
    if (pos[1]) { const pics = []; for (const m of r.moves.slice(0, 24)) pics.push({ png: await J.frame(Math.min(job.project.duration - 0.05, m.t + 1.1)), label: `${m.t.toFixed(1)} s ${m.kind}` }); await sheetOf(J.page.context().browser(), pos[1], pics, { head: graph(rows, r.moves, 1500, 260), headW: 1500, headH: 260 }); } } finally { await J.close(); }
  if (json) console.log(JSON.stringify(r)); else { console.log(`${r.moves.length} moves in ${r.seconds} s of maps = ${r.perMinute} per minute; longest time without a new move ${r.longest} s (at ${r.at} s)`); console.log(r.still > 0.12 ? `⚠ the camera stands still for ${r.still} s at ${r.stillAt} s` : 'the camera never stands still'); console.log(r.outside.length ? `⚠ what is spoken about leaves the safe area at ${r.outside.join(', ')} s` : 'what is spoken about stays in the safe area'); if (r.twice.length) console.log(`⚠ the same move twice at ${r.twice.join(', ')} s`); if (pos[1]) console.log(`sheet: ${pos[1]}`); }
}
