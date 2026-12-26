"""public/maps/people.webp: people per 0.1 degree cell of the whole Earth (3600 x 1450, 85 N to 60 S), from GHS-POP R2023A, year 2020.
Source: European Commission, Joint Research Centre, CC BY 4.0 (https://registry.opendata.aws/ghs-pop/), read through the cloud
copy https://data.source.coop/nlebovits/ghsl. One byte per cell: round(14 * ln(1 + people)); lossless.
usage: <python with rasterio> make-people.py out.webp"""
import math, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from PIL import Image
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='3', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', GDAL_NUM_THREADS='1')
URL = '/vsicurl/https://data.source.coop/nlebovits/ghsl/pop-2020/pop-2020-{0}/GHS_POP_E2020_GLOBE_R2023A_54009_100_V1_0_{0}.tif'
K = 32   # 3.2 km


def tile(name):
    try:
        with rasterio.open(URL.format(name)) as s:
            full = s.shape; w, h = full[1] // K, full[0] // K; a = s.read(1, out_shape=(h, w), resampling=rasterio.enums.Resampling.average, masked=True).filled(0).astype(np.float64)
            fx, fy = full[1] / w, full[0] / h; a = np.clip(a, 0, None) * fx * fy; t = s.transform; x = t.c + (np.arange(w) + .5) * fx * t.a; y = t.f + (np.arange(h) + .5) * fy * t.e; X, Y = np.meshgrid(x, y); m = a > 0
            R = 6378137 * math.sqrt(2); th = np.arcsin(np.clip(Y[m] / R, -1, 1)); lat = np.degrees(np.arcsin(np.clip((2 * th + np.sin(2 * th)) / math.pi, -1, 1))); lon = np.degrees(math.pi * X[m] / (2 * R * np.maximum(1e-9, np.cos(th))))   # Mollweide back to degrees
            return lon, lat, a[m]
    except rasterio.errors.RasterioIOError: return None


out = np.zeros((1450, 3600)); names = [f'R{r}_C{c}' for r in range(1, 19) for c in range(1, 37)]; n = 0
with ThreadPoolExecutor(24) as ex:
    for r in ex.map(tile, names):
        if r is None: continue
        n += 1; lon, lat, v = r; ok = np.isfinite(lon) & np.isfinite(lat); i = np.clip(((lon[ok] + 180) * 10).astype(int), 0, 3599); j = ((85 - lat[ok]) * 10).astype(int); k = (j >= 0) & (j < 1450); np.add.at(out, (j[k], i[k]), v[ok][k])
print(n, 'tiles,', round(out.sum() / 1e9, 3), 'billion people'); assert 7.4e9 < out.sum() < 8.3e9
q = np.minimum(255, np.round(14 * np.log1p(out))).astype(np.uint8); back = np.expm1(q / 14.0); print('after rounding', round(back.sum() / 1e9, 3), 'highest cell', int(out.max()))
Image.fromarray(q).convert('RGB').save(sys.argv[1], lossless=True, quality=100, method=6); print(os.path.getsize(sys.argv[1]), 'bytes')
