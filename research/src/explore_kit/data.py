"""Loading snapshots: from the repo's data/ folder when it is there, else from the explore server."""

from __future__ import annotations

import json
import os
import urllib.request
from functools import lru_cache
from pathlib import Path

import pandas as pd

SERVER = os.environ.get("EXPLORE_SERVER", "http://localhost:23310")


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


def _combo(methods: list[str]) -> str:
    sat, fm = "segmentanytree" in methods, "forestmamba" in methods
    return "both" if sat and fm else "segmentanytree" if sat else "forestmamba" if fm else "none"


def load(snapshot: str | None = None) -> pd.DataFrame:
    """One row per Dataset: record fields, one column per descriptor (its id), and derived
    columns the site's categories use (method_combo, audit, year, research_grade_cat).
    `status` holds why a descriptor is missing, per descriptor id."""
    sid = _resolve(snapshot)
    raw = _raw(sid)
    rows = []
    for d in raw["datasets"]:
        row = {k: v for k, v in d.items() if k not in ("values", "status")}
        row.update(d["values"])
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
