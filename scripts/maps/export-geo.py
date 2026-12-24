#!/usr/bin/env python3
"""Step 1 of the ready-made map pack (see build.sh): Natural Earth shapefiles -> GeoJSON.

  python3 scripts/maps/export-geo.py <natural-earth-dir> <out-dir>

Borders use Natural Earth's own "India point of view" file (ne_10m_admin_0_countries_ind), so India is drawn as on
its official maps: all of Jammu & Kashmir, Ladakh (with Gilgit-Baltistan and Aksai Chin) and Arunachal Pradesh.
Needs: pip install shapely pyshp. Data: naturalearthdata.com, public domain.
"""
import json, os, sys, warnings
import shapefile
from shapely.geometry import shape, mapping, Point
from shapely.ops import unary_union
from shapely.strtree import STRtree

warnings.filterwarnings('ignore')
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(f'{OUT}/admin1', exist_ok=True)

def rows(name):
    r = shapefile.Reader(f'{SRC}/{name}/{name}.shp', encoding='utf8')
    for sr in r.iterShapeRecords():
        yield sr.record.as_dict(), sr.shape
def geom(s):
    g = shape(s.__geo_interface__)
    return g if g.is_valid else g.buffer(0)
def polys(g):
    if g.geom_type == 'Polygon': return [g]
    return [p for p in getattr(g, 'geoms', []) for p in polys(p)]
def clean(g):
    ps = polys(g)
    return ps[0] if len(ps) == 1 else type(unary_union(ps[:1]).union(Point(500, 500).buffer(1)))(ps)
def write(path, feats):
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(path, 'w'), ensure_ascii=False)
def feat(g, fid=None, **props):
    f = {'type': 'Feature', 'properties': props, 'geometry': mapping(g)}
    if fid is not None: f['id'] = fid
    return f

# ---- countries (India point of view) ----
countries, by_a2 = [], {}
for rec, shp in rows('ne_10m_admin_0_countries_ind'):
    g = geom(shp)
    n3, a2 = rec['ISO_N3_EH'], rec['ISO_A2_EH']
    by_a2[a2] = by_a2[a2].union(g) if a2 in by_a2 and a2 != '-99' else g
    countries.append((rec, g, n3, a2))
write(f'{OUT}/countries.json', [feat(g, n3 if n3 != '-99' else None, name=rec['NAME'], a2=a2 if a2 != '-99' else '') for rec, g, n3, a2 in countries])
india = by_a2['IN']
print('countries', len(countries), 'India bounds', [round(v, 2) for v in india.bounds])

# ---- states / provinces, one file per country ----
adm = {}
extra_jk, extra_la = [], []
for rec, shp in rows('ne_10m_admin_1_states_provinces'):
    g = geom(shp); a2, name = rec['iso_a2'], rec['name']
    if not name: continue
    if name == 'Azad Kashmir': extra_jk.append(g); continue
    if name == 'Northern Areas' or rec['adm0_a3'] == 'KAS': extra_la.append(g); continue
    if a2 in ('-1', '-99', '', None): continue
    adm.setdefault(a2, []).append([name, rec['iso_3166_2'], rec['name_local'] or '', g])
ind = {s[0]: s for s in adm['IN']}
ind['Jammu and Kashmir'][3] = unary_union([ind['Jammu and Kashmir'][3], *extra_jk])
ind['Ladakh'][3] = unary_union([ind['Ladakh'][3], *extra_la]).difference(ind['Jammu and Kashmir'][3])
ind['Andaman and Nicobar'][0] = 'Andaman and Nicobar Islands'
# whatever the state file misses inside the official border (Aksai Chin, slivers) goes to the state it touches most
rest = india.difference(unary_union([s[3] for s in adm['IN']]).buffer(1e-7))
for p in polys(rest):
    if p.area < 1e-7: continue
    if p.representative_point().x > 77 and p.representative_point().y > 33.5: best = ind['Ladakh']
    else: best = max(adm['IN'], key=lambda s: s[3].buffer(0.01).intersection(p.buffer(0.01)).area - s[3].distance(p))
    if p.area > 0.05: print('  official-border piece', round(p.area, 2), 'sq deg ->', best[0])
    best[3] = unary_union([best[3].buffer(1e-7), p])
for s in adm['IN']: s[3] = s[3].intersection(india)
for a2 in ('PK', 'CN', 'NP', 'BT', 'MM', 'BD'):
    for s in adm[a2]: s[3] = s[3].difference(india)
index = {}
for a2, st in sorted(adm.items()):
    st = [s for s in st if not s[3].is_empty and polys(s[3])]
    if len(st) < 2: continue
    write(f'{OUT}/admin1/{a2}.json', [feat(clean(s[3]), name=s[0], code=s[1], local=s[2]) for s in st])
    index[a2] = [s[0] for s in st]
json.dump(index, open(f'{OUT}/admin1-index.json', 'w'), ensure_ascii=False)
print('admin1 countries', len(index), 'India states', len(index['IN']))

# ---- cities ----
geoms = [g for _, g, _, a2 in countries if a2 != '-99']; codes = [a2 for *_, a2 in countries if a2 != '-99']
tree = STRtree(geoms); cities = []
for rec, shp in rows('ne_10m_populated_places'):
    lon, lat = shp.points[0]; pt = Point(lon, lat)
    hit = [codes[i] for i in tree.query(pt) if geoms[i].contains(pt)]
    a2 = hit[0] if hit else rec['ISO_A2']
    cities.append([rec['NAME'], round(lon, 3), round(lat, 3), a2, max(0, int(rec['POP_MAX'] or 0)), 1 if str(rec['FEATURECLA']).startswith('Admin-0 capital') else 0, rec['NAMEASCII'] if rec['NAMEASCII'] != rec['NAME'] else '', rec['NAMEALT'] or '', rec['ADM1NAME'] or ''])
cities.sort(key=lambda c: -c[4])
json.dump(cities, open(f'{OUT}/cities.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('cities', len(cities))

# ---- lakes and rivers (big ones) ----
write(f'{OUT}/lakes.json', [feat(geom(s), name=r['name'] or '') for r, s in rows('ne_10m_lakes') if (r['scalerank'] or 0) <= 4])
write(f'{OUT}/rivers.json', [feat(shape(s.__geo_interface__), name=r['name'] or '', rank=int(r['scalerank'])) for r, s in rows('ne_10m_rivers_lake_centerlines') if (r['scalerank'] or 0) <= 5 and s.shapeType != 0])
