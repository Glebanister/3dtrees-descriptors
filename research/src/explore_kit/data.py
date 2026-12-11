"""Loading snapshots: from the repo's data/ folder when it is there, else from the explore server."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from functools import lru_cache
from pathlib import Path

import pandas as pd

SERVER = os.environ.get("EXPLORE_SERVER", "http://localhost:23310")


def use_server(url: str | None) -> str:
    """Read snapshots from `url` (the server a notebook's link came from), unless
    $EXPLORE_SERVER says otherwise. Local data/ still comes first."""
    global SERVER
    if url and not os.environ.get("EXPLORE_SERVER"):
        SERVER = url.rstrip("/")
    return SERVER


def _data_dir() -> Path | None:
    """data/ of the repo: $EXPLORE_DATA, or the nearest data/snapshots above here or the cwd."""
    env = os.environ.get("EXPLORE_DATA")
    if env:
        return Path(env)
    for start in (Path.cwd(), Path(__file__).resolve()):
        for p in [start, *start.parents]:
            if (p / "data" / "snapshots").is_dir():
                return p / "data"
    return None


def _get(url: str):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)


def snapshots() -> dict:
    """{"current": id, "snapshots": [...]}, from data/ or the server."""
    d = _data_dir()
    if d:
        root = d / "snapshots"
        items = []
        for p in sorted(root.iterdir(), reverse=True):
            if p.is_dir() and not p.is_symlink() and (p / "manifest.json").exists():
                m = json.loads((p / "manifest.json").read_text())
                items.append({k: m.get(k) for k in ("id", "created_at", "dataset_count", "builder")})
        cur = root / "current"
        return {"current": cur.resolve().name if cur.exists() else (items[0]["id"] if items else None), "snapshots": items}
    return _get(f"{SERVER}/api/snapshots")


@lru_cache(maxsize=4)
def _raw(snapshot: str) -> dict:
    d = _data_dir()
    if d and (d / "snapshots" / snapshot / "datasets.json").exists():
        return json.loads((d / "snapshots" / snapshot / "datasets.json").read_text())
    return _get(f"{SERVER}/api/snapshots/{snapshot}/datasets.json")


@lru_cache(maxsize=2)
def _raw_world(snapshot: str) -> dict | None:
    d = _data_dir()
    if d and (d / "snapshots" / snapshot / "manifest.json").exists():
        f = d / "snapshots" / snapshot / "world.json"
        return json.loads(f.read_text()) if f.exists() else None
    try:
        return _get(f"{SERVER}/api/snapshots/{snapshot}/world.json")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def world(snapshot: str | None = None) -> pd.DataFrame:
    """The world forest sample (Hansen tree cover 2000 >= 30 %, area-weighted): one row per
    point, one column per reference variable holding its bin label (as `ref_<variable>` in
    load()). Empty for snapshots built without world references."""
    raw = _raw_world(_resolve(snapshot))
    if not raw:
        return pd.DataFrame()
    cols = {}
    for v in raw["variables"]:
        order = v["order"]
        cols[v["id"]] = [order[c] if c >= 0 else None for c in raw["codes"][v["id"]]]
    out = pd.DataFrame(cols)
    out.attrs["variables"] = {v["id"]: v for v in raw["variables"]}
    out.attrs["sources"] = raw.get("sources", {})
    return out


def sources(snapshot: str | None = None) -> pd.DataFrame:
    """Where each world reference map comes from: name, citation, doi, url, licence and the
    Earth Engine asset read, one row per source. Cite these with any reference result."""
    raw = _raw_world(_resolve(snapshot)) or {}
    rows = [{"key": k, **v} for k, v in raw.get("sources", {}).items()]
    used_by = {}
    for v in raw.get("variables", []):
        used_by.setdefault(v.get("source"), []).append(v["id"])
    for r in rows:
        r["variables"] = used_by.get(r["key"], [])
    return pd.DataFrame(rows)


@lru_cache(maxsize=2)
def _neighbour_arrays(snap: str) -> dict | None:
    """The snapshot's alphaearth_neighbours.bin, parsed (layout in world.json)."""
    import numpy as np

    meta = ((_raw_world(snap) or {}).get("alphaearth") or {}).get("neighbours")
    if not meta:
        return None
    d = _data_dir()
    f = d / "snapshots" / snap / meta["file"] if d else None
    if f and f.exists():
        buf = f.read_bytes()
    else:
        with urllib.request.urlopen(f"{SERVER}/api/snapshots/{snap}/{meta['file']}", timeout=120) as r:
            buf = r.read()
    n, pairs = meta["points"], meta["pairs"]
    out, at = {}, 0
    for name, dtype, count in (("lon", "<f4", n), ("lat", "<f4", n), ("offsets", "<u4", n + 1), ("dataset", "<u2", pairs), ("distance", "u1", pairs)):
        out[name] = np.frombuffer(buf, dtype=dtype, count=count, offset=at)
        at += out[name].nbytes
    out["point"] = np.repeat(np.arange(n), np.diff(out["offsets"]).astype(np.int64))
    out["id"] = np.asarray(meta["datasets"])[out["dataset"]]
    out["distance"] = out["distance"] / 255 * meta["max_distance"]
    return out


def neighbours(snapshot: str | None = None) -> pd.DataFrame:
    """AlphaEarth neighbour pairs: every (world forest point, Dataset) within the loosest
    reach, as columns point, lon, lat, id, distance (cosine). Empty for snapshots built
    without them. The reaches (close, medium, far) are in world_meta()["alphaearth"]["reach"]."""
    a = _neighbour_arrays(_resolve(snapshot))
    if a is None:
        return pd.DataFrame(columns=["point", "lon", "lat", "id", "distance"])
    p = a["point"]
    return pd.DataFrame({"point": p, "lon": a["lon"][p], "lat": a["lat"][p], "id": a["id"], "distance": a["distance"]})


def world_points(snapshot: str | None = None) -> pd.DataFrame:
    """lon, lat of each world forest point (same order as world()); empty without neighbours."""
    a = _neighbour_arrays(_resolve(snapshot))
    return pd.DataFrame() if a is None else pd.DataFrame({"lon": a["lon"], "lat": a["lat"]})


def world_meta(snapshot: str | None = None) -> dict:
    """world.json without the per-point codes: variables, sources and the alphaearth block."""
    raw = _raw_world(_resolve(snapshot)) or {}
    return {k: v for k, v in raw.items() if k != "codes"}


def _resolve(snapshot: str | None) -> str:
    if snapshot in (None, "current"):
        cur = snapshots()["current"]
        if not cur:
            raise RuntimeError("no snapshot found: set EXPLORE_DATA or start the explore server")
        return cur
    return snapshot


def descriptors(snapshot: str | None = None) -> pd.DataFrame:
    """The snapshot's descriptors: id, label, unit, basis, category, skewed."""
    return pd.DataFrame(_raw(_resolve(snapshot))["descriptors"])


METHODS = ("segmentanytree", "forestmamba", "raycloudtools")


def _combo(methods: list[str]) -> str:
    """As the site's methodCombo: the Methods in METHODS order joined by `+`, or `none`."""
    known = [m for m in METHODS if m in methods]
    return "+".join(known) if known else "none"


def load(snapshot: str | None = None) -> pd.DataFrame:
    """One row per Dataset: record fields, one column per descriptor (its id), and derived
    columns the site's categories use (method_combo, audit, year, research_grade_cat).
    `status` holds why a descriptor is missing, per descriptor id."""
    sid = _resolve(snapshot)
    raw = _raw(sid)
    rows = []
    for d in raw["datasets"]:
        row = {k: v for k, v in d.items() if k not in ("values", "status", "reference")}
        row.update(d["values"])
        ref = d.get("reference") or {}
        row["location_check"] = ref.get("location_check")
        for var, b in (ref.get("bins") or {}).items():
            row[f"ref_{var}"] = b
        row["status"] = d.get("status", {})
        rows.append(row)
    df = pd.DataFrame(rows)
    for col in ("preprocessing", "product_types", "deliveries", "funders", "methods", "tags"):
        if col not in df:
            df[col] = [[] for _ in range(len(df))]
        df[col] = df[col].apply(lambda v: v if isinstance(v, list) else [])
    df["tags"] = df["tags"].apply(lambda ts: [t for t in ts if not t.startswith("isq_")])
    df["method_combo"] = df["methods"].apply(_combo)
    df["audit"] = df["audit_grade"].fillna("none")
    df["year"] = df["acquisition_year"].apply(lambda v: str(int(v)) if pd.notna(v) else None)
    df["research_grade_cat"] = df["research_grade"].map({True: "yes", False: "no"})
    # in_<X> columns are selections; keep the catalogue flag out of that namespace.
    if "in_live_catalogue" in df:
        df = df.rename(columns={"in_live_catalogue": "live_catalogue"})
    df.attrs["snapshot"] = sid
    return df
