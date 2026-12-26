"""Lädt CC0-Modelle von Poly Haven: python fetch.py <modell> …

Die Netze kommen als glTF (Texturen 1k), dazu Farbe, Normale und Deckung in 2k,
weil die Deckung im glTF fehlt. Ablage unter $YARD_CACHE/<modell>/.
"""
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CACHE = Path(os.environ.get("YARD_CACHE", "/tmp/karlshuld-yard"))
MAPS = ("diff", "nor_gl", "alpha")


def get(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "village-game"})
    return urllib.request.urlopen(request, timeout=300).read()


def save(path: Path, entry: dict) -> None:
    if path.exists() and path.stat().st_size == entry["size"]:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(get(entry["url"]))


def fetch(asset: str) -> str:
    listing = json.loads(get(f"https://api.polyhaven.com/files/{asset}"))
    base = CACHE / asset
    gltf = listing["gltf"]["1k"]["gltf"]
    save(base / f"{asset}.gltf", gltf)
    for name, entry in gltf["include"].items():
        save(base / name, entry)
    for name, sizes in listing.items():
        if not any(part in name.lower() for part in MAPS):
            continue
        entry = sizes.get("2k") or sizes["1k"]
        kind = "png" if "alpha" in name.lower() and "png" in entry else "jpg" if "jpg" in entry else "png"
        save(base / "maps" / f"{name.lower()}.{kind}", entry[kind])
    return asset


if __name__ == "__main__":
    with ThreadPoolExecutor(6) as pool:
        for done in pool.map(fetch, sys.argv[1:]):
            print(done)
