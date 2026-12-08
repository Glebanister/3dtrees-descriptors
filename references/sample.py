#!/usr/bin/env python3
"""Sample world reference maps in Earth Engine (3DT-3421).

Two tables, both small, written under data/references/<run>/:

* `world.csv`: the world forest sample. Points uniform on the sphere (so area-weighted),
  kept where Hansen tree cover 2000 >= 30 %, until --world points are forest.
* `footprints.csv`: the same maps reduced over each located Dataset's footprint
  (mean for continuous maps, mode for categorical ones, p95 for canopy height).

Nothing is downloaded to geos; only these tables leave Earth Engine.

Resumable: every finished chunk is appended to `*.parts.jsonl` in the run folder, so a
rerun with the same arguments skips what is done. Each request has a deadline and is
retried, so one hung Earth Engine call cannot stall the run.

    .venv/bin/python references/sample.py --project <ee-project> \
        --footprints data/references/footprints.geojson --out data/references/run-1
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import json
import math
import random
import sys
import threading
import time
from pathlib import Path

import socket

import ee

# Some networks publish IPv6 routes to Google that never answer; the EE client tries
# them first and hangs. Try IPv4 addresses first.
_getaddrinfo = socket.getaddrinfo
socket.getaddrinfo = lambda *a, **k: sorted(_getaddrinfo(*a, **k), key=lambda r: r[0] != socket.AF_INET)

# Every map we read, with the EE asset id. Versions go into the snapshot manifest.
HANSEN = "UMD/hansen/global_forest_change_2025_v1_13"
RESOLVE = "RESOLVE/ECOREGIONS/2017"
ETH = "users/nlang/ETH_GlobalCanopyHeight_2020_10m_v1"
GAUL = "FAO/GAUL/2015/level0"
LSIB = "USDOS/LSIB_SIMPLE/2017"
WORLDCLIM = "WORLDCLIM/V1/BIO"
DEM = "COPERNICUS/DEM/GLO30_2024_1"
CROWTHER = None  # set with --crowther <asset id>; not in the public EE catalogue

FOREST_MIN_COVER = 30
CATEGORICAL = ("eco_id", "biome_num", "country_code", "region_code")


def ints_from(fc: ee.FeatureCollection, prop: str) -> ee.Image:
    """Paint an integer property of polygons into a single-band image."""
    return ee.Image().int32().paint(fc, prop).rename(prop)


def build_stack(crowther: str | None) -> tuple[ee.Image, dict]:
    hansen = ee.Image(HANSEN)
    eco = ee.FeatureCollection(RESOLVE)
    gaul = ee.FeatureCollection(GAUL)
    lsib = ee.FeatureCollection(LSIB)
    dem_ic = ee.ImageCollection(DEM).select("DEM")
    dem = dem_ic.mosaic().setDefaultProjection(dem_ic.first().projection())
    bio = ee.Image(WORLDCLIM)

    # LSIB regions are strings; number them so they paint into an image.
    regions = lsib.aggregate_array("wld_rgn").distinct().sort()
    lsib = lsib.map(lambda f: f.set("region_code", regions.indexOf(f.get("wld_rgn"))))

    bands = [
        hansen.select("treecover2000").rename("tree_cover"),
        ints_from(eco, "ECO_ID").rename("eco_id"),
        ints_from(eco, "BIOME_NUM").rename("biome_num"),
        ints_from(gaul, "ADM0_CODE").rename("country_code"),
        ints_from(lsib, "region_code").rename("region_code"),
        ee.Image(ETH).select(0).rename("canopy_height"),
        bio.select("bio01").divide(10).rename("temp_mean_c"),
        bio.select("bio12").rename("precip_mm"),
        dem.rename("elevation_m"),
        ee.Terrain.slope(dem).rename("slope_deg"),
    ]
    if crowther:
        bands.append(ee.Image(crowther).select(0).rename("stem_density_ha"))
    stack = ee.Image.cat(bands)

    lookups = {
        "eco": eco.reduceColumns(ee.Reducer.toList(3), ["ECO_ID", "ECO_NAME", "BIOME_NAME"]),
        "country": gaul.reduceColumns(ee.Reducer.toList(2), ["ADM0_CODE", "ADM0_NAME"]),
        "region": regions,
    }
    return stack, lookups


def sphere_points(n: int, rng: random.Random) -> list[list[float]]:
    """Uniform on the sphere between 60 S and 84 N (no forest outside)."""
    lo, hi = math.sin(math.radians(-60)), math.sin(math.radians(84))
    return [[rng.uniform(-180, 180), math.degrees(math.asin(rng.uniform(lo, hi)))] for _ in range(n)]


def features_of(fc: ee.FeatureCollection) -> list[dict]:
    out, token = [], None
    while True:
        res = ee.data.computeFeatures({"expression": fc, "pageToken": token} if token else {"expression": fc})
        out += [{**f["properties"], **({"lon": f["geometry"]["coordinates"][0], "lat": f["geometry"]["coordinates"][1]}
                if f.get("geometry", {}) and f["geometry"].get("type") == "Point" else {})}
                for f in res.get("features", [])]
        token = res.get("nextPageToken")
        if not token:
            return out


def retry(fn, *args, tries: int = 4):
    for i in range(tries):
        try:
            return fn(*args)
        except Exception as e:  # EE raises plain EEException / HttpError / timeouts
            if i == tries - 1:
                raise
            print(f"retry {i + 1} after {type(e).__name__}: {str(e)[:160]}", file=sys.stderr)
            time.sleep(5 * (i + 1))


def load_parts(path: Path) -> dict[int, list[dict]]:
    done: dict[int, list[dict]] = {}
    if path.exists():
        for line in path.read_text().splitlines():
            if line.strip():
                rec = json.loads(line)
                done[rec["part"]] = rec["rows"]
    return done


def append_part(path: Path, part: int, rows: list[dict], lock: threading.Lock) -> None:
    with lock, path.open("a") as f:
        f.write(json.dumps({"part": part, "rows": rows}) + "\n")


def world_batch(stack: ee.Image, coords: list[list[float]]) -> list[dict]:
    pts = ee.FeatureCollection([ee.Feature(ee.Geometry.Point(c)) for c in coords])
    forest = stack.select("tree_cover").gte(FOREST_MIN_COVER)
    return features_of(stack.updateMask(forest).sampleRegions(pts, scale=30, geometries=True, tileScale=4))


def sample_world(stack: ee.Image, target: int, batch: int, seed: int, workers: int, parts: Path) -> list[dict]:
    """Batch k always draws the same points (seeded by k), so a resumed run is identical."""
    done = load_parts(parts)
    lock = threading.Lock()
    rows = [r for k in sorted(done) for r in done[k]]

    def run(k: int) -> None:
        got = retry(world_batch, stack, sphere_points(batch, random.Random(seed * 1_000_003 + k)))
        append_part(parts, k, got, lock)
        done[k] = got

    # A rolling pool: a new batch starts as soon as one finishes, so one slow request
    # never holds the others up.
    have = lambda: sum(len(v) for v in done.values())
    nxt = iter(k for k in range(10**9) if k not in done)
    with cf.ThreadPoolExecutor(workers) as pool:
        running = {pool.submit(run, next(nxt)) for _ in range(workers)} if have() < target else set()
        while running:
            finished, running = cf.wait(running, return_when=cf.FIRST_COMPLETED)
            for f in finished:
                f.result()
            print(f"world: {have()} forest of {len(done) * batch} drawn", file=sys.stderr, flush=True)
            if have() < target:
                running |= {pool.submit(run, next(nxt)) for _ in finished}
    rows = [r for k in sorted(done) for r in done[k]]
    return rows[:target]


def footprint_chunk(stack: ee.Image, cont: list[str], feats: list[dict]) -> list[dict]:
    fc = ee.FeatureCollection([ee.Feature(ee.Geometry(f["geometry"], geodesic=False), {"id": f["properties"]["id"]})
                               for f in feats])
    cont_img = stack.select(cont).reduceRegions(fc, ee.Reducer.mean(), scale=30, tileScale=4)
    cat_img = stack.select(list(CATEGORICAL)).reduceRegions(fc, ee.Reducer.mode(), scale=30, tileScale=4)
    ch = stack.select("canopy_height").reduceRegions(
        fc, ee.Reducer.percentile([95]).combine(ee.Reducer.mean(), sharedInputs=True), scale=10, tileScale=4)
    merged: dict = {}
    for part in (cont_img, cat_img, ch):
        for r in features_of(part):
            if part is ch:
                r = {"id": r["id"], "canopy_height_p95": r.get("p95"), "canopy_height_mean": r.get("mean")}
            merged.setdefault(r["id"], {}).update(r)
    return list(merged.values())


def sample_footprints(stack: ee.Image, geojson: dict, chunk: int, workers: int, parts: Path) -> list[dict]:
    feats = geojson["features"]
    cont = [b for b in stack.bandNames().getInfo() if b not in CATEGORICAL and b != "canopy_height"]
    done = load_parts(parts)
    lock = threading.Lock()
    todo = [k for k in range(math.ceil(len(feats) / chunk)) if k not in done]

    def run(k: int) -> None:
        got = retry(footprint_chunk, stack, cont, feats[k * chunk:(k + 1) * chunk])
        append_part(parts, k, got, lock)
        done[k] = got
        print(f"footprints: {sum(len(v) for v in done.values())} of {len(feats)}", file=sys.stderr, flush=True)

    with cf.ThreadPoolExecutor(workers) as pool:
        list(pool.map(run, todo))
    return [r for k in sorted(done) for r in done[k]]


def write_csv(path: Path, rows: list[dict]) -> None:
    keys = sorted({k for r in rows for k in r})
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, keys)
        w.writeheader()
        w.writerows(rows)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--project", required=True, help="Earth Engine Cloud project")
    ap.add_argument("--footprints", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--world", type=int, default=100_000)
    ap.add_argument("--batch", type=int, default=5_000)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--seed", type=int, default=3421)
    ap.add_argument("--crowther", help="EE asset id of the Crowther 2015 tree density map")
    ap.add_argument("--chunk", type=int, default=50, help="footprints per request")
    ap.add_argument("--deadline", type=int, default=300, help="seconds per Earth Engine request")
    ap.add_argument("--skip-world", action="store_true")
    args = ap.parse_args()

    ee.Initialize(project=args.project, opt_url="https://earthengine-highvolume.googleapis.com")
    ee.data.setDeadline(args.deadline * 1000)
    # The deadline is server-side; a dropped connection otherwise blocks a worker forever.
    socket.setdefaulttimeout(args.deadline + 60)
    args.out.mkdir(parents=True, exist_ok=True)
    stack, lookups = build_stack(args.crowther)

    (args.out / "lookups.json").write_text(json.dumps({k: v.getInfo() for k, v in lookups.items()}))
    write_csv(args.out / "footprints.csv", sample_footprints(
        stack, json.loads(args.footprints.read_text()), args.chunk, args.workers, args.out / "footprints.parts.jsonl"))
    if not args.skip_world:
        write_csv(args.out / "world.csv", sample_world(
            stack, args.world, args.batch, args.seed, args.workers, args.out / "world.parts.jsonl"))
    (args.out / "sources.json").write_text(json.dumps({
        "hansen": HANSEN, "resolve": RESOLVE, "eth": ETH, "gaul": GAUL, "lsib": LSIB,
        "worldclim": WORLDCLIM, "dem": DEM, "crowther": args.crowther,
        "forest_min_cover": FOREST_MIN_COVER, "seed": args.seed, "world": args.world,
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
