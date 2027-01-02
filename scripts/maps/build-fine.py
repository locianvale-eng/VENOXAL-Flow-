#!/usr/bin/env python3
"""The sharper Earth and the real Milky Way of `"earth": "fine"` (mapGround.ts, tunnel.py):

  python3 scripts/maps/build-fine.py <october.jpg> <milkyway.exr> public/maps      # needs numpy, pillow, OpenEXR

satellite-fine.webp   8192 x 4096, NASA Blue Marble Next Generation, October 2004: the month and colours of satellite.webp, twice as sharp.
                      https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/october/world.topo.200410.3x21600x10800.jpg
                      Sea painted over with the nearest land colour (build-raster.py does the same), lakes in deep blue: in the photo they are black.
milkyway.webp         2048 x 1024, galactic longitude and latitude, no stars (the app draws sharp ones).
                      NASA/Goddard Space Flight Center Scientific Visualization Studio, Deep Star Maps 2020. Gaia DR2: ESA/Gaia/DPAC.
                      https://svs.gsfc.nasa.gov/4851 (milkyway_2020_4k_gal.exr)
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter
import OpenEXR
from raster_tools import erode, fill
Image.MAX_IMAGE_PIXELS = None
PHOTO, SKY, OUT = sys.argv[1:4]; W, H = 8192, 4096
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../blender'))
from landmask import land_mask

rgb = np.asarray(Image.open(PHOTO).convert('RGB').resize((W, H), Image.LANCZOS))
land = land_mask(os.path.join(OUT, 'world-hd.json'), W, H)[::-1] > .5
r, g, b = (rgb[..., i].astype(int) for i in range(3)); dark = rgb.max(-1); water = land & ((dark < 20) | ((b > r + 6) & (b > g + 2) & (dark < 60)))
lakes = Image.fromarray((water * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))      # single dark dots are shadows of mountains
soft = np.asarray(lakes.filter(ImageFilter.GaussianBlur(1)), np.float32)[..., None] / 255
rgb = np.clip(rgb * (1 - soft) + np.array([9, 40, 62], np.float32) * soft, 0, 255).astype(np.uint8)
fill(rgb, erode(land, 2)).save(f'{OUT}/satellite-fine.webp', quality=82, method=6)

sky = np.asarray(OpenEXR.File(SKY).channels()['RGB'].pixels, np.float32); h, w = sky.shape[:2]
sky = sky.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3)); sky = np.clip(sky - np.percentile(sky, 20, (0, 1)), 0, None); sky /= np.percentile(sky.max(-1), 99.7)
Image.fromarray((np.clip(sky, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)).save(f'{OUT}/milkyway.webp', quality=80, method=6)
