#!/usr/bin/env python3
"""Old borders, step 1 (see realms.sh): Cliopatria GeoJSON -> one GeoJSON per realm, its versions by year.
   python3 realms.py <cliopatria.geojson> <today.geojson: countries of world-hd> <out-dir>
Every version is rounded off (the source draws inland borders in steps) and cut along the coast of our own map, so that
colour never lies on the sea and no strip of land is left empty."""
import json, math, os, re, sys, collections, multiprocessing as mp
from shapely.geometry import shape, mapping, box, MultiPolygon, Polygon
from shapely.ops import unary_union, polylabel
from shapely.validation import make_valid
from shapely import STRtree, clip_by_rect
SRC, TODAY, OUT = sys.argv[1:4]
STRIP = 0.09   # degrees: how far from the coast a border of the source is moved to it
LAST = 1945    # states that still exist: later borders are on the normal map

MISNAMED = {'Confederation of the Rhine': 'Kingdom of Prussia'}   # that shape holds Berlin, Koenigsberg and Breslau: it is the Prussia of 1809 to 1814
def valid(g):
    try: return make_valid(g)
    except Exception: return g.buffer(0)
def polys(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    if g.geom_type in ('MultiPolygon', 'GeometryCollection'): return [q for p in g.geoms for q in polys(p)]
    return []
def multi(g): return MultiPolygon([p for p in polys(g) if p.area > 1e-5])
def rounded(ring, n=2):
    q = [tuple(p[:2]) for p in ring][:-1]
    if len(q) < 4: return ring
    for _ in range(n):
        q = [r for i, a in enumerate(q) for b in [q[(i + 1) % len(q)]] for r in ((a[0]*.75+b[0]*.25, a[1]*.75+b[1]*.25), (a[0]*.25+b[0]*.75, a[1]*.25+b[1]*.75))]
    return q + [q[0]]
def smooth(g): return unary_union([valid(Polygon(rounded(p.exterior.coords), [rounded(r.coords) for r in p.interiors])) for p in polys(g)])

countries = land = strip = tree_l = tree_s = None
def cell(xy):
    x, y = xy; c = [clip_by_rect(g, x - 0.3, y - 0.3, x + 6.3, y + 6.3) for g, (x0, y0, x1, y1) in countries if x0 < x + 6.3 and x1 > x - 0.3 and y0 < y + 6.3 and y1 > y - 0.3]
    big = unary_union([valid(g).buffer(0.0005, 1) for g in c if not g.is_empty])
    if big.is_empty: return None
    b = box(x, y, x + 6, y + 6); return big.intersection(b), big.difference(big.buffer(-STRIP * 1.2, 2)).intersection(b)   # the frame of the wider piece lies outside the cell
def start():
    global countries, land, strip, tree_l, tree_s
    countries = [(g, g.bounds) for g in (valid(shape(f['geometry'])) for f in json.load(open(TODAY))['features'])]
    with mp.get_context('fork').Pool(4) as pool: got = [c for c in pool.map(cell, [(x, y) for x in range(-180, 180, 6) for y in range(-90, 90, 6)], 8) if c]
    land, strip = [c[0] for c in got if not c[0].is_empty], [c[1] for c in got if not c[1].is_empty]
    tree_l, tree_s = STRtree(land), STRtree(strip); print(len(land), 'pieces of land', flush=True)
def onland(g):
    a = unary_union([land[i].intersection(g) for i in tree_l.query(g, 'intersects')])
    near = g.buffer(STRIP, 4); b = unary_union([strip[i].intersection(near) for i in tree_s.query(near, 'intersects')])
    t = a.buffer(-0.0005); add = [p for p in polys(b) if p.intersection(t).area > 1e-6]
    return multi(unary_union([a, *add]))
def km2(g): return sum(p.area * math.cos(math.radians(p.representative_point().y)) for p in polys(g)) * 12364
def spot(g):
    p = max(polys(g), key=lambda q: q.area); 
    try: c = polylabel(p.simplify(0.05), 0.1)
    except Exception: c = p.representative_point()
    return [round(c.x, 2), round(c.y, 2)]
def one(job):
    name, vs = job; out, last, prev, gone = [], None, 0, []
    for f in vs:
        p = f['properties']; g = valid(shape(f['geometry'])); a = km2(g)
        if prev and a < prev * 0.06: gone.append((name, p['FromYear'], p['ToYear'], round(a), round(prev))); continue   # the source moves the land to another entry (a union) for some years
        prev = a; s = onland(smooth(g))
        if s.is_empty: gone.append((name, p['FromYear'], p['ToYear'], round(a), 0)); continue
        if last is not None and out[-1]['properties']['to'] == p['FromYear'] - 1 and s.symmetric_difference(last).area < 0.004 * last.area: out[-1]['properties']['to'] = p['ToYear']; continue
        out.append({'type': 'Feature', 'properties': {'from': p['FromYear'], 'to': p['ToYear'], 'at': spot(s), 'km2': round(km2(s))}, 'geometry': mapping(s)}); last = s
    return name, out, gone

if __name__ == '__main__':
    by = collections.defaultdict(list)
    for f in json.load(open(SRC))['features']: by[MISNAMED.get(f['properties']['Name'], f['properties']['Name'])].append(f)
    now = {n for n, v in by.items() if max(f['properties']['ToYear'] for f in v) >= 2024 and n not in ('(British Empire)',)}
    jobs = {}
    for n, v in by.items():
        if n.startswith('('):
            if v[0]['properties']['Type'] != 'POLITY' or re.search(r' subject to |^\(Alliance|^\(Personal|union of|Commonwealth of Nations', n): continue
        jobs.setdefault(n.strip('()') if n.startswith('(') else n, {})['whole' if n.startswith('(') else 'own'] = v
    todo = []
    for n, d in jobs.items():
        # an empire with its dependent lands, where the source has both; the years without it from the plain entry
        vs = sorted(d.get('whole', []), key=lambda f: f['properties']['FromYear']); used = [(f['properties']['FromYear'], f['properties']['ToYear']) for f in vs]
        vs += [f for f in d.get('own', []) if not any(a <= f['properties']['ToYear'] and f['properties']['FromYear'] <= b for a, b in used)]
        if n in now or f'({n})' in now:
            vs = [f for f in vs if f['properties']['FromYear'] <= LAST]
            for f in vs: f['properties']['ToYear'] = min(LAST, f['properties']['ToYear'])
        if vs: todo.append((n, sorted(vs, key=lambda f: f['properties']['FromYear'])))
    todo.sort(key=lambda j: -len(j[1])); os.makedirs(OUT, exist_ok=True); gone = []; count = 0
    only = os.environ.get('ONLY'); todo = [j for j in todo if not only or j[0] in only.split('|')]
    start()
    with mp.get_context('fork').Pool(4) as pool:
        for name, out, g in pool.imap_unordered(one, todo, 4):
            gone += g
            if not out: continue
            count += len(out); slug = re.sub(r'[^a-z0-9]+', '-', __import__('unicodedata').normalize('NFD', name).encode('ascii', 'ignore').decode().lower()).strip('-')
            json.dump({'type': 'FeatureCollection', 'name': name, 'features': out}, open(f'{OUT}/{slug}.json', 'w'))
    print(len(todo), 'realms,', count, 'versions'); print('left out:', *gone, sep='\n  ')
