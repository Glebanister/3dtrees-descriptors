"""The site's chart kinds in Altair, from the same spec (site/src/lib/spec.ts):
matrix, bars, histogram, map, outliers. A starting point: change them freely."""

from __future__ import annotations

import re

import numpy as np
import pandas as pd

from .data import descriptors as load_descriptors
from .dims import categories, label
from .quality import outliers as find_outliers
from .selection import COLORS

LAND = "https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json"


def _sel_scale(df):
    import altair as alt

    shown = df.attrs.get("selections", [])
    return alt.Scale(domain=[*shown, "rest"], range=[*(COLORS[s] for s in shown), "#cbd5e1"]) if shown else None


def _with(t: pd.DataFrame, df: pd.DataFrame, key: str, how: str = "inner") -> pd.DataFrame:
    """t joined with the categories of `key`; t's own column of that name (platform,
    methods, ...) is dropped first, else the merge would rename both to _x/_y."""
    return t.drop(columns=[key], errors="ignore").merge(categories(df, key), on="id", how=how)


def chart(df: pd.DataFrame, spec: dict, descriptors: pd.DataFrame | None = None):
    """Draw a View spec. With selections applied, colour follows the selections."""
    import altair as alt

    descriptors = descriptors if descriptors is not None else load_descriptors(df.attrs.get("snapshot"))
    kind = spec["kind"]
    sel = _sel_scale(df)

    def colour(dim):
        if sel is not None:
            return alt.Color("selection:N", scale=sel, title="Selection")
        return alt.Color(f"{dim}:N", title=label(dim)) if dim else alt.value("#4c78a8")

    measure = "bbox_area_ha" if spec.get("measure") == "area" else None

    if kind == "matrix":
        r, c = spec["rows"], spec["cols"]
        t = categories(df, r).merge(categories(df, c), on="id").merge(df[["id", "bbox_area_ha"]], on="id")
        t = t.groupby([r, c]).agg(value=("bbox_area_ha", "sum") if measure else ("id", "count")).reset_index()
        base = alt.Chart(t).encode(y=alt.Y(f"{r}:N", title=label(r)), x=alt.X(f"{c}:N", title=label(c)))
        return base.mark_rect().encode(color="value:Q") + base.mark_text().encode(text=alt.Text("value:Q", format=",.0f"))

    if kind == "bars":
        r = spec["rows"]
        # Only the columns the chart reads: df also holds a column named like the dim
        # (platform, methods, ...), which a full merge would rename to _x/_y.
        keep = ["id", "bbox_area_ha", *(["selection"] if "selection" in df else [])]
        t = categories(df, r).merge(df[keep], on="id")
        top = t[r].value_counts().head(spec.get("top", 15)).index
        t = t[t[r].isin(top)]
        if spec.get("color") and sel is None:
            t = _with(t, df, spec["color"])
        x = alt.X("sum(bbox_area_ha):Q" if measure else "count():Q", stack="normalize" if spec.get("normalize") else True)
        return alt.Chart(t).mark_bar().encode(y=alt.Y(f"{r}:N", sort="-x", title=label(r)), x=x, color=colour(spec.get("color")))

    if kind == "histogram":
        d = spec["descriptor"]
        meta = descriptors.set_index("id").loc[d] if d in set(descriptors["id"]) else None
        t = df[df[d].notna()].copy()
        col = d
        if spec.get("log"):
            t = t[t[d] > 0]
            col = f"log10({d})"
            t[col] = np.log10(t[d])
        name = meta["label"] if meta is not None else d
        unit = f" ({meta['unit']})" if meta is not None and meta["unit"] else ""
        title = f"{'log10 ' if spec.get('log') else ''}{name}{unit}"
        if spec.get("color") and sel is None:
            t = _with(t, df, spec["color"])
        bars = alt.Chart(t).mark_bar(opacity=0.85).encode(
            x=alt.X(f"{col}:Q", bin=alt.Bin(maxbins=spec.get("bins") or 40), title=title), y="count():Q", color=colour(spec.get("color"))
        )
        if spec.get("facet"):
            t2 = _with(t, df, spec["facet"])
            return bars.properties(data=t2, height=110).facet(row=f"{spec['facet']}:N")
        return bars

    if kind == "map":
        t = df[df["lon"].notna()]
        if sel is None:
            t = _with(t, df, spec["color"], how="left")
        land = alt.Chart(alt.topo_feature(LAND, "land")).mark_geoshape(fill="#e5e7eb", stroke="white")
        pts = alt.Chart(t).mark_circle(size=18, opacity=0.85).encode(
            longitude="lon:Q", latitude="lat:Q", color=colour(spec["color"]), tooltip=["id", "title", "collection", "platform"]
        )
        return (land + pts).project("equalEarth").properties(width=800, height=420)

    if kind == "outliers":
        o = find_outliers(df, descriptors, spec.get("descriptor"), spec.get("baseline"), spec.get("threshold", 5))
        keep = ["id", "title", "collection"] + [c for c in df.columns if re.fullmatch(r"in_[ABC]", c)]
        return o.merge(df[keep], on="id").head(spec.get("limit", 40))

    raise ValueError(f"unknown chart kind {kind!r}")
