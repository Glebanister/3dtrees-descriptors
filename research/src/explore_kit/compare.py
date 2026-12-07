"""Selections side by side: the first thing to look at after making them."""

from __future__ import annotations

import re

import pandas as pd

from .data import descriptors as load_descriptors


def compare(df: pd.DataFrame, descriptors: pd.DataFrame | None = None) -> pd.DataFrame:
    """Per descriptor: how many Datasets have a value and the median, for each selection
    (in_A, in_B, ...) and for the whole Catalog. Run apply_selections first."""
    descriptors = descriptors if descriptors is not None else load_descriptors(df.attrs.get("snapshot"))
    groups = {"Catalog": pd.Series(True, index=df.index)}
    for c in df.columns:
        if re.fullmatch(r"in_[ABC]", c):
            groups[c[3:]] = df[c]
    rows = []
    for _, d in descriptors.iterrows():
        row = {"descriptor": d["label"], "unit": d["unit"]}
        for name, m in groups.items():
            v = df.loc[m, d["id"]].dropna()
            row[f"{name} n"] = len(v)
            row[f"{name} median"] = v.median() if len(v) else None
        rows.append(row)
    return pd.DataFrame(rows)
