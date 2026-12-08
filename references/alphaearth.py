#!/usr/bin/env python3
"""AlphaEarth embeddings for our Datasets and the world's forests (3DT-3422).

Uses the shared world forest sample of the reference run (`world.csv`), so AlphaEarth is just
more variables next to the reference maps. Two steps, outputs under data/references/<out>/:

    sample   Earth Engine: the annual 64-d Satellite Embedding at each world point and the mean
             over each footprint, for the Dataset's acquisition year clamped to the years
             AlphaEarth has (2017-2025). World points get years drawn from our Datasets' years,
             so both sides cover the same years. Resumable (*.parts.jsonl).
    analyse  Forest types (k-means on world embeddings), coverage (cosine distance from each
             world point to our nearest Dataset; "area of applicability", Meyer & Pebesma 2021),
             a 2D UMAP projection, and a world coverage raster computed in Earth Engine.

    .venv/bin/python references/alphaearth.py sample --project <ee-project> \
        --run data/references/run-2 --footprints data/references/footprints.geojson \
        --snapshot data/snapshots/current --out data/references/alphaearth-1
    .venv/bin/python references/alphaearth.py analyse --project <ee-project> --out data/references/alphaearth-1
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import json
import random
import socket
import sys
import threading
from pathlib import Path

import ee
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from sample import append_part, features_of, load_parts, retry  # noqa: E402  (also forces IPv4)

ASSET = "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL"
YEARS = (2017, 2025)
BANDS = [f"A{i:02d}" for i in range(64)]
DEFAULT_YEAR = 2021  # Datasets without an acquisition year; the most common year in the Catalog
RASTER_YEAR = 2021
RASTER_DEG = 0.25


def clamp(y) -> int:
    return DEFAULT_YEAR if y is None else min(max(int(y), YEARS[0]), YEARS[1])


def year_image(year) -> ee.Image:
    y = ee.Number(year)
    return (ee.ImageCollection(ASSET).filter(ee.Filter.calendarRange(y, y, "year"))
            .mosaic().select(BANDS))


def embed(feats: list[ee.Feature], scale: int) -> list[dict]:
    """Mean embedding per feature for its own year (property `year`)."""
    fc = ee.FeatureCollection(feats)

    def one(f):
        v = year_image(f.get("year")).reduceRegion(ee.Reducer.mean(), f.geometry(), scale, maxPixels=1e8, tileScale=4)
        return ee.Feature(None, v).set("k", f.get("k"))
    return [{k: r.get(k) for k in ["k", *BANDS]} for r in features_of(fc.map(one))]


def run_parts(chunks: list[list[ee.Feature]], scale: int, workers: int, parts: Path) -> dict[int, list[dict]]:
    done = load_parts(parts)
    lock = threading.Lock()
    todo = [i for i in range(len(chunks)) if i not in done]

    def go(i: int) -> None:
        got = retry(embed, chunks[i], scale)
        append_part(parts, i, got, lock)
        done[i] = got
        print(f"{parts.stem}: {len(done)} of {len(chunks)} chunks", file=sys.stderr, flush=True)
    with cf.ThreadPoolExecutor(workers) as pool:
        list(pool.map(go, todo))
    return done


def to_matrix(done: dict[int, list[dict]], n: int) -> np.ndarray:
    m = np.full((n, 64), np.nan, dtype=np.float32)
    for rows in done.values():
        for r in rows:
            if all(r.get(b) is not None for b in BANDS):
                m[int(r["k"])] = [r[b] for b in BANDS]
    return m


def cmd_sample(args) -> int:
    args.out.mkdir(parents=True, exist_ok=True)
    datasets = {d["id"]: d for d in json.loads((args.snapshot / "datasets.json").read_text())["datasets"]}
    feats = json.loads(args.footprints.read_text())["features"]
    ids = [f["properties"]["id"] for f in feats]
    f_years = [clamp(datasets[i]["values"].get("acquisition_year")) for i in ids]

    world = list(csv.DictReader((args.run / "world.csv").open()))
    rng = random.Random(args.seed)
    w_years = [rng.choice(f_years) for _ in world]

    np.save(args.out / "footprint_ids.npy", np.array(ids))
    np.save(args.out / "footprint_years.npy", np.array(f_years))
    np.save(args.out / "world_years.npy", np.array(w_years))

    f_feats = [ee.Feature(ee.Geometry(f["geometry"], geodesic=False), {"k": k, "year": y})
               for k, (f, y) in enumerate(zip(feats, f_years))]
    f_done = run_parts([f_feats[i:i + args.chunk] for i in range(0, len(f_feats), args.chunk)],
                       10, args.workers, args.out / "footprints.parts.jsonl")
    np.save(args.out / "footprint_emb.npy", to_matrix(f_done, len(f_feats)))

    w_feats = [ee.Feature(ee.Geometry.Point([float(r["lon"]), float(r["lat"])]), {"k": k, "year": y})
               for k, (r, y) in enumerate(zip(world, w_years))]
    w_done = run_parts([w_feats[i:i + args.batch] for i in range(0, len(w_feats), args.batch)],
                       10, args.workers, args.out / "world.parts.jsonl")
    np.save(args.out / "world_emb.npy", to_matrix(w_done, len(w_feats)))

    (args.out / "sources.json").write_text(json.dumps({
        "alphaearth": ASSET, "years": list(YEARS), "default_year": DEFAULT_YEAR, "seed": args.seed,
        "world_run": str(args.run), "world_points": len(world)}, indent=2))
    print(f"footprints: {np.isfinite(np.load(args.out / 'footprint_emb.npy')[:, 0]).sum()} of {len(ids)}; "
          f"world: {np.isfinite(np.load(args.out / 'world_emb.npy')[:, 0]).sum()} of {len(world)}")
    return 0


def unit(m: np.ndarray) -> np.ndarray:
    return m / np.linalg.norm(m, axis=1, keepdims=True)


def nearest(a: np.ndarray, b: np.ndarray, skip_self: bool = False, block: int = 20000):
    """Cosine distance from each row of a to its nearest row of b, and that row's index."""
    dist = np.empty(len(a), dtype=np.float32)
    idx = np.empty(len(a), dtype=np.int64)
    for s in range(0, len(a), block):
        sim = a[s:s + block] @ b.T
        if skip_self:
            np.fill_diagonal(sim[:, s:s + block], -np.inf)
        idx[s:s + block] = sim.argmax(1)
        dist[s:s + block] = 1 - sim.max(1)
    return dist, idx


