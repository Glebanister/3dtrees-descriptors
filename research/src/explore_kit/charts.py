"""The site's chart kinds in Altair, from the same spec (site/src/lib/spec.ts):
matrix, bars, histogram, map, outliers, world, gaps, scatter, agreement, coverage. A starting point: change
them freely."""

from __future__ import annotations

import re

import numpy as np
import pandas as pd

from .data import descriptors as load_descriptors
from .data import neighbours as load_neighbours
from .data import world as load_world
from .data import world_points as load_world_points
from .data import world_meta
from .dims import REF, categories, dim_column, label
from .quality import outliers as find_outliers
from .selection import COLORS

LAND = "https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json"


def _f(key: str) -> str:
    """A safe Altair field name for a column: Altair reads `ref:biome` as field `ref`, type
    `biome`, and Vega-Lite reads `tree_count[forestmamba]` as nested access."""
    return re.sub(r"\W", "_", key)


def _safe(t: pd.DataFrame) -> pd.DataFrame:
    """t with every column renamed by _f, ready to encode. A renamed category column wins over
    a column already of that name (`ref:biome` over the snapshot's `ref_biome`)."""
    renamed = {c: _f(c) for c in t.columns if _f(c) != c}
    return t.drop(columns=[c for c in renamed.values() if c in t.columns]).rename(columns=renamed)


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
        return alt.Color(f"{_f(dim)}:N", title=label(dim)) if dim else alt.value("#4c78a8")

    measure = "bbox_area_ha" if spec.get("measure") == "area" else None

    if kind == "matrix":
        r, c = spec["rows"], spec["cols"]
        t = categories(df, r).merge(categories(df, c), on="id").merge(df[["id", "bbox_area_ha"]], on="id")
        t = t.groupby([r, c]).agg(value=("bbox_area_ha", "sum") if measure else ("id", "count")).reset_index()
        base = alt.Chart(_safe(t)).encode(y=alt.Y(f"{_f(r)}:N", title=label(r)), x=alt.X(f"{_f(c)}:N", title=label(c)))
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
        return alt.Chart(_safe(t)).mark_bar().encode(y=alt.Y(f"{_f(r)}:N", sort="-x", title=label(r)), x=x, color=colour(spec.get("color")))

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
        bars = alt.Chart(_safe(t)).mark_bar(opacity=0.85).encode(
            x=alt.X(f"{_f(col)}:Q", bin=alt.Bin(maxbins=spec.get("bins") or 40), title=title), y="count():Q", color=colour(spec.get("color"))
        )
        if spec.get("facet"):
            t2 = _with(t, df, spec["facet"])
            return bars.properties(data=_safe(t2), height=110).facet(row=alt.Row(f"{_f(spec['facet'])}:N", title=label(spec["facet"])))
        return bars

    if kind == "map":
        t = df[df["lon"].notna()]
        if sel is None:
            t = _with(t, df, spec["color"], how="left")
        land = alt.Chart(alt.topo_feature(LAND, "land")).mark_geoshape(fill="#e5e7eb", stroke="white")
        pts = alt.Chart(_safe(t)).mark_circle(size=18, opacity=0.85).encode(
            longitude="lon:Q", latitude="lat:Q", color=colour(spec["color"]), tooltip=["id", "title", "collection", "platform"]
        )
        return (land + pts).project("equalEarth").properties(width=800, height=420)

    if kind == "outliers":
        o = find_outliers(df, descriptors, spec.get("descriptor"), spec.get("baseline"), spec.get("threshold", 5))
        keep = ["id", "title", "collection"] + [c for c in df.columns if re.fullmatch(r"in_[ABC]", c)]
        return o.merge(df[keep], on="id").head(spec.get("limit", 40))

    if kind in ("world", "gaps"):
        keys = [spec["variable"]] if kind == "world" else [spec["rows"], *([spec["cols"]] if spec.get("cols") else [])]
        shares = world_shares(df, keys, measure)
        if kind == "world":
            k = _col(keys[0])
            t = shares.melt(id_vars=[k], var_name="who", value_name="share")
            return alt.Chart(t).mark_bar().encode(
                y=alt.Y(f"{k}:N", sort=None, title=label(keys[0])), x=alt.X("share:Q", axis=alt.Axis(format="%")),
                yOffset="who:N", color=alt.Color("who:N", title=None), tooltip=[k, "who", alt.Tooltip("share:Q", format=".1%")],
            )
        against = spec.get("against") or "catalog"
        against = against if against in shares else "catalog"
        shares["missing"] = shares["world"] - shares[against]
        return shares[shares["missing"] > 0].sort_values("missing", ascending=False).head(spec.get("limit", 25))

    if kind == "scatter":
        x, y = spec["x"], spec["y"]
        t = df[df[x].notna() & df[y].notna()].copy()
        if spec.get("color") and sel is None:
            t = _with(t, df, spec["color"], how="left")
        fx, fy = _f(x), _f(y)
        pts = alt.Chart(_safe(t)).mark_circle(size=24, opacity=0.8).encode(
            x=alt.X(f"{fx}:Q", title=x, scale=alt.Scale(type="log" if spec.get("logX") else "linear")),
            y=alt.Y(f"{fy}:Q", title=y, scale=alt.Scale(type="log" if spec.get("logY") else "linear")),
            color=colour(spec.get("color")), tooltip=["id", "title", alt.Tooltip(f"{fx}:Q", title=x), alt.Tooltip(f"{fy}:Q", title=y)],
        )
        if spec.get("diagonal"):
            hi = float(max(t[x].max(), t[y].max())) if len(t) else 1.0
            line = alt.Chart(pd.DataFrame({fx: [0.0, hi], fy: [0.0, hi]})).mark_line(strokeDash=[4, 3], color="#94a3b8").encode(x=f"{fx}:Q", y=f"{fy}:Q")
            return pts + line
        return pts

    if kind == "agreement":
        # Mean of A and B against A / B (ratio, log axes) or A - B. Lines from the data: dashed
        # where they agree, solid the median gap, dotted the range 95% of Datasets fall in.
        a, b, ratio = spec["a"], spec["b"], bool(spec.get("ratio"))
        t = df[df[a].notna() & df[b].notna()].copy()
        if ratio:
            t = t[(t[a] > 0) & (t[b] > 0)]
        t["size"] = (t[a] + t[b]) / 2
        t["gap"] = t[a] / t[b] if ratio else t[a] - t[b]
        if spec.get("color") and sel is None:
            t = _with(t, df, spec["color"], how="left")
        scale = alt.Scale(type="log" if ratio else "linear")
        gap_title = f"{a} / {b}" if ratio else f"{a} - {b}"
        pts = alt.Chart(_safe(t)).mark_circle(size=24, opacity=0.8).encode(
            x=alt.X("size:Q", title=f"mean of {a} and {b}", scale=scale),
            y=alt.Y("gap:Q", title=gap_title, scale=scale),
            color=colour(spec.get("color")), tooltip=["id", "title", alt.Tooltip(f"{_f(a)}:Q", title=a), alt.Tooltip(f"{_f(b)}:Q", title=b), alt.Tooltip("gap:Q", title=gap_title)],
        )
        lines = [(1.0 if ratio else 0.0, [4, 3])]
        if len(t) >= 5:
            lines.append((float(t["gap"].median()), []))
        if len(t) >= 20:
            lines += [(float(t["gap"].quantile(q)), [1.5, 3]) for q in (0.025, 0.975)]
        rules = [alt.Chart(pd.DataFrame({"gap": [v]})).mark_rule(strokeDash=dash, color="#64748b").encode(y="gap:Q") for v, dash in lines]
        return alt.layer(pts, *rules)

    if kind == "coverage":
        pts = coverage_points(df, spec.get("reach", "close"), spec.get("against") or "catalog")
        if spec.get("space") == "alphaearth":
            xy = world_meta(df.attrs.get("snapshot"))["alphaearth"]["xy"]
            pts["x"] = [p[0] if p else None for p in xy]
            pts["y"] = [p[1] if p else None for p in xy]
            # A sample: Altair embeds the data, and 5000 points show the cloud's shape.
            pts = pts.dropna(subset=["x"])
            pts = pts.sample(min(5000, len(pts)), random_state=0)[["x", "y", "covered"]]
            cloud = alt.Chart(pts).mark_circle(size=4, opacity=0.25).encode(
                x=alt.X("x:Q", title="AlphaEarth space, x"), y=alt.Y("y:Q", title="AlphaEarth space, y"),
                color=alt.Color("covered:N", scale=alt.Scale(domain=[True, False], range=["#94a3b8", "#ea580c"]), title="Has an analogue"),
            )
            ours = df[df["alphaearth_x"].notna()]
            dots = alt.Chart(ours).mark_circle(size=22, color="#111827").encode(x="alphaearth_x:Q", y="alphaearth_y:Q", tooltip=["id", "title"])
            return (cloud + dots).properties(width=700, height=460)
        pts["cell_lon"] = np.floor(pts["lon"] / 2) * 2 + 1
        pts["cell_lat"] = np.floor(pts["lat"] / 2) * 2 + 1
        cells = pts.groupby(["cell_lon", "cell_lat"]).agg(n=("covered", "size"), gap=("covered", lambda c: 1 - c.mean())).reset_index()
        land = alt.Chart(alt.topo_feature(LAND, "land")).mark_geoshape(fill="#e5e7eb", stroke="white")
        grid = alt.Chart(cells).mark_square(size=30, opacity=0.6).encode(
            longitude="cell_lon:Q", latitude="cell_lat:Q",
            color=alt.Color("gap:Q", scale=alt.Scale(range=["#94a3b8", "#ea580c"], domain=[0, 1]), title="Without an analogue"),
            tooltip=["cell_lon", "cell_lat", "n", alt.Tooltip("gap:Q", format=".0%")],
        )
        ours = df[df["lon"].notna()]
        dots = alt.Chart(ours).mark_circle(size=10, color="#111827").encode(longitude="lon:Q", latitude="lat:Q", tooltip=["id", "title"])
        return (land + grid + dots).project("equalEarth").properties(width=800, height=420)

    raise ValueError(f"unknown chart kind {kind!r}")


