// OpenStreetMap (Overpass) -> GeoJSON.  Data (c) OpenStreetMap contributors, ODbL: credit is added automatically by qa/credits.
export const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** Overpass QL for one bbox [W,S,E,N] and a list of layers: coast|water|buildings|roads|borders|parks */
export function buildQuery(bbox, layers) {
  const [w, s, e, n] = bbox, b = `${s},${w},${n},${e}`;
  const q = {
    coast: `way["natural"="coastline"](${b});`,
    water: `way["natural"="water"](${b}); relation["natural"="water"](${b});`,
    buildings: `way["building"](${b});`,
    roads: `way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"](${b});`,
    streets: `way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian|footway|path|cycleway|steps|track)$"](${b});`,
    landuse: `way["landuse"~"^(grass|meadow|recreation_ground|village_green|forest|cemetery)$"](${b}); way["leisure"~"^(park|garden|pitch|playground)$"](${b}); way["natural"~"^(wood|grassland|scrub)$"](${b});`,
    quay: `way["man_made"~"^(pier|quay|breakwater)$"](${b}); way["waterway"="dock"](${b});`,
    borders: `relation["boundary"="administrative"]["admin_level"~"^[2-6]$"](${b});`,
    parks: `way["leisure"="park"](${b}); way["landuse"="forest"](${b});`,
  };
  const body = layers.map((l) => { if (!q[l]) throw new Error(`osm layer "${l}" unknown (${Object.keys(q).join('|')})`); return q[l]; }).join('\n  ');
  return `[out:json][timeout:60];\n(\n  ${body}\n);\nout geom;`;
}

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
/** join open ways (arrays of [lon,lat]) into closed rings by matching end points (multipolygon relations) */
export function joinRings(ways) {
  const open = ways.filter((w) => w.length > 1).map((w) => w.slice()), rings = [];
  while (open.length) {
    let ring = open.shift(), grew = true;
    while (grew && !same(ring[0], ring.at(-1))) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const w = open[i];
        if (same(ring.at(-1), w[0])) ring = ring.concat(w.slice(1));
        else if (same(ring.at(-1), w.at(-1))) ring = ring.concat(w.slice(0, -1).reverse());
        else if (same(ring[0], w.at(-1))) ring = w.concat(ring.slice(1));
        else if (same(ring[0], w[0])) ring = w.slice(1).reverse().concat(ring);
        else continue;
        open.splice(i, 1); grew = true; break;
      }
    }
    if (same(ring[0], ring.at(-1)) && ring.length >= 4) rings.push(ring);
  }
  return rings;
}

const kindOf = (t = {}) => (t.natural === 'coastline' ? 'coast' : t.building ? 'building' : t.highway ? 'road' : t.boundary === 'administrative' ? 'border' : t.natural === 'water' ? 'water' : t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'pitch' || t.leisure === 'playground' || ['forest', 'grass', 'meadow', 'recreation_ground', 'village_green', 'cemetery'].includes(t.landuse) || ['wood', 'grassland', 'scrub'].includes(t.natural) ? 'park' : t.man_made === 'pier' || t.man_made === 'quay' || t.man_made === 'breakwater' ? 'quay' : 'other');
const geomOf = (g) => g.map((p) => [p.lon, p.lat]);

/** Overpass JSON (out geom) -> GeoJSON FeatureCollection with {kind, name, ...tags subset} */
export function toGeoJSON(op) {
  const features = [];
  for (const el of op.elements ?? []) {
    const props = { kind: kindOf(el.tags), id: `${el.type}/${el.id}`, name: el.tags?.name, ...(el.tags?.height ? { height: Number(el.tags.height) || undefined } : {}), ...(el.tags?.['building:levels'] ? { levels: Number(el.tags['building:levels']) || undefined } : {}), ...(el.tags?.highway ? { hw: el.tags.highway } : {}), ...(el.tags?.width && Number(el.tags.width) ? { width: Number(el.tags.width) } : {}), ...(el.tags?.admin_level ? { admin_level: Number(el.tags.admin_level) } : {}) };
    if (el.type === 'way' && el.geometry) {
      const c = geomOf(el.geometry), closed = c.length > 3 && same(c[0], c.at(-1)) && props.kind !== 'road' && props.kind !== 'coast' && props.kind !== 'border';
      features.push({ type: 'Feature', properties: props, geometry: closed ? { type: 'Polygon', coordinates: [c] } : { type: 'LineString', coordinates: c } });
    } else if (el.type === 'relation' && el.members) {
      const outer = joinRings(el.members.filter((m) => m.geometry && (m.role === 'outer' || m.role === '')).map((m) => geomOf(m.geometry)));
      const inner = joinRings(el.members.filter((m) => m.geometry && m.role === 'inner').map((m) => geomOf(m.geometry)));
      if (props.kind === 'border') features.push({ type: 'Feature', properties: props, geometry: { type: 'MultiLineString', coordinates: el.members.filter((m) => m.geometry && m.role === 'outer').map((m) => geomOf(m.geometry)) } });
      else if (outer.length) features.push({ type: 'Feature', properties: props, geometry: { type: 'MultiPolygon', coordinates: outer.map((o, i) => [o, ...(i === 0 ? inner : [])]) } });
    }
  }
  return { type: 'FeatureCollection', features, attribution: '© OpenStreetMap contributors (ODbL) — openstreetmap.org/copyright' };
}

/** planar polygon area (square degrees) and point-in-polygon: helpers for picking / masking */
export const ringArea = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0)) / 2;
export const inRing = (pt, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
