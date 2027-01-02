/**
 * Camera and projections of the ready-made maps: `flat` (Mercator with a tilted camera), `globe` (seen from space) and
 * `world` (whole world, true country sizes). Zoom is the web-map zoom on a 1080 px short side, so framing is the same at
 * every resolution. Pure functions of the camera.
 */
import { geoEqualEarth, geoMercator, geoOrthographic, geoPath, type GeoPath, type GeoProjection } from 'd3-geo';
import { MAX_PITCH, applyEase, blendCams, worldSize, zoomForRes, type Cam, type CamKey } from '../mapCamera';
import type { Box } from './kit';

export type LL = [number, number];
export type ViewKind = 'flat' | 'globe' | 'world';
export interface MapView {
  kind: ViewKind; cam: Cam; W: number; H: number; /** screen point the camera looks at */ ox: number; oy: number;
  /** pixels per radian */ R: number; f: number; sinP: number; cosP: number; tanP: number; sinB: number; cosB: number;
  /** screen position, or null when it is behind the globe */ at(p: LL): [number, number] | null;
  path(ctx: CanvasRenderingContext2D | null): GeoPath; /** pixels per degree in the middle of the picture */ ppd: number;
}
const D = Math.PI / 180, MAXLAT = 85.05;
/** the lean of the camera as turn and size of the finished picture: a little bigger, so that no corner stays empty */
export const leanOf = (cam: Cam, W: number, H: number) => { const a = -(cam.bank ?? 0) * D; if (Math.abs(a) < 1e-4) return null; const k = Math.cos(a) + (Math.max(H, W) / Math.min(W, H)) * Math.abs(Math.sin(a)) * 1.12; return { a, k, c: k * Math.cos(a), s: k * Math.sin(a) }; };
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + Math.max(-MAXLAT, Math.min(MAXLAT, lat)) * D / 2));

