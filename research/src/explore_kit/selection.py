"""Selections, as on the site (site/src/lib/selection.ts): up to three (A, B, C), each a
chain of steps combined with AND. A step is a rule, so it means the same on a newer
snapshot. Rules are the JSON the site stores in its links."""

from __future__ import annotations

import pandas as pd

from .dims import in_category

COLORS = {"A": "#D7191C", "B": "#3A0CA3", "C": "#8C510A"}


def mask(df: pd.DataFrame, rule: dict) -> pd.Series:
    t = rule["type"]
    true = pd.Series(True, index=df.index)
    if t == "filter":
        m = true.copy()
        if rule.get("platforms"):
            m &= df["platform"].isin(rule["platforms"])
        loc = rule.get("location", "all")
        if loc == "verified":
            m &= df["location_tier"] == "crs_verified_core"
        elif loc == "located":
            m &= df["location_tier"] != "no_location"
        meth = rule.get("methods", "any")
        ran = df["methods"].apply(len)
        if meth == "both":  # two or more Methods (name kept from the two-Method site)
            m &= ran >= 2
        elif meth == "none":
            m &= ran == 0
        elif meth.startswith("has_"):
            m &= df["methods"].apply(lambda x: meth[4:] in x)
        return m
    if t == "cats":
        m = ~true
        for v in rule["values"]:
            m |= in_category(df, rule["dim"], v)
        return m
    if t == "cells":
        m = ~true
        for r, c in rule["cells"]:
            m |= in_category(df, rule["rows"], r) & in_category(df, rule["cols"], c)
        return m
    if t == "range":
        v = df[rule["descriptor"]]
        m = ~true
        for r in rule["ranges"]:
            lo, hi = r[0], r[1]
            part = (v >= lo) & (v <= hi)
            if len(r) > 2:  # a coloured part of a histogram column
                part &= in_category(df, rule["dim"], r[2])
            m |= part
        return m.fillna(False)
    if t == "box":
        m = ~true
        for w, s, e, n in rule["boxes"]:
            m |= df["lon"].between(w, e) & df["lat"].between(s, n)
        return m.fillna(False)
    if t == "ids":
        return df["id"].isin(rule["ids"])
    if t == "gap":
        # A part of an Agreement chart's range: A / B (ratio) or A - B below, inside or above
        # [lo, hi]. A ratio needs both values above 0.
        a, b = df[rule["a"]], df[rule["b"]]
        if rule.get("ratio"):
            g = (a / b).where((a > 0) & (b > 0))
        else:
            g = a - b
        part = pd.Series("within", index=df.index).mask(g < rule["lo"], "below").mask(g > rule["hi"], "above")
        return (g.notna() & part.isin(rule["parts"])).fillna(False)
    raise ValueError(f"unknown rule type {t!r}")


def selection_mask(df: pd.DataFrame, selection: dict) -> pd.Series:
    """All unpaused steps of one selection, ANDed. A selection that neither filters nor
    picks anything holds no Datasets yet (as on the site), not the whole Catalog."""
    active = [s["rule"] for s in selection["steps"] if not s.get("paused")]
    if all(_empty_filter(r) for r in active):
        return pd.Series(False, index=df.index)
    m = pd.Series(True, index=df.index)
    for rule in active:
        m &= mask(df, rule)
    return m


def _empty_filter(rule: dict) -> bool:
    return rule["type"] == "filter" and not rule.get("platforms") and rule.get("location", "all") == "all" and rule.get("methods", "any") == "any"


def apply_selections(df: pd.DataFrame, selections: list[dict]) -> pd.DataFrame:
    """Adds in_A, in_B, ... (bool) and `selection`: the first unpaused selection a Dataset
    is in, else "rest". Paused selections get a column but do not colour."""
    df = df.copy()
    shown = []
    for sel in selections:
        df[f"in_{sel['id']}"] = selection_mask(df, sel)
        if not sel.get("paused"):
            shown.append(sel["id"])
    df["selection"] = "rest"
    for sid in reversed(shown):
        df.loc[df[f"in_{sid}"], "selection"] = sid
    df.attrs["selections"] = shown
    return df
