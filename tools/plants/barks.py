"""Rinden für Stämme und Äste nach public/ground/bark/, Farbe auf Mittel 0,3 linear normiert.

Aufruf: python tools/plants/barks.py <Ordner von @dgreenheck/ez-tree>  (MIT)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from leaves import to_linear, to_srgb

SOURCE = Path(sys.argv[1]) / "src/lib/assets/bark"
OUT = Path(__file__).parents[2] / "public/ground/bark"
OUT.mkdir(parents=True, exist_ok=True)
for name in ("oak", "pine", "birch", "willow"):
    color = to_linear(np.asarray(Image.open(SOURCE / f"{name}_color_1k.jpg").convert("RGB")).astype(float) / 255)
    light = color * (0.3 / color.mean())
    Image.fromarray((np.clip(to_srgb(light), 0, 1) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(OUT / f"{name}_c.webp", quality=84, method=6)
    Image.open(SOURCE / f"{name}_normal_1k.jpg").convert("RGB").resize((512, 512), Image.LANCZOS).save(OUT / f"{name}_n.webp", quality=86, method=6)
