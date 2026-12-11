"""Categories, as on the site (site/src/lib/dims.ts): the same keys, the same values,
and descriptor bins `bin:<descriptor>` with the same edges."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd

# key -> (column, label, is_list)
DIMS: dict[str, tuple[str, str, bool]] = {
    "platform": ("platform", "Platform", False),
    "year": ("year", "Acquisition year", False),
    "sensor": ("sensor", "Sensor", False),
    "scan_pattern": ("scan_pattern", "Scan pattern", False),
    "preprocessing": ("preprocessing", "Preprocessing", True),
    "biome": ("biome", "Biome", False),
    "ecoregion": ("ecoregion", "Ecoregion", False),
    "country": ("country", "Country", False),
    "admin_1": ("admin_1", "Region (state, province)", False),
    "location_tier": ("location_tier", "Location quality", False),
    "location_source": ("location_source", "Location source", False),
    "coordinate_accuracy": ("coordinate_accuracy", "Coordinate accuracy", False),
    "crs_validation": ("crs_validation", "CRS check", False),
    "collection": ("collection", "Collection", False),
    "authors": ("authors", "Authors", False),
    "funders": ("funders", "Funder", True),
    "license": ("license", "Licence", False),
    "research_grade": ("research_grade_cat", "Research grade", False),
    "product_types": ("product_types", "Products", True),
    "deliveries": ("deliveries", "Deliveries", True),
    "package": ("package", "geos package", False),
    "methods": ("method_combo", "Method outputs", False),
    "method": ("methods", "Method", True),
    "audit_grade": ("audit", "Audit grade", False),
    "tag": ("tags", "Audit tag", True),
    "location_check": ("location_check", "Location check (LiDAR vs map height)", False),
}

# World reference maps: `ref:<variable>` reads column `ref_<variable>` (see data.load).
REF = "ref:"

BIN_COUNT = 5


def _nice(v: float) -> float:
    """Two significant digits, like JavaScript's Number(v.toPrecision(2))."""
    return float(f"{v:.2g}") if v else 0.0


def bin_edges(values: pd.Series) -> list[float]:
    vals = np.sort(values.dropna().to_numpy(dtype=float))
    vals = vals[np.isfinite(vals)]
    if len(vals) < 10:
        return []
    n = len(vals)
    q = lambda f: vals[min(n - 1, math.floor(f * (n - 1)))]
    edges = {float(vals[0]), float(vals[-1])} | {_nice(float(q((i + 1) / BIN_COUNT))) for i in range(BIN_COUNT - 1)}
    return sorted(edges)


def _fmt(v: float) -> str:
    """A number as JavaScript prints it (shortest round trip, no trailing .0)."""
    s = repr(float(v))
    return s[:-2] if s.endswith(".0") else s


def bin_key(lo: float, hi: float) -> str:
    # Matches the site's `${lo}|${hi}` for the usual numbers.
    return f"{_fmt(lo)}|{_fmt(hi)}"


def dim_column(df: pd.DataFrame, key: str) -> pd.Series:
    """The category of each Dataset (a list for list-valued keys, None when unknown)."""
    if key.startswith("bin:"):
        desc = key[4:]
        edges = bin_edges(df[desc])
        keys = [bin_key(lo, hi) for lo, hi in zip(edges, edges[1:])]

        def one(v):
            if v is None or not np.isfinite(v):
                return None
            for i, k in enumerate(keys):
                if v < edges[i + 1] or i == len(keys) - 1:
                    return k
            return None

        return df[desc].apply(lambda v: one(v) if pd.notna(v) else None)
    if key.startswith(REF):
        col = f"ref_{key[len(REF):]}"
        return df[col] if col in df else pd.Series([None] * len(df), index=df.index)
    col, _, _ = DIMS[key]
    return df[col]


def categories(df: pd.DataFrame, key: str) -> pd.DataFrame:
    """id and category, one row per (Dataset, category): list-valued keys are exploded."""
    s = dim_column(df, key)
    out = pd.DataFrame({"id": df["id"], key: s}).explode(key)
    return out[out[key].notna()]


def in_category(df: pd.DataFrame, key: str, value: str) -> pd.Series:
    """Is each Dataset in a category? Bin values hold on snapshots whose edges differ."""
    if key.startswith("bin:"):
        lo, hi = (float(x) for x in value.split("|"))
        v = df[key[4:]]
        vmax = v.max()
        return (v >= lo) & ((v < hi) | ((hi >= vmax) & (v <= hi)))
    if key.startswith(REF):
        return dim_column(df, key) == value
    if key == "methods" and value == "both":  # old links: SegmentAnyTree and ForestMamba
        return df["methods"].apply(lambda xs: "segmentanytree" in xs and "forestmamba" in xs)
    col, _, is_list = DIMS[key]
    if is_list:
        return df[col].apply(lambda xs: value in xs)
    return df[col] == value


def label(key: str) -> str:
    if key.startswith("bin:"):
        return f"{key[4:]} (bins)"
    if key.startswith(REF):
        return f"{key[len(REF):].replace('_', ' ')} (map)"
    return DIMS[key][1]
