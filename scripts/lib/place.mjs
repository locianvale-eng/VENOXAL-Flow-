// Real-place terrain for Blender scenes (kind "place"): resolves the bbox, picks DEM + drape zooms and downloads the tiles
// (AWS Terrarium elevation + the same satellite tiles as the 2D map), so render3d.py can build the mesh offline.
import { ensureTiles, SOURCES, tilePath } from './tiles.mjs';
import fs from 'node:fs';

const R = 6378137, C = 2 * Math.PI * R;
export const lonLatToMerc = (lon, lat) => [(lon * Math.PI / 180) * R, Math.log(Math.tan(Math.PI / 4 + (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 360)) * R];
export const tileXY = (lon, lat, z) => { const n = 2 ** z, [mx, my] = lonLatToMerc(lon, lat); return [((mx / C) + 0.5) * n, (0.5 - my / C) * n]; };

/** {bbox:[w,s,e,n]} or {center:[lon,lat], sizeM} -> bbox. sizeM = width; height follows `aspect` (h/w, default 1). */
export function placeBBox(p) {
  if (p.bbox) return p.bbox;
  const [lon, lat] = p.center ?? p.at ?? [0, 0], w = p.sizeM ?? 4000, h = w * (p.aspect ?? 1);
  const dLon = (w / 2) / (111320 * Math.cos((lat * Math.PI) / 180)), dLat = (h / 2) / 110574;
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
function tilesFor(bbox, z) {
  const [w, s, e, n] = bbox, [x0, y0] = tileXY(w, n, z), [x1, y1] = tileXY(e, s, z), out = [];
  for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (let y = Math.floor(y0); y <= Math.floor(y1); y++) out.push({ z, x, y });
  return out;
}
/** zoom so that the bbox width spans >= `px` tile pixels (capped) */
function zoomFor(bbox, px, maxZ) {
  const [w, , e] = bbox;
  for (let z = 6; z <= maxZ; z++) { const [a] = tileXY(w, 0, z), [b] = tileXY(e, 0, z); if ((b - a) * 256 >= px) return z; }
  return maxZ;
}

/** Ground footprint (lon/lat bbox) the camera can see: union over every `map` key (+ margin) of a circle of the visible radius.
 *  Mirrors key_pose() in render3d.py (vfov 36.87 deg, f = mapH/2*3 px, mapH 1920 for portrait). Radius = far edge of the view cone. */
export function mapFootprint(spec, mapH = 1920, margin = 1.15) {
  let cam = spec.camera; cam = Array.isArray(cam) ? cam : cam?.keys ?? [];
  let box = null;
  for (const k of cam) {
    const m = k.map; if (!m?.center) continue;
    const [lon, lat] = m.center, unit = C * Math.cos((lat * Math.PI) / 180) / (256 * 2 ** m.zoom);   // metres per map pixel
    const p = ((m.pitch ?? 0) * Math.PI) / 180, alt = (mapH / 2) * 3 * Math.cos(p) * unit;
    const a = Math.min(p + Math.atan(1 / 3), (78 * Math.PI) / 180);
    const R = Math.min(60000, Math.max((mapH / 2) * unit, alt * Math.tan(a)) * margin);
    const dLon = R / (111320 * Math.cos((lat * Math.PI) / 180)), dLat = R / 110574, b = [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
    box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b;
  }
  return box;
}

/** Mutates a spec: every {kind:"place"} gets bbox, demZoom, drapeZoom, drapeSource; tiles are fetched into library/tiles. */
export function preparePlaces(spec, log = console.log) {
  for (const o of spec.objects ?? []) {
    if (o.kind !== 'place') continue;
    o.bbox = placeBBox(o);
    o.demZoom = o.demZoom ?? zoomFor(o.bbox, o.demPx ?? 400, 14);
    let src = o.drape?.source ?? o.source ?? 'eox';
    const maxDrape = SOURCES[src]?.maxZoom ?? 13;
    o.drapeZoom = o.drapeZoom ?? zoomFor(o.bbox, o.drapePx ?? 2048, maxDrape);
    // B1: "dem": "auto" (default: terrarium unless junk -> ArcticDEM/Copernicus) | "terrarium" | "cop30" | "arcticdem"
    o.demSource = { auto: 'demauto', terrarium: 'terrarium', cop30: 'cop30', arcticdem: 'arcticdem' }[o.dem ?? 'auto'] ?? 'demauto';
    const dem = tilesFor(o.bbox, o.demZoom).map((t) => `${o.demSource}/${t.z}/${t.x}/${t.y}`);
    let drape = tilesFor(o.bbox, o.drapeZoom).map((t) => `${src}/${t.z}/${t.x}/${t.y}`);
    if (dem.length + drape.length > 1500) throw new Error(`place: bbox too big for zoom (${dem.length + drape.length} tiles); use a smaller sizeM/bbox or lower drapePx`);
    log(`place: ${o.bbox.map((v) => v.toFixed(4)).join(',')}  dem z${o.demZoom} (${dem.length} tiles), drape ${src} z${o.drapeZoom} (${drape.length} tiles)`);
    const r1 = ensureTiles(dem); if (r1.failed.length) throw new Error(`place: ${r1.failed.length} elevation tiles could not be downloaded (needs s3.amazonaws.com)`);
    let r2 = ensureTiles(drape);
    if (r2.failed.length > drape.length * 0.2 && src !== 'dem') {   // satellite host blocked -> offline test drape from the DEM
      log(`place: WARNING ${r2.failed.length}/${drape.length} ${src} tiles unavailable; falling back to the "dem" test drape (hillshade) - final renders need ${src}`);
      src = 'dem'; o.drapeZoom = Math.min(o.drapeZoom + 1, 15);
      drape = tilesFor(o.bbox, o.drapeZoom).map((t) => `dem/${t.z}/${t.x}/${t.y}`); r2 = ensureTiles(drape);
    }
    o.drapeSource = src;
    // surround ring: covers the place bbox AND everything the map keys can see (A2), lower resolution, same satellite source
    if (o.surround !== false) {
      let sb = [o.bbox[0], o.bbox[1], o.bbox[2], o.bbox[3]];
      const fp = mapFootprint(spec); if (fp) sb = [Math.min(sb[0], fp[0]), Math.min(sb[1], fp[1]), Math.max(sb[2], fp[2]), Math.max(sb[3], fp[3])];
      const cw = o.bbox[2] - o.bbox[0], ch = o.bbox[3] - o.bbox[1];     // never smaller than the old 3x ring
      sb = [Math.min(sb[0], o.bbox[0] - cw), Math.min(sb[1], o.bbox[1] - ch), Math.max(sb[2], o.bbox[2] + cw), Math.max(sb[3], o.bbox[3] + ch)];
      const sDem = o.surroundZooms?.[0] ?? zoomFor(sb, 900, 12), sDrape = o.surroundZooms?.[1] ?? zoomFor(sb, 2048, SOURCES[src]?.maxZoom ?? 13);
      const sd = tilesFor(sb, sDem).map((t) => `${o.demSource}/${t.z}/${t.x}/${t.y}`), sr = tilesFor(sb, sDrape).map((t) => `${src}/${t.z}/${t.x}/${t.y}`);
      log(`place: surround ${sb.map((v) => v.toFixed(3)).join(',')}  dem z${sDem} (${sd.length}), drape z${sDrape} (${sr.length})`);
      if (sd.length + sr.length <= 1500) { const f1 = ensureTiles(sd), f2 = ensureTiles(sr); if (f1.failed.length || f2.failed.length) log(`place: WARNING ${f1.failed.length} elevation / ${f2.failed.length} drape surround tiles unavailable (sea level / coarser tile used)`); o.surroundSpec = { bbox: sb, demZoom: sDem, drapeZoom: sDrape }; }
      else log('place: surround too big, using the old 3x ring');
    }
    o.demTiles = dem.map((k) => tilePath(k)).filter((f) => fs.existsSync(f)).length;
  }
  return spec;
}