def coverage_raster(ours: np.ndarray, out: Path, workers: int = 20) -> dict:
    """Distance to our nearest Dataset per RASTER_DEG cell of world forest, computed in EE.

    The forest-masked embedding is averaged from a 2 km base to the cell, re-normalised and
    compared with our Datasets; cells with less than MIN_FOREST forest are left empty. Tiles
    of TILE x TILE cells keep each request within Earth Engine's memory limit.
    """
    import concurrent.futures as cf

    TILE, BASE_M, MIN_FOREST = 40, 2000, 0.1
    tree = ee.Image("UMD/hansen/global_forest_change_2025_v1_13").select("treecover2000").gte(30)
    base = ee.Projection("EPSG:4326").atScale(BASE_M)
    cell = lambda img: img.setDefaultProjection(base).reduceResolution(ee.Reducer.mean(), False, 4096)
    emb = cell(year_image(RASTER_YEAR).updateMask(tree))
    frac = cell(tree.unmask(0).toFloat())
    v = emb.toArray()
    v = v.divide(v.multiply(v).arrayReduce(ee.Reducer.sum(), [0]).sqrt().arrayGet([0]))
    sims = v.toArray(1).arrayTranspose().matrixMultiply(ee.Image(ee.Array(ours.T.tolist())))
    dist = (ee.Image(1).subtract(sims.arrayProject([1]).arrayReduce(ee.Reducer.max(), [0]).arrayGet([0]))
            .updateMask(frac.gte(MIN_FOREST)).rename("distance"))
    w, h = int(360 / RASTER_DEG), int(144 / RASTER_DEG)  # 60 S to 84 N
    grid = np.full((h, w), np.nan, dtype=np.float32)
    parts = out / "raster.parts.jsonl"
    done = load_parts(parts)
    lock = threading.Lock()
    tiles = [(x0, y0) for y0 in range(0, h, TILE) for x0 in range(0, w, TILE)]

    def go(k: int):
        if k not in done:
            x0, y0 = tiles[k]
            tw, th = min(TILE, w - x0), min(TILE, h - y0)
            arr = retry(ee.data.computePixels, {
                "expression": dist, "fileFormat": "NUMPY_NDARRAY",
                "grid": {"dimensions": {"width": tw, "height": th},
                         "affineTransform": {"scaleX": RASTER_DEG, "shearX": 0, "translateX": -180 + x0 * RASTER_DEG,
                                             "shearY": 0, "scaleY": -RASTER_DEG, "translateY": 84 - y0 * RASTER_DEG},
                         "crsCode": "EPSG:4326"}})
            vals = np.asarray(arr["distance"], dtype=np.float64)
            if np.ma.isMaskedArray(arr["distance"]):
                vals = np.where(np.ma.getmaskarray(arr["distance"]), np.nan, vals)
            rows = [[None if not np.isfinite(x) else round(float(x), 5) for x in r] for r in vals]
            append_part(parts, k, rows, lock)
            done[k] = rows
            print(f"raster: {len(done)} of {len(tiles)} tiles", file=sys.stderr, flush=True)
    with cf.ThreadPoolExecutor(workers) as pool:
        list(pool.map(go, range(len(tiles))))
    for k, rows in done.items():
        x0, y0 = tiles[k]
        a = np.array([[np.nan if x is None else x for x in r] for r in rows], dtype=np.float32)
        grid[y0:y0 + a.shape[0], x0:x0 + a.shape[1]] = a
    np.save(out / "coverage_raster.npy", grid)
    return {"year": RASTER_YEAR, "deg": RASTER_DEG, "west": -180, "north": 84, "width": w, "height": h,
            "base_m": BASE_M, "min_forest_share": MIN_FOREST}


