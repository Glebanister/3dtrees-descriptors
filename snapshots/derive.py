#!/usr/bin/env python3
"""Add descriptors derived from other descriptors already in a snapshot.

Run after `merge_values.py`:

    python3 snapshots/derive.py --snapshots data/snapshots --base current

Today: how far the two Methods' tree counts are apart, as a ratio (not a difference: the gap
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

BUILDER = "derive-2"

A, B = "segmentanytree", "forestmamba"
COUNT = "tree_count[{}]"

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
    {
        "id": "tree_count_mean",
        "label": "Trees found (mean of the two Methods)",
        "unit": "trees",
        "basis": "method",
        "category": "Method agreement",
        "skewed": True,
        "computed": True,
        "description": "Mean of the tree counts from SegmentAnyTree and ForestMamba: the size a count ratio is measured at.",
    },
]


def derive(values: dict) -> dict[str, float | None]:
    a, b = values.get(COUNT.format(A)), values.get(COUNT.format(B))
    if a is None or b is None:
        return {"tree_count_ratio": None, "tree_count_mean": None}
    return {
        "tree_count_ratio": round((a + 1) / (b + 1), 4),
        "tree_count_mean": round((a + b) / 2, 1),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--base", default="current")
    args = ap.parse_args()

    base_dir = (args.snapshots / args.base).resolve()
    base_manifest = json.loads((base_dir / "manifest.json").read_text())
    data = json.loads((base_dir / "datasets.json").read_text())

    ids = {d["id"] for d in DERIVED}
    data["descriptors"] = [d for d in data["descriptors"] if d["id"] not in ids] + DERIVED
    got = 0
    for ds in data["datasets"]:
        status = ds.setdefault("status", {})
        new = derive(ds["values"])
        ds["values"].update(new)
        for k, v in new.items():
            if v is None:
                status[k] = "not_applicable: needs tree counts from both Methods"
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
        "derived": [d["id"] for d in DERIVED],
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    current = args.snapshots / "current"
    if current.is_symlink() or current.exists():
        current.unlink()
    current.symlink_to(snap_id)
    print(f"{snap_id}: tree count ratio for {got} of {len(data['datasets'])} Datasets")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
