#!/usr/bin/env python3
"""Add descriptors derived from other descriptors already in a snapshot.

Run after `merge_values.py`:

    python3 snapshots/derive.py --snapshots data/snapshots --base current

Tree-matching F1 per pair of Methods, from each Method's mean F1 against the others
(`agreement_with_others[<method>]`): with two Methods the pair's F1 is that mean; with three,
F1(a,b) = mean(a) + mean(b) - mean(c), exactly. More Methods cannot be solved this way.

How far SegmentAnyTree's and ForestMamba's tree counts are apart, as a ratio (not a difference: the gap
should not grow with plot size, and both Methods see the same trees, so there is no sampling
noise to test against). One tree is added to each count, so 11 vs 10 trees reads as about
1.1× and a Dataset where one Method found nothing still gets a value.

Writes a new frozen snapshot (its id hashes the base and this builder) and points `current`
at it. The base snapshot is left as it is. Stdlib only.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import shutil
from pathlib import Path

BUILDER = "derive-4"

A, B = "segmentanytree", "forestmamba"
COUNT = "tree_count[{}]"
MEAN_F1 = "agreement_with_others[{}]"
# Display order of the Methods, as on the site.
METHODS = ("segmentanytree", "forestmamba", "raycloudtools")
NAME = {"segmentanytree": "SegmentAnyTree", "forestmamba": "ForestMamba", "raycloudtools": "RayCloudTools"}
PAIRS = [(a, b) for i, a in enumerate(METHODS) for b in METHODS[i + 1 :]]


def pair_id(a: str, b: str) -> str:
    return f"tree_match_f1[{a}-{b}]"


PAIR_DEFS = [
    {
        "id": pair_id(a, b),
        "label": f"Tree-matching F1 ({NAME[a]} vs {NAME[b]})",
        "unit": "F1",
        "basis": "method",
        "category": "Method agreement",
        "skewed": False,
        "computed": True,
        "description": (
            f"How many trees {NAME[a]} and {NAME[b]} share on the same points: two trees match when "
            "their points overlap by more than half of their union. 1 = the same trees; 0 = none in common."
        ),
    }
    for a, b in PAIRS
]

DERIVED = [
    {
        "id": "tree_count_ratio",
        "label": "Tree count ratio (SegmentAnyTree / ForestMamba)",
        "unit": "×",
        "basis": "method",
        "category": "Method agreement",
        "skewed": True,
        "computed": True,
        "description": (
            "Trees SegmentAnyTree found divided by trees ForestMamba found on the same points, one tree "
            "added to each. 1× means the same count; 2× means SegmentAnyTree found twice as many; 0.5× "
            "means ForestMamba did. A matching count can still hide merged and split trees: read it "
            "with the tree-matching F1."
        ),
    },
]


def pair_f1(values: dict) -> dict[str, float | None]:
    means = {m: values.get(MEAN_F1.format(m)) for m in METHODS}
    have = [m for m in METHODS if means[m] is not None]
    out: dict[str, float | None] = {pair_id(a, b): None for a, b in PAIRS}
    if len(have) == 2:
        out[pair_id(*have)] = round(means[have[0]], 4)
    elif len(have) == 3:
        for a, b in PAIRS:
            (c,) = [m for m in have if m not in (a, b)]
            out[pair_id(a, b)] = round(min(1.0, max(0.0, means[a] + means[b] - means[c])), 4)
    return out


def derive(values: dict) -> dict[str, float | None]:
    out = pair_f1(values)
    a, b = values.get(COUNT.format(A)), values.get(COUNT.format(B))
    out["tree_count_ratio"] = None if a is None or b is None else round((a + 1) / (b + 1), 4)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--base", default="current")
    args = ap.parse_args()

    base_dir = (args.snapshots / args.base).resolve()
    base_manifest = json.loads((base_dir / "manifest.json").read_text())
    data = json.loads((base_dir / "datasets.json").read_text())

    ids = {d["id"] for d in DERIVED + PAIR_DEFS}
    data["descriptors"] = [d for d in data["descriptors"] if d["id"] not in ids] + PAIR_DEFS + DERIVED
    got = 0
    for ds in data["datasets"]:
        status = ds.setdefault("status", {})
        new = derive(ds["values"])
        ds["values"].update(new)
        for k, v in new.items():
            if v is None:
                status[k] = (
                    "not_applicable: needs tree counts from both Methods"
                    if k == "tree_count_ratio"
                    else "not_applicable: needs both Methods' tree instances on the same points"
                )
            else:
                status.pop(k, None)
        got += new["tree_count_ratio"] is not None

    core = {"builder": BUILDER, "base": base_manifest["id"]}
    snap_id = f"{dt.date.today().isoformat()}-{hashlib.sha256(json.dumps(core, sort_keys=True).encode()).hexdigest()[:4]}"
    out = args.snapshots / snap_id
    out.mkdir(parents=True, exist_ok=True)
    for f in base_dir.iterdir():
        if f.is_file() and f.name not in ("datasets.json", "manifest.json"):
            shutil.copy2(f, out / f.name)
    (out / "datasets.json").write_text(json.dumps(data, separators=(",", ":")))
    manifest = {
        **{k: v for k, v in base_manifest.items() if k not in ("id", "created_at", "builder")},
        "id": snap_id,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "builder": f"{base_manifest.get('builder')}+{BUILDER}",
        "base": base_manifest["id"],
        "derived": [d["id"] for d in PAIR_DEFS + DERIVED],
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    current = args.snapshots / "current"
    if current.is_symlink() or current.exists():
        current.unlink()
    current.symlink_to(snap_id)
    print(f"{snap_id}: tree count ratio for {got} of {len(data['datasets'])} Datasets")
    for d in PAIR_DEFS:
        print(f"  {d['id']}: {sum(ds['values'].get(d['id']) is not None for ds in data['datasets'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