export function mapView(kind: ViewKind, cam: Cam, W: number, H: number, focus?: Box, /** px a place stands above the flat ground (tilted flat maps) */ lift?: (lon: number, lat: number) => number): MapView {
  const z = zoomForRes(cam.zoom, W, H), R = worldSize(z) / (2 * Math.PI), f = 1.5 * H;
  const pitch = kind === 'flat' ? Math.max(0, Math.min(MAX_PITCH, cam.pitch)) * D : 0, b = kind === 'flat' ? cam.bearing * D : kind === 'globe' ? (cam.roll ?? 0) * D : 0;
  const ox = focus ? focus.x + focus.w / 2 : W / 2, oy = focus ? focus.y + focus.h / 2 : H / 2;
  const v = { kind, cam, W, H, ox, oy, R, f, sinP: Math.sin(pitch), cosP: Math.cos(pitch), tanP: Math.tan(pitch), sinB: Math.sin(b), cosB: Math.cos(b) };
  if (kind === 'globe') {
    const pr = geoOrthographic().rotate([-cam.lon, -cam.lat]).scale(R).translate([ox, oy]).clipAngle(90).precision(0.4); if (b) pr.angle(cam.roll!);
    const [sl, cl] = [Math.sin(cam.lat * D), Math.cos(cam.lat * D)];
    return { ...v, ppd: R * D, path: (c) => geoPath(pr, c), at: (p) => { const l = (p[0] - cam.lon) * D, a = p[1] * D; return sl * Math.sin(a) + cl * Math.cos(a) * Math.cos(l) < 0.02 ? null : (pr(p) as [number, number]); } };
  }
  if (kind === 'world') {
    const p0 = geoEqualEarth().rotate([-cam.lon, 0]).scale(R).translate([0, 0]).precision(0.3), y0 = p0([cam.lon, cam.lat])![1];
    const pr = p0.translate([ox, oy - y0]);
    return { ...v, ppd: R * D * 0.9, path: (c) => geoPath(pr, c), at: (p) => pr(p) as [number, number] };
  }
  // flat: Mercator around the camera (so the date line is never in view), then the perspective of a tilted camera
  const lean = leanOf(cam, W, H), m0 = mercY(cam.lat), persp = (dx: number, dy: number): [number, number] => {
    const h = lift ? lift(cam.lon + dx / R / D, (2 * Math.atan(Math.exp(m0 - dy / R)) - Math.PI / 2) / D) : 0, u = dx * v.cosB + dy * v.sinB, w = -dx * v.sinB + dy * v.cosB, depth = Math.max(0.05 * f, f - w * v.sinP - h * v.cosP);
    const X = (f * u) / depth, Y = (f * (w * v.cosP - h * v.sinP)) / depth; return lean ? [ox + X * lean.c - Y * lean.s, oy + X * lean.s + Y * lean.c] : [ox + X, oy + Y];
  };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sx of [0, W]) for (const sy of [0, H]) { const [dx, dy] = unproject(v, sx, sy); x0 = Math.min(x0, dx); x1 = Math.max(x1, dx); y0 = Math.min(y0, dy); y1 = Math.max(y1, dy); }
  const m = 0.12 * Math.max(x1 - x0, y1 - y0), near = v.sinP > 0.01 ? (0.75 * f) / v.sinP : Infinity;
  const merc = geoMercator().rotate([-cam.lon, 0]).scale(R).translate([0, R * mercY(cam.lat)]).precision(0.5).clipExtent([[x0 - m, y0 - m], [x1 + m, Math.min(y1 + m, near)]]);
  const raw = geoMercator().rotate([-cam.lon, 0]).scale(R).translate([0, R * mercY(cam.lat)]);
  const straight = pitch < 1e-4 && Math.abs(b) < 1e-4;
  const stream = { stream: (s: any) => merc.stream({ point(x: number, y: number) { const q = straight ? [ox + x, oy + y] : persp(x, y); s.point(q[0], q[1]); }, lineStart: () => s.lineStart(), lineEnd: () => s.lineEnd(), polygonStart: () => s.polygonStart(), polygonEnd: () => s.polygonEnd(), sphere: () => s.sphere?.() } as any) } as unknown as GeoProjection;
  return { ...v, ppd: (R * D) / Math.cos(cam.lat * D), path: (c) => geoPath(stream, c), at: (p) => { const q = raw([p[0], Math.max(-MAXLAT, Math.min(MAXLAT, p[1]))])!; return persp(q[0], q[1]); } };
}
function unproject(v: Pick<MapView, 'ox' | 'oy' | 'f' | 'tanP' | 'cosP' | 'sinB' | 'cosB'>, sx: number, sy: number): [number, number] {
  const xs = sx - v.ox, ys = sy - v.oy, k = Math.max(0.08, 1 + (ys / v.f) * v.tanP), depth = v.f / k, u = (xs * depth) / v.f, w = (ys * depth) / (v.f * v.cosP);
  return [u * v.cosB - w * v.sinB, u * v.sinB + w * v.cosB];
}
/** the place under a screen point */
export function groundAt(v: MapView, sx: number, sy: number): LL {
  if (v.kind !== 'flat') { if (v.sinB) { const x = sx - v.ox, y = sy - v.oy; sx = v.ox + x * v.cosB - y * v.sinB; sy = v.oy + x * v.sinB + y * v.cosB; } const lat = Math.max(-85, Math.min(85, v.cam.lat - (sy - v.oy) / v.R / D)); return [v.cam.lon + (sx - v.ox) / v.R / D / Math.max(0.2, Math.cos(lat * D)), lat]; }
  const l = leanOf(v.cam, v.W, v.H); if (l) { const x = (sx - v.ox) / l.k ** 2, y = (sy - v.oy) / l.k ** 2; sx = v.ox + x * l.c + y * l.s; sy = v.oy + y * l.c - x * l.s; }
  const [dx, dy] = unproject(v, sx, sy); return [v.cam.lon + dx / v.R / D, (2 * Math.atan(Math.exp(mercY(v.cam.lat) - dy / v.R)) - Math.PI / 2) / D];
}
/** lon/lat box seen by the camera (rough, a little too big): which mountain pictures are needed */
export function seenBox(v: MapView): [number, number, number, number] {
  if (v.kind !== 'flat') { const r = Math.min(90, (Math.asin(Math.min(1, Math.hypot(Math.max(v.ox, v.W - v.ox), Math.max(v.oy, v.H - v.oy)) / v.R)) / D)); const k = Math.min(180, r / Math.max(0.2, Math.cos(v.cam.lat * D))); return [v.cam.lon - k, Math.max(-90, v.cam.lat - r), v.cam.lon + k, Math.min(90, v.cam.lat + r)]; }
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; const m0 = mercY(v.cam.lat);
  for (const sx of [0, v.W]) for (const sy of [0, v.H]) { const [dx, dy] = unproject(v, sx, sy), lon = v.cam.lon + dx / v.R / D, lat = (2 * Math.atan(Math.exp(m0 - dy / v.R)) - Math.PI / 2) / D; a = Math.min(a, lon); c = Math.max(c, lon); b = Math.min(b, lat); d = Math.max(d, lat); }
  return [a, b, c, d];
}