def cmd_analyse(args) -> int:
    from sklearn.cluster import KMeans
    import umap

    out = args.out
    W = np.load(out / "world_emb.npy")
    F = np.load(out / "footprint_emb.npy")
    ids = np.load(out / "footprint_ids.npy")
    wok, fok = np.isfinite(W[:, 0]), np.isfinite(F[:, 0])
    Wu, Fu = unit(W[wok]), unit(F[fok])

    km = KMeans(args.k, n_init=4, random_state=args.seed).fit(Wu)
    w_type = np.full(len(W), -1)
    w_type[wok] = km.labels_
    f_type = np.full(len(F), -1)
    f_type[fok] = km.predict(Fu)

    # Coverage: distance from each world point to our nearest Dataset. The threshold is the
    # 95th percentile of our own nearest-neighbour distances: a world point further away than
    # most of our Datasets are from each other has no analogue in the Catalog.
    fid = ids[fok]
    w_cov = np.full(len(W), np.nan, dtype=np.float32)
    w_nn = np.full(len(W), -1)
    d, i = nearest(Wu, Fu)
    w_cov[wok], w_nn[wok] = d, fid[i]
    f_nn_d = np.full(len(F), np.nan, dtype=np.float32)
    f_nn_d[fok], _ = nearest(Fu, Fu, skip_self=True)
    threshold = float(np.nanpercentile(f_nn_d, 95))

    reducer = umap.UMAP(n_neighbors=30, min_dist=0.1, metric="cosine", random_state=args.seed)
    fit_idx = np.random.default_rng(args.seed).choice(len(Wu), min(20000, len(Wu)), replace=False)
    reducer.fit(np.vstack([Wu[fit_idx], Fu]))
    w_xy = np.full((len(W), 2), np.nan, dtype=np.float32)
    f_xy = np.full((len(F), 2), np.nan, dtype=np.float32)
    w_xy[wok] = reducer.transform(Wu)
    f_xy[fok] = reducer.transform(Fu)

    np.savez(out / "analysis.npz", world_type=w_type, world_coverage=w_cov, world_nearest=w_nn, world_xy=w_xy,
             footprint_type=f_type, footprint_nn_distance=f_nn_d, footprint_xy=f_xy, footprint_ids=ids)
    meta = {"k": args.k, "seed": args.seed, "coverage_threshold": threshold,
            "world_covered_share": float(np.mean(w_cov[wok] <= threshold)),
            "umap": {"n_neighbors": 30, "min_dist": 0.1, "metric": "cosine", "fit_world_points": len(fit_idx)}}
    if not args.skip_raster:
        ee.Initialize(project=args.project, opt_url="https://earthengine-highvolume.googleapis.com")
        ee.data.setDeadline(300_000)
        socket.setdefaulttimeout(360)
        meta["raster"] = coverage_raster(Fu, out)
    (out / "analysis.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps({k: v for k, v in meta.items() if k != "raster"}))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sample")
    s.add_argument("--project", required=True)
    s.add_argument("--run", type=Path, required=True, help="reference run holding world.csv")
    s.add_argument("--footprints", type=Path, required=True)
    s.add_argument("--snapshot", type=Path, required=True)
    s.add_argument("--out", type=Path, required=True)
    s.add_argument("--batch", type=int, default=1000)
    s.add_argument("--chunk", type=int, default=25)
    s.add_argument("--workers", type=int, default=20)
    s.add_argument("--seed", type=int, default=3422)
    s.add_argument("--deadline", type=int, default=300)
    a = sub.add_parser("analyse")
    a.add_argument("--project", required=True)
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--k", type=int, default=40)
    a.add_argument("--seed", type=int, default=3422)
    a.add_argument("--skip-raster", action="store_true")
    args = ap.parse_args()
    if args.cmd == "sample":
        ee.Initialize(project=args.project, opt_url="https://earthengine-highvolume.googleapis.com")
        ee.data.setDeadline(args.deadline * 1000)
        socket.setdefaulttimeout(args.deadline + 60)
        return cmd_sample(args)
    return cmd_analyse(args)


if __name__ == "__main__":
    raise SystemExit(main())