def coverage_points(df: pd.DataFrame, reach: str = "close", against: str = "catalog") -> pd.DataFrame:
    """One row per world forest point with an embedding: lon, lat and `covered`, whether a
    Dataset of `against` ("catalog" or a selection letter) lies within `reach` in AlphaEarth
    space, as on the site's Coverage chart."""
    snap = df.attrs.get("snapshot")
    meta = world_meta(snap).get("alphaearth") or {}
    if not meta.get("neighbours"):
        raise ValueError("this snapshot has no AlphaEarth neighbours")
    limit = (meta.get("reach") or {}).get(reach, meta["coverage_threshold"])
    nb = load_neighbours(snap)
    ids = df["id"] if against == "catalog" else df.loc[df[f"in_{against}"], "id"]
    hit = nb[(nb["distance"] <= limit + 1e-9) & nb["id"].isin(set(ids))]["point"].unique()
    pts = load_world_points(snap)
    pts["point"] = np.arange(len(pts))
    pts = pts[[c is not None for c in meta["coverage"]]].copy()
    pts["covered"] = pts["point"].isin(hit)
    return pts


def coverage(df: pd.DataFrame, reach: str = "close") -> pd.Series:
    """Share of world forest with an AlphaEarth analogue within `reach`, for the Catalog and
    each applied selection."""
    out = {"catalog": coverage_points(df, reach)["covered"].mean()}
    for s in df.attrs.get("selections", []):
        out[s] = coverage_points(df, reach, s)["covered"].mean()
    return pd.Series(out, name=f"covered ({reach})")


