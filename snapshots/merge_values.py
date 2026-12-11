#!/usr/bin/env python3
"""Add the descriptor values computed on geos to a snapshot.

The values are the per-Dataset files `descriptors.package_runner` writes on geos:

    rsync -a geos:/mnt/data/3dtrees/explore/values/ data/values/ --exclude '*.tmp'
    .venv/bin/python snapshots/merge_values.py --snapshots data/snapshots --base current --values data/values

Every numeric descriptor of the registry becomes a snapshot descriptor, one per Method variant.
When the base already holds an estimate under the same id from `metadata.json` (point density
and stem density over the bounding box), the computed value takes the id and the estimate is
kept as `<id>_bbox`. A value that is not `ok` is None, and `status` says why.

Writes a new frozen snapshot (its id hashes the base and the values) and points `current` at
it; the base is left as it is. Needs the `descriptors` package for labels and units.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import shutil
from collections import Counter
from pathlib import Path

from descriptors.registry import definitions

BUILDER = "values-2"

CATEGORY = {
    "acquisition": "Acquisition",
    "canopy": "Canopy structure",
    "terrain": "Terrain",
    "quality": "Quality",
    "trees": "Trees",
    "agreement": "Method agreement",
}
METHOD = {
    "segmentanytree": "SegmentAnyTree",
    "forestmamba": "ForestMamba",
    "raycloudtools": "RayCloudTools",
    "contributed": "contributed",
}
NUMERIC = {"int", "float", "number", "integer"}
# Already in the snapshot with the same meaning and value (the package's point count).
SAME = {"point_count"}
# Clearer next to descriptors the base already has.
LABEL = {"canopy_height_p95": "Canopy height p95 (canopy model)"}
# Spread over orders of magnitude: shown on a log axis.
MIN_VARIANT_VALUES = 10
SKEWED = {"footprint_area_ha", "point_density_m2", "stem_density_per_ha"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--base", default="current")
    ap.add_argument("--values", type=Path, required=True)
    args = ap.parse_args()

    base_dir = (args.snapshots / args.base).resolve()
    base_manifest = json.loads((base_dir / "manifest.json").read_text())
    data = json.loads((base_dir / "datasets.json").read_text())

    defs = {
        d.name: d
        for d in definitions()
        if d.name not in SAME and (d.value_type in NUMERIC or d.unit not in (None, ""))
    }

    files = sorted(args.values.glob("*.json"))
    values: dict[str, dict] = {}
    digest = hashlib.sha256()
    for f in files:
        raw = f.read_bytes()
        digest.update(f.name.encode() + raw)
        body = json.loads(raw)
        values[str(body["dataset_id"])] = body

    # Every key (descriptor + variant) seen in any Dataset, in registry order.
    order = list(defs)
    keys: dict[str, tuple[str, str]] = {}
    for body in values.values():
        for v in body["values"]:
            if v["descriptor"] in defs:
                keys.setdefault(v["key"], (v["descriptor"], v["variant"]))
    keys = dict(sorted(keys.items(), key=lambda kv: (order.index(kv[1][0]), kv[1][1])))
    # A Method variant with values for only a handful of Datasets (RayCloudTools stem density:
    # production has its segment diagnostics for 2) would only add empty charts and pickers.
    ok = Counter(v["key"] for b in values.values() for v in b["values"] if v["status"] == "ok")
    keys = {k: kv for k, kv in keys.items() if not kv[1] or ok[k] >= MIN_VARIANT_VALUES}

    existing = {x["id"]: x for x in data["descriptors"]}
    # A descriptor an earlier merge added is updated in place; only metadata
    # estimates under the same id are kept as `_bbox`.
    renamed = [k for k in keys if k in existing and not existing[k].get("computed")]
    for k in renamed:
        old = existing[k]
        name, _, variant = k.partition("[")
        old["id"] = f"{name}_bbox" + (f"[{variant}" if variant else "")
        head, paren, tail = old["label"].partition(" (")
        old["label"] = f"{head}, bounding box" + (f" ({tail}" if paren else "")

    new_defs = []
    for key, (name, variant) in keys.items():
        d = defs[name]
        label = LABEL.get(name, d.label) + (f" ({METHOD.get(variant, variant)})" if variant else "")
        new_defs.append({
            "id": key,
            "label": label,
            "unit": d.unit or "",
            "basis": d.basis if d.basis in ("acquisition", "geometric", "method", "external", "reference") else "geometric",
            "category": CATEGORY.get(d.category, d.category.title()),
            "skewed": name in SKEWED,
            "computed": True,
            "description": d.description,
        })
    for d in new_defs:
        if d["id"] in existing and existing[d["id"]].get("computed"):
            existing[d["id"]].clear()
            existing[d["id"]].update(d)
        else:
            data["descriptors"].append(d)

    counts: Counter = Counter()
    for ds in data["datasets"]:
        vals, status = ds["values"], ds.setdefault("status", {})
        for k in renamed:
            new_id = existing[k]["id"]
            vals[new_id] = vals.pop(k, None)
            if k in status:
                status[new_id] = status.pop(k)
        body = values.get(str(ds["id"]))
        got = {v["key"]: v for v in body["values"]} if body else {}
        # A Method with values from the production clouds (RayCloudTools) joins the Dataset's Methods.
        methods = ds.setdefault("methods", [])
        for v in got.values():
            if v["variant"] and v["status"] == "ok" and v["variant"] not in methods and v["variant"] in METHOD:
                methods.append(v["variant"])
        for key in keys:
            v = got.get(key)
            if v and v["status"] == "ok" and isinstance(v["value"], (int, float)) and not isinstance(v["value"], bool):
                vals[key] = float(v["value"])
                counts[(key, "ok")] += 1
            else:
                vals[key] = None
                why = f"{v['status']}: {v['message'] or ''}".rstrip(": ") if v else (
                    "not computed: no values file" if not body else "not_applicable: Method not on this Dataset"
                )
                status[key] = why
                counts[(key, why.split(":")[0])] += 1

    values_sha = digest.hexdigest()
    core = {"builder": BUILDER, "base": base_manifest["id"], "values_sha256": values_sha}
    snap_id = f"{dt.date.today().isoformat()}-{hashlib.sha256(json.dumps(core, sort_keys=True).encode()).hexdigest()[:4]}"
    out = args.snapshots / snap_id
    out.mkdir(parents=True, exist_ok=True)
    # Everything else in the base (world references, AlphaEarth outputs) carries over unchanged.
    for f in base_dir.iterdir():
        if f.is_file() and f.name not in ("datasets.json", "manifest.json"):
            shutil.copy2(f, out / f.name)
    (out / "datasets.json").write_text(json.dumps(data, separators=(",", ":")))
    code_versions = sorted({b.get("code_version") for b in values.values()})
    manifest = {
        **{k: v for k, v in base_manifest.items() if k not in ("id", "created_at", "builder")},
        "id": snap_id,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "builder": f"{base_manifest.get('builder')}+{BUILDER}",
        "base": base_manifest["id"],
        "values": {
            "path": str(args.values),
            "source": "geos:/mnt/data/3dtrees/explore/values",
            "sha256": values_sha,
            "files": len(files),
            "code_versions": code_versions,
            "renamed": {k: existing[k]["id"] for k in renamed},
        },
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    current = args.snapshots / "current"
    if current.is_symlink() or current.exists():
        current.unlink()
    current.symlink_to(snap_id)

    print(f"{snap_id}: {len(values)} values files, {len(new_defs)} descriptors added, renamed {renamed}")
    for key in keys:
        print(f"  {key}: " + ", ".join(f"{s} {n}" for (k, s), n in sorted(counts.items()) if k == key))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
