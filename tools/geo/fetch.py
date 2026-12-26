"""Download the raw geodata for Karlshuld into data/raw.

Resumable: a file with an .ok marker is not fetched again. Official metalink files are SHA-256 checked.
Usage: fetch.py RAW_DIR [set ...]   sets: dgm1 lod2 dop20 dom20 laser trees landuse cir parcels overture
"""
import hashlib, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree as ET

AGS = "09185139"
BASE = "https://geodaten.bayern.de/odd/a"
SETS = {
    "dgm1": f"{BASE}/dgm/dgm1/meta/metalink/{AGS}.meta4",
    "lod2": f"{BASE}/lod2/citygml/meta/metalink/{AGS}.meta4",
    "dop20": f"{BASE}/dop20/meta/metalink/{AGS}.meta4",
    "dom20": f"{BASE}/dom20/meta/DOM/metalink/{AGS}.meta4",
    "laser": f"{BASE}/laser/meta/metalink/{AGS}.meta4",
}
TREES = "https://geodaten.bayern.de/odd/m/8/baeume3d/data/126010_baeume.gpkg"
LANDUSE = "https://download1.bayernwolke.de/a/tn/lkr/tn_09185.zip"
WMS = "https://geoservices.bayern.de/od/wms"
OVERTURE = "overturemaps-us-west-2/release/2026-12-16.0"
OVERTURE_BBOX = (11.20, 48.64, 11.38, 48.73)
OVERTURE_SETS = {"division": "divisions/division_area", "segment": "transportation/segment",
                 "infrastructure": "base/infrastructure", "water": "base/water",
                 "land_use": "base/land_use", "land": "base/land"}
NS = {"m": "urn:ietf:params:xml:ns:metalink"}


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while b := f.read(1 << 20):
            h.update(b)
    return h.hexdigest()


def get(url, dst, digest=None):
    ok = dst.with_name(dst.name + ".ok")
    if dst.exists() and ok.exists():
        return
    for attempt in range(6):
        r = subprocess.run(["curl", "-sSfL", "-C", "-", "--retry", "3", "-o", str(dst), url], capture_output=True, text=True)
        if r.returncode == 0 or r.returncode == 33:
            if digest is None or sha(dst) == digest:
                ok.touch()
                return
            dst.unlink()
        time.sleep(2 ** attempt)
    raise RuntimeError(f"{url}: {r.stderr.strip() or 'checksum mismatch'}")


def get_map(service, layer, km, dst):
    """One 1 km WMS tile at 0.2 m per pixel, stored as a single band GeoTIFF."""
    ok = dst.with_name(dst.name + ".ok")
    if ok.exists():
        return
    import cv2, numpy as np, rasterio
    e, n = (int(v) * 1000 for v in km.split("_"))
    url = (f"{WMS}/{service}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&SRS=EPSG:25832&BBOX={e},{n},{e+1000},{n+1000}"
           f"&WIDTH=5000&HEIGHT=5000&FORMAT=image/png&STYLES=&LAYERS={layer}" + ("&TRANSPARENT=TRUE" if "umr" in layer else ""))
    for attempt in range(6):
        r = subprocess.run(["curl", "-sSf", "--max-time", "180", url], capture_output=True)
        img = cv2.imdecode(np.frombuffer(r.stdout, np.uint8), cv2.IMREAD_UNCHANGED) if r.stdout else None
        if img is not None and img.shape[:2] == (5000, 5000):
            # Infrared: near infrared sits in the red channel. Parcels: lines are the opaque black pixels.
            band = img[..., 2] if "cir" in layer else ((img[..., 3] > 127) & (img[..., 0] < 128)).astype("u1")
            with rasterio.open(dst, "w", driver="GTiff", width=5000, height=5000, count=1, dtype="uint8", crs="EPSG:25832",
                               transform=rasterio.transform.from_origin(e, n + 1000, .2, .2), compress="deflate",
                               predictor=2, tiled=True) as f:
                f.write(band, 1)
            ok.touch()
            return
        time.sleep(2 ** attempt)
    raise RuntimeError(f"{layer} {km}: {r.stderr.decode()[:200] or r.stdout[:200]}")


def get_overture(raw):
    import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq
    opt = {}
    if os.environ.get("HTTPS_PROXY"):
        opt["proxy_options"] = os.environ["HTTPS_PROXY"]
    if os.environ.get("SSL_CERT_FILE"):
        opt["tls_ca_file_path"] = os.environ["SSL_CERT_FILE"]
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", **opt)
    x0, y0, x1, y1 = OVERTURE_BBOX
    f = lambda k: pc.field("bbox", k)
    (raw / "overture").mkdir(parents=True, exist_ok=True)
    for name, path in OVERTURE_SETS.items():
        dst = raw / "overture" / f"{name}.parquet"
        if dst.exists():
            continue
        theme, typ = path.split("/")
        d = ds.dataset(f"{OVERTURE}/theme={theme}/type={typ}/", filesystem=s3, format="parquet")
        t = d.to_table(filter=(f("xmin") < x1) & (f("xmax") > x0) & (f("ymin") < y1) & (f("ymax") > y0))
        pq.write_table(t, dst.with_suffix(".part"))
        dst.with_suffix(".part").rename(dst)
        print(f"  overture {name}: {t.num_rows}", flush=True)


def main(raw, only=None):
    raw = Path(raw)
    jobs = []
    for name, link in SETS.items():
        if only and name not in only:
            continue
        d = raw / name
        d.mkdir(parents=True, exist_ok=True)
        meta = d / "list.meta4"
        get(link, meta)
        for f in ET.parse(meta).getroot().findall("m:file", NS):
            n = f.get("name")
            if not re.fullmatch(r"[\w.-]+", n):
                raise ValueError(f"unexpected file name {n!r}")
            jobs.append((f.find("m:url", NS).text, d / n, f.find("m:hash", NS).text))
    if not only or "trees" in only:
        (raw / "trees").mkdir(parents=True, exist_ok=True)
        jobs.append((TREES, raw / "trees" / "baeume.gpkg", None))
    if not only or "landuse" in only:
        (raw / "landuse").mkdir(parents=True, exist_ok=True)
        jobs.append((LANDUSE, raw / "landuse" / "landuse.zip", None))
    run(get, jobs, "files")
    kms = sorted(p.name[2:10] for p in (raw / "dop20").glob("32*.tif"))
    maps = []
    for name, service, layer in (("cir", "dop/v1/dop20", "by_dop20cir"),
                                 ("parcels", "alkis/v1/parzellarkarte", "by_alkis_parzellarkarte_umr_schwarz")):
        if not only or name in only:
            (raw / name).mkdir(parents=True, exist_ok=True)
            maps += [(service, layer, k, raw / name / f"{k}.tif") for k in kms]
    run(get_map, maps, "map tiles")
    if not only or "overture" in only:
        get_overture(raw)


def run(fn, jobs, what):
    print(f"{len(jobs)} {what}", flush=True)
    with ThreadPoolExecutor(6) as ex:
        for i, _ in enumerate(ex.map(lambda j: fn(*j), jobs), 1):
            if i % 20 == 0 or i == len(jobs):
                print(f"  {i}/{len(jobs)}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], set(sys.argv[2:]) or None)
