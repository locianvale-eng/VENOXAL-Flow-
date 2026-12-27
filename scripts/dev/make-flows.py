"""public/maps/flows.webp: wind and sea currents of an average year, 1 degree, 13 pictures of 360 x 160 below each other (80 N to 80 S,
first column 180 W): wind 10 m above the ground in January to December, then the surface currents of a whole year.
Red = eastwards, green = northwards, 128 = none; wind 1 step = 0.15 m/s, current 1 step = 0.012 m/s; blue = 255 where there is a value.
Wind: NCEP/NCAR Reanalysis monthly long term means, NOAA PSL (https://psl.noaa.gov). Currents: OSCAR, mean of 2012, Earth & Space
Research / NASA through NOAA CoastWatch ERDDAP ("may be used and redistributed for free").
usage: <python with rasterio> make-flows.py uwnd.10m.mon.ltm.nc vwnd.10m.mon.ltm.nc oscar.nc out.webp"""
import math, sys
import numpy as np, rasterio
from PIL import Image
LON, LAT = -179.5 + np.arange(360), 79.5 - np.arange(160)


def read(f, name):
    with rasterio.open(f'netcdf:"{f}":{name}') as s: return s.read(masked=True).astype(np.float64).filled(np.nan) * (s.scales[0] or 1) + (s.offsets[0] or 0), s.bounds


def at(a, lons, lats):
    """a [lat (north first), lon (even steps from lons[0])] at the cells of the picture"""
    x = ((LON - lons[0]) % 360) / (lons[1] - lons[0]); y = np.interp(-LAT, -lats, np.arange(len(lats))); i = np.floor(x).astype(int); j = np.minimum(np.floor(y).astype(int), len(lats) - 2); fx = (x - i)[None]; fy = (y - j)[:, None]; W = a.shape[1]
    return (a[j][:, i % W] * (1 - fx) + a[j][:, (i + 1) % W] * fx) * (1 - fy) + (a[j + 1][:, i % W] * (1 - fx) + a[j + 1][:, (i + 1) % W] * fx) * fy


def pic(u, v, step):
    ok = np.isfinite(u) & np.isfinite(v); f = lambda a: np.where(ok, np.clip(np.round(np.nan_to_num(a) / step + 128), 0, 255), 128).astype(np.uint8); return np.dstack([f(u), f(v), np.where(ok, 255, 0).astype(np.uint8)])


u, b = read(sys.argv[1], 'uwnd'); v, _ = read(sys.argv[2], 'vwnd'); n = u.shape[1]   # Gaussian latitudes of the T62 grid
g = np.degrees(np.arcsin(np.polynomial.legendre.leggauss(n)[0]))[::-1]; lon = np.arange(u.shape[2]) * 360 / u.shape[2]; print('wind', u.shape, b, np.nanmax(np.abs(u)))
out = [pic(at(u[m], lon, g), at(v[m], lon, g), .15) for m in range(12)]
u, b = read(sys.argv[3], 'u'); v, _ = read(sys.argv[3], 'v'); print('current', u.shape, b)
with np.errstate(all='ignore'): u, v = np.nanmean(np.where(np.abs(u) < 9, u, np.nan), 0), np.nanmean(np.where(np.abs(v) < 9, v, np.nan), 0)
land = (u == 0) & (v == 0); u[land] = v[land] = np.nan   # OSCAR writes 0 on land
if b.top < b.bottom: u, v = u[::-1], v[::-1]
W = 360; u, v = u[:, :W], v[:, :W]; out.append(pic(at(u, 20 + np.arange(W, dtype=float), np.linspace(80, -80, u.shape[0])), at(v, 20 + np.arange(W, dtype=float), np.linspace(80, -80, v.shape[0])), .012))
a = np.vstack(out); Image.fromarray(a).save(sys.argv[4], lossless=True, quality=100, method=6); Image.fromarray(a).save('/tmp/flows.png')
cell = lambda m, lo, la, k: [round((int(x) - 128) * k, 2) for x in a[m * 160 + int(80 - la), int(lo + 180)][:2]]
print('Arabian Sea wind: January', cell(0, 65, 12, .15), 'July', cell(6, 65, 12, .15), '| westerlies 50 S', cell(6, 80, -50, .15), '| Gulf Stream', cell(12, -73, 36, .012), '| Agulhas', cell(12, 31.5, -31.5, .012))
