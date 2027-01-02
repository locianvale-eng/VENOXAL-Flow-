// Real-place terrain for Blender scenes (kind "place"): resolves the bbox, picks DEM + drape zooms and downloads the tiles
// (AWS Terrarium elevation + the same satellite tiles as the 2D map), so render3d.py can build the mesh offline.
import { cityHint, cityMiddle, cityProblem, streetKeys } from './cityview.mjs';
import { fullHouses } from './fullcity.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchOSM } from './osm.mjs';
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
export function tilesFor(bbox, z) {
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

/** Ground footprint (lon/lat bbox) of a `map` camera key at output size W x H: same scale rule as the 2D geo camera
 *  (zoomForRes: 1 tile px = 1 screen px at 1080 on the short side). Tilted keys reach further toward the horizon. */
export function mapKeyFootprint(m, W = 1080, H = 1920, margin = 0.25) {
  const [lon, lat] = m.center, zr = m.zoom + Math.log2(Math.min(W, H) / 1080);
  const mpp = (C * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zr);
  const pitch = ((m.pitch ?? 0) * Math.PI) / 180, far = 1 + 3 * Math.sin(pitch);
  const r = (Math.hypot(W, H * far) / 2) * mpp * (1 + margin);   // radius covers any bearing
  const dLon = r / (111320 * Math.cos((lat * Math.PI) / 180)), dLat = r / 110574;
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

const osmDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../library/osm');
const osmFile = (box) => path.join(osmDir, `auto-${box.map((v) => v.toFixed(4)).join('_')}.geojson`);
/** a city with few houses in the map data: the line that says so ('' = fine, or the data is not here yet) */
export function fewHouses(spec) {
  for (const o of spec.objects ?? []) if (o.kind === 'place' && o.city && !o.city.landmarks && !o.city.full && o.osm?.sizeM) { const f = osmFile(placeBBox({ center: o.center, sizeM: o.osm.sizeM })); if (fs.existsSync(f)) return cityHint(JSON.parse(fs.readFileSync(f, 'utf8')), o.center, o.osm.sizeM); }
  return '';
}
/** whose houses a city was built with (for the credits), [] when none came from Overture Maps */
export function builtFrom(o) {
  if (o.kind !== 'place' || !o.city?.full || !o.osm?.sizeM) return []; const f = osmFile(placeBBox({ center: o.center, sizeM: o.osm.sizeM })), file = [f.replace(/\.geojson$/, '.full.geojson'), f.replace(/\.geojson$/, '.part.geojson')].find((x) => fs.existsSync(x));
  return file ? JSON.parse(fs.readFileSync(file, 'utf8')).buildings ?? [] : [];
}
/** Mutates a spec: every {kind:"place"} gets bbox, demZoom, drapeZoom, drapeSource and a `surroundSpec` (bbox + zooms) that covers
 *  3x the place AND every map camera key's view (so the hand-off frame has no edge); all tiles are fetched into library/tiles.
 *  opts: {W, H} = render size. */
export function preparePlaces(spec, log = console.log, opts = {}) {
  const cams = (Array.isArray(spec.camera) ? spec.camera : spec.camera?.keys ?? []).filter((k) => k.map?.center && k.map.zoom !== undefined);
  for (const o of spec.objects ?? []) {
    if (o.kind !== 'place') continue;
    o.bbox = placeBBox(o);
    o.demZoom = o.demZoom ?? zoomFor(o.bbox, o.demPx ?? 400, 14);
    let src = o.drape?.source ?? o.source ?? 's2';
    const maxDrape = SOURCES[src]?.maxZoom ?? 13;
    o.drapeZoom = o.drapeZoom ?? zoomFor(o.bbox, o.drapePx ?? 2048, maxDrape);
    const dem = tilesFor(o.bbox, o.demZoom).map((t) => `terrarium/${t.z}/${t.x}/${t.y}`);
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
    if (o.osm === true || o.osm?.auto) {   // buildings and roads of this box, fetched once
      const box = o.osm.sizeM ? placeBBox({ center: o.center, sizeM: o.osm.sizeM }) : o.bbox, f = osmFile(box);
      if (!fs.existsSync(f)) { log('place: reading buildings and roads...'); try { const gj = (opts.fetchOSM ?? fetchOSM)(box, ['buildings', 'roads', 'water', 'parks'], { log }); fs.mkdirSync(osmDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(gj)); } catch (e) { log(`place: WARNING no buildings. ${e.message}`); } }
      o.osm = fs.existsSync(f) ? f : undefined;
      if (o.city) {
        if (!o.osm) throw new Error('shot.city: the buildings could not be downloaded (see the warning above). Try again later.');
        let gj = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (o.city.full) {   // every house there is, kept beside the plain map data
          const all = f.replace(/\.geojson$/, '.full.geojson');
          if (!fs.existsSync(all)) { const r = (opts.fullHouses ?? fullHouses)(gj, box, { log }), out = r.whole ? all : all.replace('.full.', '.part.'); gj = r.gj; fs.writeFileSync(out, JSON.stringify(gj)); o.osm = out; }   // half of the data is not kept for the next time
          else { gj = JSON.parse(fs.readFileSync(all, 'utf8')); o.osm = all; }
        }
        const bad = cityProblem(gj); if (bad) throw new Error(bad);
        const point = o.city.point ?? o.center, mid = o.city.full && !o.city.landmarks ? cityMiddle(gj, point) : point;   // `point` = the town, when the houses do not lie around it evenly
        if (String(mid) !== String(o.center)) o.city.middle = mid;
        if (mid !== point) { log(`city: the camera goes to the fullest part, ${Math.round(Math.hypot((mid[0] - point[0]) * 111320 * Math.cos((mid[1] * Math.PI) / 180), (mid[1] - point[1]) * 110574))} m from the point of the map`); for (const k of Array.isArray(spec.camera) ? spec.camera : []) if (k.orbit?.target?.at && String(k.orbit.target.at) === String(point)) k.orbit.target.at = mid; }
        streetKeys(spec, gj, mid, log);
      }
    }
    o.demTiles = dem.map((k) => tilePath(k)).filter((f) => fs.existsSync(f)).length;
    if (o.surround !== false) {
      const bb = o.bbox, cw = bb[2] - bb[0], ch = bb[3] - bb[1];
      let sb = [bb[0] - cw, bb[1] - ch, bb[2] + cw, bb[3] + ch];
      for (const k of cams) sb = union(sb, mapKeyFootprint(k.map, opts.W ?? 1080, opts.H ?? 1920));
      let sdz = Math.max(6, o.demZoom - 2), szz = Math.max(6, o.drapeZoom - 2);
      if (o.surroundZooms) [sdz, szz] = o.surroundZooms;
      // keep the surround to a sane number of tiles: lower its zooms until it fits
      while (tilesFor(sb, szz).length > 300 && szz > 6) szz--;
      while (tilesFor(sb, sdz).length > 120 && sdz > 6) sdz--;
      const sdem = tilesFor(sb, sdz).map((t) => `terrarium/${t.z}/${t.x}/${t.y}`), sdr = tilesFor(sb, szz).map((t) => `${src}/${t.z}/${t.x}/${t.y}`);
      const f1 = ensureTiles(sdem).failed.length, f2 = ensureTiles(sdr).failed.length;
      log(`place surround: ${sb.map((v) => v.toFixed(4)).join(',')}  dem z${sdz} (${sdem.length}${f1 ? `, ${f1} missing` : ''}), drape z${szz} (${sdr.length}${f2 ? `, ${f2} missing` : ''})`);
      // parents for missing-tile fallback (render3d fills a missing tile from the nearest cached ancestor)
      if (f1 || f2) { ensureTiles(tilesFor(sb, Math.max(1, sdz - 2)).map((t) => `terrarium/${t.z}/${t.x}/${t.y}`)); if (src !== 'dem') ensureTiles(tilesFor(sb, Math.max(1, szz - 2)).map((t) => `${src}/${t.z}/${t.x}/${t.y}`)); }
      o.surroundSpec = { bbox: sb, demZoom: sdz, drapeZoom: szz };
      // everything up to the horizon (about 90 km each way): real heights, colours of the ready-made world map; no extra pictures needed
      if (o.horizon !== false) {
        const cx = (sb[0] + sb[2]) / 2, cy = (sb[1] + sb[3]) / 2, dy = 0.8, dx = Math.min(8, dy / Math.max(0.1, Math.cos((cy * Math.PI) / 180)));
        const hb = [Math.max(-179.9, Math.min(cx - dx, sb[0] - dx / 2)), Math.max(-84, Math.min(cy - dy, sb[1] - dy / 2)), Math.min(179.9, Math.max(cx + dx, sb[2] + dx / 2)), Math.min(84, Math.max(cy + dy, sb[3] + dy / 2))];
        const lost = ensureTiles(tilesFor(hb, 8).map((t) => `terrarium/${t.z}/${t.x}/${t.y}`)).failed.length; if (lost) log(`place horizon: ${lost} height tile(s) missing, flat there`);
        o.horizonSpec = { bbox: hb, demZoom: 8, drapeZoom: 8 };
      }
    }
  }
  return spec;
}
