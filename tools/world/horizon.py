"""Hügel und Wälder am Horizont: python tools/world/horizon.py ORDNER

Schaut von der Ortsmitte in alle Richtungen über das Höhenmodell Copernicus GLO-30, das Bäume mitmisst, und merkt
sich je Richtung in zwei Entfernungsbändern den Punkt, der am höchsten über den Horizont ragt. Schreibt
public/far/horizon.bin, gelesen von src/sky/horizon.ts. Braucht numpy, scipy und rasterio.

ORDNER enthält N48_00_E010.tif und N48_00_E011.tif aus dem offenen Speicher copernicus-dem-30m:
https://copernicus-dem-30m.s3.amazonaws.com/NAME/NAME.tif mit NAME = Copernicus_DSM_COG_10_N48_00_E010_00_DEM
"""
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/far/horizon.bin'
BANDS = ((5000, 9000), (9000, 33000))
DIRECTIONS = 1440
CELL = 30
EYE = 2
# Lichtstrahlen krümmen sich mit der Erde, sie wirkt dadurch etwa ein Siebtel größer.
EARTH = 6371000 * 1.16
# So weit ragen Bäume über ihre Umgebung.
WOODED = 8

origin = json.loads((ROOT / 'public/world/index.json').read_text())['origin']
reach = BANDS[-1][1] + 200
size = 2 * reach // CELL
heights = np.full((size, size), np.nan, np.float32)
target = from_origin(origin['e'] - reach, origin['n'] + reach, CELL, CELL)
for name in ('N48_00_E010', 'N48_00_E011'):
    with rasterio.open(Path(sys.argv[1]) / f'{name}.tif') as source:
        part = np.full_like(heights, np.nan)
        reproject(rasterio.band(source, 1), part, dst_transform=target, dst_crs='EPSG:25832', dst_nodata=np.nan, resampling=Resampling.bilinear)
    heights = np.where(np.isnan(heights), part, heights)
heights = np.nan_to_num(heights - origin['h'], nan=0.0)
wood = heights - ndimage.gaussian_filter(ndimage.grey_opening(heights, size=(15, 15)), 3) > WOODED

angle = np.arange(DIRECTIONS) / DIRECTIONS * 2 * np.pi
rows = []
for near, far in BANDS:
    d = np.arange(near, far, CELL / 2, dtype=np.float64)
    # Winkel 0 zeigt nach Osten (x), ein Viertel weiter nach Süden (z).
    x, z = np.outer(np.cos(angle), d), np.outer(np.sin(angle), d)
    at = [(z + reach) / CELL - 0.5, (x + reach) / CELL - 0.5]
    h = ndimage.map_coordinates(heights, at, order=1) - d ** 2 / (2 * EARTH)
    best = np.argmax((h - EYE) / d, axis=1)
    pick = np.arange(DIRECTIONS)
    is_wood = ndimage.map_coordinates(wood.astype(np.float32), at, order=1)[pick, best]
    rows.append(np.stack([d[best] / 10, h[pick, best] * 10, is_wood * 100], axis=1))
    slope = np.degrees((h[pick, best] - EYE) / d[best])
    print(f'{near / 1000:.0f} bis {far / 1000:.0f} km: {slope.min():.2f} bis {slope.max():.2f} Grad, Wald {is_wood.mean():.0%}')
OUT.write_bytes(np.round(np.stack(rows)).astype('<i2').tobytes())
print(f'{OUT.relative_to(ROOT)}: {OUT.stat().st_size} Bytes')
