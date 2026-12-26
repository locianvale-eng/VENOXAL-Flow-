/**
 * Own map files: areas and lines out of GeoJSON, KML and GPX. Text in, plain shapes out, no library, no browser.
 * Lines and borders are thinned out to what a video can show.
 */
import { geoArea } from 'd3-geo';

export type LL = [number, number];
export interface OwnFile { areas: { props: Record<string, string>; polys: LL[][][] }[]; lines: { props: Record<string, string>; line: LL[] }[] }
const ok = (p: LL) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 360 && Math.abs(p[1]) <= 90;

/** Douglas-Peucker with a tolerance in degrees */
export function thin(line: LL[], tol: number): LL[] {
  if (line.length < 3) return line; const keep = new Uint8Array(line.length); keep[0] = keep[line.length - 1] = 1; const todo: [number, number][] = [[0, line.length - 1]];
  while (todo.length) { const [a, b] = todo.pop()!, [x0, y0] = line[a], dx = line[b][0] - x0, dy = line[b][1] - y0, l2 = dx * dx + dy * dy; let far = tol, at = -1; for (let i = a + 1; i < b; i++) { const px = line[i][0] - x0, py = line[i][1] - y0, k = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0, d = Math.hypot(px - k * dx, py - k * dy); if (d > far) { far = d; at = i; } } if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); } }
  return line.filter((_, i) => keep[i]);
}
const xml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
const inside = (s: string, tag: string) => [...s.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g'))].map((m) => m[1]);
const coords = (s: string): LL[] => s.trim().split(/\s+/).map((c) => c.split(',').map(Number).slice(0, 2) as LL).filter(ok);

/** reads a file by its content, not by its name */
export function readOwn(text: string): OwnFile {
  const t = text.replace(/^\uFEFF/, '').trimStart(), out: OwnFile = { areas: [], lines: [] };
  if (t[0] === '{') {
    let g: any; try { g = JSON.parse(t); } catch { throw new Error('this is not valid JSON'); }
    const props = (p: any) => Object.fromEntries(Object.entries(p ?? {}).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => [k, String(v)])), flat = (l: any[]): LL[] => l.map((c) => [Number(c[0]), Number(c[1])] as LL).filter(ok);
    const add = (geo: any, p: Record<string, string>) => { switch (geo?.type) { case 'Polygon': out.areas.push({ props: p, polys: [geo.coordinates.map(flat)] }); break; case 'MultiPolygon': out.areas.push({ props: p, polys: geo.coordinates.map((c: any) => c.map(flat)) }); break; case 'LineString': out.lines.push({ props: p, line: flat(geo.coordinates) }); break; case 'MultiLineString': geo.coordinates.forEach((c: any) => out.lines.push({ props: p, line: flat(c) })); break; case 'GeometryCollection': geo.geometries.forEach((x: any) => add(x, p)); } };
    for (const f of g.type === 'FeatureCollection' ? g.features ?? [] : [g]) f.type === 'Feature' ? add(f.geometry, props({ ...f.properties, ...(f.id !== undefined ? { id: f.id } : {}) })) : add(f, {});
  } else if (/<(\w+:)?gpx\b/i.test(t)) {
    const pts = (s: string, tag: string): LL[] => [...s.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b([^>]*)>`, 'g'))].map((m) => [Number(/\blon\s*=\s*["']([^"']+)/.exec(m[1])?.[1]), Number(/\blat\s*=\s*["']([^"']+)/.exec(m[1])?.[1])] as LL).filter(ok), name = (s: string) => { const n = inside(s, 'name')[0]; return n ? { name: xml(n) } : ({} as Record<string, string>); };
    for (const k of inside(t, 'trk')) out.lines.push({ props: name(k), line: pts(k, 'trkpt') }); for (const k of inside(t, 'rte')) out.lines.push({ props: name(k), line: pts(k, 'rtept') });
  } else if (/<(\w+:)?kml\b/i.test(t)) {
    for (const m of inside(t, 'Placemark')) { const p: Record<string, string> = {}, n = inside(m, 'name')[0]; if (n) p.name = xml(n); for (const d of m.matchAll(/<(?:\w+:)?(?:Data|SimpleData)\s+name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:\w+:)?(?:Data|SimpleData)>/g)) p[d[1]] = xml(inside(d[2], 'value')[0] ?? d[2]);
      const polys = inside(m, 'Polygon').map((q) => [...inside(q, 'outerBoundaryIs'), ...inside(q, 'innerBoundaryIs')].map((r) => coords(inside(r, 'coordinates')[0] ?? ''))); if (polys.length) out.areas.push({ props: p, polys }); for (const l of inside(m, 'LineString')) out.lines.push({ props: p, line: coords(inside(l, 'coordinates')[0] ?? '') }); for (const l of inside(m, 'gx:Track').concat(inside(m, 'Track'))) out.lines.push({ props: p, line: inside(l, 'coord').map((c) => c.trim().split(/\s+/).map(Number).slice(0, 2) as LL).filter(ok) }); }
  } else throw new Error('this is not a GeoJSON, KML or GPX file');
  out.lines = out.lines.filter((l) => l.line.length > 1); out.areas = out.areas.map((a) => ({ ...a, polys: a.polys.filter((p) => p[0]?.length > 3) })).filter((a) => a.polys.length); return out;
}
const same = (a: unknown, b: unknown) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const fits = (p: Record<string, string>, only?: Record<string, unknown>) => Object.entries(only ?? {}).every(([k, v]) => (Array.isArray(v) ? v : [v]).some((x) => same(p[k], x)));
const known = (l: { props: Record<string, string> }[], only: Record<string, unknown>) => Object.keys(only).map((k) => { const v = [...new Set(l.map((x) => x.props[k]).filter((x) => x !== undefined))]; return v.length ? `"${k}" can be ${v.slice(0, 12).join(', ')}` : `"${k}" is not in the file (it has ${[...new Set(l.flatMap((x) => Object.keys(x.props)))].slice(0, 12).join(', ') || 'no properties'})`; }).join('; ');
/** all areas that have the properties, as one shape */
export function ownArea(text: string, only?: Record<string, unknown>): { type: 'MultiPolygon'; coordinates: LL[][][] } {
  const all = readOwn(text).areas; if (!all.length) throw new Error('there is no area (polygon) in this file'); const hit = all.filter((a) => fits(a.props, only)); if (!hit.length) throw new Error(`no area fits ${JSON.stringify(only)}: ${known(all, only ?? {})}`);
  const polys = hit.flatMap((a) => a.polys), xs = polys.flatMap((p) => p[0].map((q) => q[0])), ys = polys.flatMap((p) => p[0].map((q) => q[1])), size = Math.max(span(xs), span(ys));
  const close = (r: LL[]): LL[] => { const q = thin(r, size / 1600).map(([x, y]): LL => [+x.toFixed(5), +y.toFixed(5)]); const [a, b] = [q[0], q[q.length - 1]]; return a[0] === b[0] && a[1] === b[1] ? q : [...q, a]; };
  // d3 reads a ring turned the wrong way round as "the whole Earth without it"
  const right = (p: LL[][]): LL[][] => (geoArea({ type: 'Polygon', coordinates: [p[0]] }) > 2 * Math.PI ? p.map((r) => [...r].reverse()) : p); return { type: 'MultiPolygon', coordinates: polys.map((p) => right(p.map(close).filter((r) => r.length > 3))).filter((p) => p.length) };
}
const span = (l: number[]) => l.reduce((a, b) => Math.max(a, b), -Infinity) - l.reduce((a, b) => Math.min(a, b), Infinity);
/** the longest line that has the properties */
export function ownLine(text: string, only?: Record<string, unknown>): LL[] {
  const all = readOwn(text).lines; if (!all.length) throw new Error('there is no line or route in this file'); const hit = all.filter((a) => fits(a.props, only)); if (!hit.length) throw new Error(`no line fits ${JSON.stringify(only)}: ${known(all, only ?? {})}`);
  const len = (l: LL[]) => l.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0), l = hit.map((x) => x.line).sort((a, b) => len(b) - len(a))[0]; let tol = len(l) / 6000, q = thin(l, tol); while (q.length > 900) q = thin(l, (tol *= 1.6)); return q.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
}
/** puts the files named in a map scene into it: `shapes` {name: {file, only}} and lines with `file`. `read` gives the text of a file */
export function fillOwn(spec: any, read: (file: string) => string): void {
  const take = <T,>(file: string, f: (t: string) => T): T => { try { return f(read(file)); } catch (e) { throw new Error(`${file}: ${(e as Error).message}`); } };
  for (const [name, s] of Object.entries((spec.shapes ?? {}) as Record<string, any>)) if (s?.file) spec.shapes[name] = take(s.file, (t) => ownArea(t, s.only));
  for (const e of [...(spec.elements ?? []), ...(spec.ride?.along ? [spec.ride.along] : [])]) if (e.file && (e.type === 'line' || !e.type)) { e.points = take(e.file, (t) => ownLine(t, e.only)); delete e.file; delete e.only; }
}
