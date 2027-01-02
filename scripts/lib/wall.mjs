// shot.wall (kind "shot", model "wall"): which heights and satellite pictures the mountain needs; they go into the tile cache. Built by scripts/blender/wall.py.
import { placeBBox, tilesFor } from './place.mjs';
import { ensureTiles } from './tiles.mjs';

export const WALL = { near: 13000, far: 70000 };
export function prepareWalls(spec, log = console.log, get = ensureTiles) {
  for (const o of spec.objects ?? []) {
    if (o.kind !== 'shot' || o.model !== 'wall') continue; const src = o.drape ?? 's2';
    for (const [part, dem, pic] of [['near', 13, 13], ['far', 9, 9]]) {
      const half = WALL[part], bbox = placeBBox({ center: o.peak, sizeM: half * 2 }), d = tilesFor(bbox, dem).map((t) => `terrarium/${t.z}/${t.x}/${t.y}`), p = tilesFor(bbox, pic).map((t) => `${src}/${t.z}/${t.x}/${t.y}`);
      log(`mountain (${part}): ${d.length} height tiles, ${p.length} satellite tiles`);
      const lost = get(d).failed.length; if (lost) throw new Error(`shot.wall: ${lost} height tiles could not be downloaded (needs s3.amazonaws.com)`);
      const gone = get(p).failed.length; if (gone > p.length * 0.3) throw new Error(`shot.wall: ${gone} of ${p.length} satellite pictures could not be downloaded. Try again later.`);
      o[part] = { bbox, demZoom: dem, drapeZoom: pic, half, drape: src };
    }
  }
  return spec;
}
