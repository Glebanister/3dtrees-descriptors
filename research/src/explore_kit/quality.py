"""Outliers, as on the site (site/src/lib/quality.ts): |value − group median| above
`threshold` scaled MADs, on log10 values for skewed descriptors; groups need 20 values."""

from __future__ import annotations

import math

import pandas as pd

from .dims import dim_column

SKEWED_OVERRIDE = {"height_range_m"}
NOT_FOR_OUTLIERS = {"canopy_occlusion_percent", "understory_occlusion_percent", "acquisition_year"}
MIN_GROUP = 20


def outliers(df: pd.DataFrame, descriptors: pd.DataFrame, descriptor: str | None = None, baseline: str | None = "platform", threshold: float = 5) -> pd.DataFrame:
    """One row per outlier value: id, descriptor, value, z, typical_low, typical_high, group.
    `descriptor=None` checks every non-Method descriptor, like the site."""
    if descriptor:
        descs = descriptors[descriptors["id"] == descriptor]
    else:
        descs = descriptors[(descriptors["basis"] != "method") & ~descriptors["id"].isin(NOT_FOR_OUTLIERS)]
    group = dim_column(df, baseline).apply(lambda v: v[0] if isinstance(v, list) and v else v) if baseline else pd.Series("all", index=df.index)
    rows = []
    for _, d in descs.iterrows():
        skewed = bool(d["skewed"]) or d["id"] in SKEWED_OVERRIDE
        col = df[d["id"]]
        for g, idx in group.fillna("").groupby(group.fillna("")).groups.items():
            v = col.loc[idx]
            v = v[v.notna() & (v > 0 if skewed else True)]
            if len(v) < MIN_GROUP:
                continue
            t = v.apply(math.log10) if skewed else v.astype(float)
            vals = sorted(t)
            med = vals[len(vals) >> 1]  # the site's median: the upper middle value
            dev = sorted(abs(x - med) for x in vals)
            mad = 1.4826 * dev[len(dev) >> 1]
            if not mad:
                continue
            inv = (lambda x: 10**x) if skewed else (lambda x: x)
            z = (t - med) / mad
            for i in z[z.abs() > threshold].index:
                rows.append({
                    "id": df.at[i, "id"], "group": g, "descriptor": d["id"], "value": df.at[i, d["id"]],
                    "z": z[i], "typical_low": inv(med - 2 * mad), "typical_high": inv(med + 2 * mad),
                })
    out = pd.DataFrame(rows, columns=["id", "group", "descriptor", "value", "z", "typical_low", "typical_high"])
    return out.reindex(out["z"].abs().sort_values(ascending=False).index).reset_index(drop=True)
