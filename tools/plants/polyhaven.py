"""Lädt CC0-Dateien von Poly Haven in einen Zwischenspeicher."""
import json
import os
import urllib.request
from pathlib import Path

CACHE = Path(os.environ.get("PLANTS_CACHE", "/tmp/karlshuld-plants"))


def fetch(url: str, name: str) -> Path:
    path = CACHE / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(url, headers={"User-Agent": "village-game"})
        data = urllib.request.urlopen(request, timeout=180).read()
        part = path.with_suffix(path.suffix + ".part")
        part.write_bytes(data)
        part.rename(path)
    return path


def files(asset: str) -> dict:
    return json.loads(fetch(f"https://api.polyhaven.com/files/{asset}", f"{asset}/files.json").read_text())


def texture_map(asset: str, kind: str, size: str = "2k") -> Path:
    """kind: diff, nor_gl, rough, disp, ao"""
    names = {"diff": ("Diffuse", "diffuse", "Color", "col"), "nor_gl": ("nor_gl",), "rough": ("Rough", "rough"),
             "disp": ("Displacement", "disp"), "ao": ("AO", "ao")}[kind]
    listing = files(asset)
    key = next(k for k in listing if any(k == n or k.startswith(n) for n in names))
    entry = listing[key][size]
    url = (entry.get("jpg") or entry["png"])["url"]
    return fetch(url, f"{asset}/{size}/{url.rsplit('/', 1)[-1]}")


def model_texture(asset: str, contains: str, size: str = "2k") -> Path:
    include = files(asset)["blend"][size]["blend"]["include"]
    name = next(n for n in include if contains in n)
    return fetch(include[name]["url"], f"{asset}/{size}/{name.rsplit('/', 1)[-1]}")
