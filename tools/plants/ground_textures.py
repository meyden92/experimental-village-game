"""Baut die Bodentexturen nach public/ground/.

Je Material entstehen zwei Bilder zu 2048 x 2048:
  <name>_c.webp  Farbe, auf gleiche mittlere Helligkeit gebracht (MEAN, linear). Die Grundfarbe
                 bekommt das Material erst im Spiel, siehe src/ground/materials.ts.
  <name>_n.webp  R, G: Normale (OpenGL), B: Höhe

Aufruf: python3 tools/plants/ground_textures.py [name …]   (braucht pillow, numpy, scipy)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from polyhaven import texture_map

OUT = Path(__file__).resolve().parents[2] / "public" / "ground"
SIZE = 2048
MEAN = 0.3
# name: (Poly-Haven-Name, Anteil der groben Helligkeitsflecken, der bleibt)
MATERIALS = {
    "asphalt": ("asphalt_04", 0.55),
    "asphalt-fine": ("gravel_concrete_02", 0.5),
    "slabs": ("concrete_pavement", 0.6),
    "pavers": ("concrete_pavers_02", 0.7),
    "pavers-bone": ("concrete_pavers", 0.7),
    "gravel": ("rocky_trail", 0.6),
    "gravel-fine": ("gravel_floor_02", 0.6),
    "soil": ("brown_mud_02", 0.6),
    "peat": ("brown_mud_03", 0.6),
    "lawn": ("sparse_grass", 0.6),
    "meadow": ("forrest_ground_01", 0.6),
    "leaves": ("forest_leaves_03", 0.8),
    "cobbles": ("cobblestone_square", 0.8),
    "concrete": ("gravel_concrete", 0.7),
    "limestone": ("stadium_limestone_gravel_floor", 0.6),
    "pebbles": ("floor_pebbles_01", 0.6),
    "slab-grey": ("concrete_floor_02", 0.9),
    "slab-red": ("damaged_concrete_floor_03", 0.9),
    "moss": ("concrete_moss", 0.8),
}


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def load(path, mode="RGB"):
    image = Image.open(path)
    if mode == "L" and image.mode.startswith("I"):
        return np.asarray(image.resize((SIZE, SIZE), Image.LANCZOS), np.float32) / 65535
    return np.asarray(image.convert(mode).resize((SIZE, SIZE), Image.LANCZOS), np.float32) / 255


def save(array, path, quality):
    Image.fromarray((np.clip(array, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=quality, method=6)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (asset, keep) in MATERIALS.items():
        if sys.argv[1:] and name not in sys.argv[1:]:
            continue
        color = to_linear(load(texture_map(asset, "diff")))
        coarse = gaussian_filter(color, (180, 180, 0), mode="wrap")
        mean = color.mean((0, 1))
        color = color / (coarse / mean) ** (1 - keep) / mean * MEAN
        normal = load(texture_map(asset, "nor_gl"))
        height = load(texture_map(asset, "disp"), "L")
        lo, hi = np.percentile(height, [1, 99])
        height = (height - lo) / max(hi - lo, 1e-3)
        save(to_srgb(color), OUT / f"{name}_c.webp", 84)
        save(np.dstack([normal[..., 0], normal[..., 1], height]), OUT / f"{name}_n.webp", 82)
        print(name, asset, mean.round(3))


if __name__ == "__main__":
    main()