def world_shares(df: pd.DataFrame, keys: list[str], measure: str | None = None) -> pd.DataFrame:
    """Share of the world forest and of our Datasets per bin (or bin pair) of reference dims
    (`ref:<variable>`, as columns `ref_<variable>`): columns world, catalog and one per applied
    selection, as on the site."""
    w = load_world(df.attrs.get("snapshot"))
    if w.empty:
        raise ValueError("this snapshot has no world reference data")
    vars_ = [k[len(REF):] for k in keys]
    cols = [_col(k) for k in keys]
    ws = w.dropna(subset=vars_).groupby(vars_).size()
    out = (ws / ws.sum()).rename("world").reset_index().rename(columns=dict(zip(vars_, cols)))
    t = pd.DataFrame({"id": df["id"], **{c: dim_column(df, k) for c, k in zip(cols, keys)}, "weight": df["bbox_area_ha"].fillna(0) if measure else 1.0})
    t = t.dropna(subset=cols)

    def ours(ids) -> pd.Series:
        s = t[t["id"].isin(ids)].groupby(cols)["weight"].sum()
        return s / s.sum() if s.sum() else s

    groups = {"catalog": df["id"]} | {s: df.loc[df[f"in_{s}"], "id"] for s in df.attrs.get("selections", [])}
    for name, ids in groups.items():
        out = out.merge(ours(ids).rename(name).reset_index(), on=cols, how="outer")
    return out.fillna(0.0)


def _col(key: str) -> str:
    """Column name of a reference dim (`ref:biome` -> `ref_biome`): Altair cannot take colons."""
    return key.replace(REF, "ref_", 1)
