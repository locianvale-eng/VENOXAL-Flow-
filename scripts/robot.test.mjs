import { expect, test } from 'bun:test';
import { arrivals, judge, judgeScene, report, zooms } from './lib/robot.mjs';
const rows = (f, dur = 6) => Array.from({ length: dur * 30 }, (_, i) => { const t = (i + 1) / 30; return { t, zoom: f(t), px: Math.max(8, Math.abs(f(t) - f(t - 1 / 30)) * 30 * 270) }; });
const smooth = (t, a, b) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
const scene = (x) => ({ n: 1, use: 'map', start: 10, dur: 6, joined: true, arrivals: [], extra: [2, 4], rows: rows((t) => 3 + 0.02 * t), ...x });
test('a zoom that is too fast is named with its time', () => {
  const r = rows((t) => 2 + 5 * smooth(t, 1, 1.9)); expect(zooms(r)).toHaveLength(1);
  const p = judgeScene(scene({ rows: r })); expect(p[0].says).toMatch(/too fast/); expect(p[0].t).toBeGreaterThan(11); expect(judgeScene(scene({ rows: rows((t) => 2 + 5 * smooth(t, 1, 4)) }))).toHaveLength(0);
});
test('things at the same instant, equal steps, the same entrance and a still camera', () => {
  const spec = { highlights: ['A', 'B', 'C'].map((place) => ({ place, t: 1 })), pins: [2, 2.5, 3, 3.5].map((t) => ({ at: 'X', t })) }, says = judgeScene(scene({ arrivals: arrivals(spec) })).map((p) => p.says).join('\n');
  expect(says).toMatch(/3 things come at the same instant \(A, B, C\)/); expect(says).toMatch(/4 things come in exactly equal steps of 0.50 s/); expect(says).toMatch(/3 countries in a row/);
  expect(judgeScene(scene({ rows: rows(() => 3).map((r) => ({ ...r, px: 0 })) }))[0].says).toMatch(/stands quite still/);
});
test('the report names the scene and the fix; a natural video has none', () => {
  const r = judge([scene({}), scene({ n: 2, start: 16, arrivals: arrivals({ pins: [{ at: 'Rome', t: 1 }, { at: 'Paris', t: 1 }] }) })]); expect(r.robotic).toBe(1); const t = report(r); expect(t).toMatch(/1 of 2 map scenes/); expect(t).toMatch(/scene 2 \(map\)/); expect(t).toMatch(/"natural": true/);
  expect(report(judge([scene({})]))).toMatch(/move naturally/);
});
