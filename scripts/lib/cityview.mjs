// shot.city: finds a street the camera can come down into, from the map data alone (no Blender needed)
const OK = { primary: 1, secondary: 1, tertiary: 0.95, residential: 0.85, unclassified: 0.8, pedestrian: 0.9, living_street: 0.7, trunk: 0.6 };
const inside = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
/** @returns {{ at: [number, number], heading: number, back: number, highway: string } | null} the point to look at, compass direction of the look, metres from there back to the camera */
export function streetView(gj, center, { back = 110, reach = 600 } = {}) {
  const kx = 111320 * Math.cos((center[1] * Math.PI) / 180), ky = 110574, xy = ([lon, lat]) => [(lon - center[0]) * kx, (lat - center[1]) * ky], ll = ([x, y]) => [+(center[0] + x / kx).toFixed(7), +(center[1] + y / ky).toFixed(7)];
  const houses = gj.features.filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon').map((f) => { const r = f.geometry.coordinates[0].map(xy), xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); return { r, h: Number(f.properties.height) || 9, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }).filter((b) => b.x1 > -reach - 600 && b.x0 < reach + 600 && b.y1 > -reach - 600 && b.y0 < reach + 600);
  const hit = (p) => houses.find((b) => p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1 && inside(p, b.r)); let best = null;
  for (const f of gj.features) {
    const hw = f.properties.highway; if (f.properties.kind !== 'road' || !OK[hw] || f.properties.brunnel || f.geometry.type !== 'LineString') continue; const p = f.geometry.coordinates.map(xy);
    for (let i = 0; i + 1 < p.length; i++) {
      const len = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (len < 12) continue; const mid = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2], off = Math.hypot(...mid); if (off > reach) continue;
      for (const s of [1, -1]) {
        const d = [((p[i + 1][0] - p[i][0]) / len) * s, ((p[i + 1][1] - p[i][1]) / len) * s], clear = (a, b, side = 0) => { for (let q = a; q <= b; q += 5) if (hit([mid[0] + d[0] * q - d[1] * side, mid[1] + d[1] * q + d[0] * side])) return false; return true; };
        // the camera stands in the middle of this piece: free ahead and a little behind, houses on both sides, something high at the end
        if (!clear(-45, back + 20) || !clear(-20, 60, 3) || !clear(-20, 60, -3)) continue; let walls = 0; for (const side of [-1, 1]) for (let q = 10; q <= back; q += 14) for (const w of [10, 15, 20]) if (hit([mid[0] + d[0] * q - d[1] * side * w, mid[1] + d[1] * q + d[0] * side * w])) { walls++; break; }
        let high = 0; for (const b of houses) { const cx = (b.x0 + b.x1) / 2 - mid[0], cy = (b.y0 + b.y1) / 2 - mid[1], z = cx * d[0] + cy * d[1], w = Math.abs(cx * d[1] - cy * d[0]); if (z > 60 && z < 900 && w < z * 0.2) high = Math.max(high, b.h / (z + 40)); }
        const score = OK[hw] * (1 + walls * 0.12 + Math.min(1.2, high * 1.5)) - (off / reach) * 0.7; if (!best || score > best.score) best = { score, at: ll([mid[0] + d[0] * back, mid[1] + d[1] * back]), heading: +(((Math.atan2(d[0], d[1]) * 180) / Math.PI + 360) % 360).toFixed(2), back, highway: hw };
      }
    }
  }
  return best;
}
/** puts the street into the camera keys that ask for it: {street: "over"} comes down along it, {street: "in"} stands in it */
export function streetKeys(spec, gj, center, log = () => {}) {
  if (!Array.isArray(spec.camera) || !spec.camera.some((k) => k.street)) return; const v = streetView(gj, center); if (!v) log('city: no free street near this place, the camera stays in the air'); else log(`city: down into a ${v.highway} street, looking ${Math.round(v.heading)} degrees`);
  spec.camera = spec.camera.flatMap(({ street, ...k }) => (!street ? [k] : !v ? (street === 'in' ? [{ t: k.t, ease: 'inOut', orbit: { target: { at: center, alt: 15 }, radius: 420, azimuth: 30, elevation: 16 }, fov: 45 }] : []) : [{ ...k, orbit: { target: { at: v.at, alt: street === 'in' ? 9 : 4 }, radius: street === 'in' ? v.back : v.back * 2.9, azimuth: -v.heading, elevation: street === 'in' ? -2.8 : 31 }, fov: street === 'in' ? 62 : 48 }]));
}
/** too few houses for a city shot? */
export const cityProblem = (gj) => { const n = gj.features.filter((x) => x.properties.kind === 'building').length; return n < 20 ? `shot.city: OpenStreetMap has only ${n} buildings here. Take a place in the middle of a town, or use shot.ground.` : ''; };
/** fewer houses than a city has (the map data has gaps there): one line that says so and names the fullest spot near by. New York has over 1000 houses in a square kilometre, the centre of Delhi 230 */
export function cityHint(gj, center, sizeM) {
  const kx = 111320 * Math.cos((center[1] * Math.PI) / 180), ky = 110574, at = gj.features.filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon').map((f) => [(f.geometry.coordinates[0][0][0] - center[0]) * kx, (f.geometry.coordinates[0][0][1] - center[1]) * ky]), near = at.filter(([x, y]) => Math.hypot(x, y) < 450).length, km2 = Math.PI * 0.45 ** 2;
  if (near / km2 >= 400) return ''; let best = [0]; const reach = sizeM / 2 - 300;
  for (let x = -reach; x <= reach; x += 150) for (let y = -reach; y <= reach; y += 150) { const n = at.filter((p) => Math.hypot(p[0] - x, p[1] - y) < 450).length; if (n > best[0]) best = [n, x, y]; }
  return `shot.city: few houses, the map data has only ${near} of them within 450 m of this place. ${best[0] > near * 1.6 ? `Fuller is "place": [${(center[0] + best[1] / kx).toFixed(4)}, ${(center[1] + best[2] / ky).toFixed(4)}] (${best[0]} houses). ` : ''}A real building in it helps too: "landmarks".`;
}