/** middle of the points on the sphere */
export function middle(pts: LL[]): LL {
  let x = 0, y = 0, z = 0; for (const [lo, la] of pts) { x += Math.cos(la * D) * Math.cos(lo * D); y += Math.cos(la * D) * Math.sin(lo * D); z += Math.sin(la * D); }
  return [Math.atan2(y, x) / D, Math.atan2(z, Math.hypot(x, y)) / D];
}
/** camera that shows all points inside `box` (as large as possible, never closer than maxZoom) */
export function fitCam(kind: ViewKind, pts: LL[], W: number, H: number, box: Box, o: { pitch?: number; bearing?: number; maxZoom?: number; pad?: number } = {}): Cam {
  if (!pts.length) return { lon: 0, lat: 15, zoom: 1.5, pitch: 0, bearing: 0 };
  const step = Math.max(1, Math.floor(pts.length / 400)), P = pts.filter((_, i) => i % step === 0 || i === pts.length - 1), pad = o.pad ?? 0.06;
  let [lon, lat] = middle(P), zoom = 3; const maxZoom = o.maxZoom ?? 7.5, cam = (): Cam => ({ lon, lat, zoom, pitch: o.pitch ?? 0, bearing: o.bearing ?? 0 });
  const w = box.w * (1 - 2 * pad), h = box.h * (1 - 2 * pad);
  for (let i = 0; i < 24; i++) {
    const v = mapView(kind, cam(), W, H, box); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, hidden = 0;
    for (const p of P) { const q = v.at(p); if (!q) { hidden++; continue; } x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    if (hidden > P.length * 0.25) { zoom = Math.max(0.5, zoom - 0.5); if (i > 6) break; continue; }
    const s = Math.min(w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0)), dz = Math.max(-1.5, Math.min(1.5, Math.log2(s)));
    const ex = (x0 + x1) / 2 - v.ox, ey = (y0 + y1) / 2 - v.oy;
    // move the middle, damped
    lon += (ex / v.R / D / (kind === 'flat' ? 1 : Math.max(0.3, Math.cos(lat * D)))) * 0.9;
    lat = Math.max(-80, Math.min(80, lat - (ey / v.R / D) * (kind === 'flat' ? Math.cos(lat * D) / Math.max(0.4, v.cosP) : 1) * 0.9));
    zoom = Math.max(kind === 'globe' ? 0.6 : 0, Math.min(maxZoom, zoom + dz * 0.9));
    if (Math.abs(dz) < 0.003 && Math.hypot(ex, ey) < 0.5) break;
  }
  if (kind === 'globe') zoom = Math.max(zoom, globeZoom(W, H, box) - 0.05);
  return { ...cam(), lon: ((lon + 540) % 360) - 180 };
}
/** zoom at which the whole globe fills the box */
export function globeZoom(W: number, H: number, box: Box, fill = 0.98): number { const r = (Math.min(box.w * 1.02, box.h) / 2) * fill; return Math.log2((r * 2 * Math.PI) / 256) - (zoomForRes(0, W, H)); }

/** camera at time t: like cameraAtKeys, but the short way round the world, also for fly-overs */
export function camAt(keys: CamKey[], t: number): Cam {
  const hold = (k: CamKey, s: number): Cam => { const d = k.drift ?? {}; return { lon: k.center[0] + (d.lon ?? 0) * s, lat: k.center[1] + (d.lat ?? 0) * s, zoom: (k.zoom ?? 3) + (d.zoom ?? 0) * s, pitch: (k.pitch ?? 0) + (d.pitch ?? 0) * s, bearing: (k.bearing ?? 0) + (d.bearing ?? 0) * s }; };
  if (t <= keys[0].t) return hold(keys[0], 0);
  for (let i = 1; i < keys.length; i++) {
    const A = keys[i - 1], B = keys[i]; if (t > B.t) continue;
    const start = Math.max(A.t, B.t - (B.dur ?? (B.ease === 'kick' ? 0.9 : Infinity)));
    if (t <= start) return hold(A, t - A.t);
    const a = hold(A, start - A.t), b = hold(B, 0); b.lon = a.lon + ((((b.lon - a.lon) % 360) + 540) % 360) - 180;
    const u = applyEase(B.ease ?? 'inOut', (t - start) / Math.max(1e-6, B.t - start));
    // far jumps rise a little in the middle, so the eye can follow where we go
    const far = Math.hypot(b.lon - a.lon, b.lat - a.lat), wide = Math.log2(Math.max(1, (far * worldSize(Math.min(a.zoom, b.zoom))) / 360 / 900));
    const c = blendCams(a, b, u); return wide > 0.2 ? { ...c, zoom: c.zoom - Math.min(2.2, wide) * Math.sin(Math.PI * u) ** 2 } : c;
  }
  const L = keys[keys.length - 1]; return hold(L, t - L.t);
}
