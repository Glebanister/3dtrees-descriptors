#!/usr/bin/env python3
"""Build a metadata snapshot of the public single-file Datasets on geos.

Stage 1 of the explore site: Dataset Record fields plus cheap descriptors
from the COPC header (bounding box). Heavy descriptors come later from the
extractor package. Standard library only: geos has a bare python3.

    python3 build_metadata.py --out /mnt/data/3dtrees/explore/snapshots \
        /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc

Writes <out>/<id>/datasets.json and manifest.json, then points <out>/current at it.
The snapshot is read-only once built.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import stat
import struct
import sys
from pathlib import Path

BUILDER_VERSION = "metadata-2"

# Both statuses mean the Method's labels are in the COPC file.
METHOD_AVAILABLE = {"available", "verified_from_full_copc_unique_positive_labels"}

DESCRIPTORS = [
    # id, label, unit, basis, category, skewed
    ("point_count", "Point count", "points", "acquisition", "Acquisition", True),
    ("bbox_area_ha", "Bounding-box area", "ha", "geometric", "Acquisition", True),
    ("point_density_m2", "Point density", "pts/m²", "geometric", "Acquisition", True),
    ("height_range_m", "Height range", "m", "geometric", "Canopy structure", True),
    ("acquisition_year", "Acquisition year", "", "acquisition", "Acquisition", False),
    ("tree_count[segmentanytree]", "Trees (SegmentAnyTree)", "trees", "method", "Trees", True),
    ("tree_count[forestmamba]", "Trees (ForestMamba)", "trees", "method", "Trees", True),
    ("stem_density_per_ha[segmentanytree]", "Stem density (SegmentAnyTree)", "trees/ha", "method", "Trees", True),
    ("stem_density_per_ha[forestmamba]", "Stem density (ForestMamba)", "trees/ha", "method", "Trees", True),
    ("canopy_occlusion_percent", "Canopy occlusion (audit)", "%", "acquisition", "Quality", False),
    ("understory_occlusion_percent", "Understory occlusion (audit)", "%", "acquisition", "Quality", False),
]


def read_copc_bounds(path: Path) -> dict | None:
    """Min/max XYZ from the LAS 1.4 public header (bytes 179-226)."""
    try:
        with open(path, "rb") as f:
            head = f.read(227)
        if head[:4] != b"LASF":
            return None
        max_x, min_x, max_y, min_y, max_z, min_z = struct.unpack("<6d", head[179:227])
        return {"dx": max_x - min_x, "dy": max_y - min_y, "dz": max_z - min_z,
                "geographic": abs(max_x) <= 180 and abs(max_y) <= 90 and (max_x - min_x) < 1}
    except OSError:
        return None


def num(v):
    try:
        return None if v is None or v == "" else float(v)
    except (TypeError, ValueError):
        return None


def build_record(pkg: Path, ds_dir: Path, meta: dict) -> dict:
    copc = meta.get("copc") or {}
    bounds = read_copc_bounds(ds_dir / copc.get("file_name", f"{ds_dir.name}.copc.laz"))
    year = None
    if meta.get("acquisition_date"):
        try:
            year = int(str(meta["acquisition_date"])[:4])
        except ValueError:
            pass

    point_count = num(meta.get("point_count")) or num(copc.get("point_count"))
    values: dict[str, float | None] = {k[0]: None for k in DESCRIPTORS}
    status: dict[str, str] = {}

    values["point_count"] = point_count
    values["acquisition_year"] = year
    if bounds and not bounds["geographic"] and bounds["dx"] > 0 and bounds["dy"] > 0:
        area_m2 = bounds["dx"] * bounds["dy"]
        values["bbox_area_ha"] = area_m2 / 10_000
        values["point_density_m2"] = point_count / area_m2 if point_count else None
        values["height_range_m"] = bounds["dz"]
    else:
        reason = "no COPC header" if not bounds else "coordinates are geographic or degenerate"
        for k in ("bbox_area_ha", "point_density_m2", "height_range_m"):
            status[k] = "not_applicable: " + reason

    for method in ("segmentanytree", "forestmamba"):
        if meta.get(f"{method}_count_status") in METHOD_AVAILABLE:
            n = num(meta.get(f"{method}_instance_count"))
            values[f"tree_count[{method}]"] = n
            area = values["bbox_area_ha"]
            values[f"stem_density_per_ha[{method}]"] = n / area if (n is not None and area) else None
        else:
            status[f"tree_count[{method}]"] = f"not_applicable: no {method} output"
            status[f"stem_density_per_ha[{method}]"] = f"not_applicable: no {method} output"

    for k in ("canopy_occlusion_percent", "understory_occlusion_percent"):
        values[k] = num(meta.get(k))

    return {
        "id": int(meta["dataset_id"]),
        "uuid": meta.get("dataset_uuid"),
        "title": meta.get("title"),
        "collection": meta.get("collection_name"),
        "collection_id": meta.get("collection_id"),
        "description": (meta.get("description") or "")[:400],
        "authors": meta.get("author_display"),
        "license": meta.get("license_spdx_id"),
        "acquisition_date": meta.get("acquisition_date"),
        "platform": meta.get("platform") or "unknown",
        "sensor": meta.get("sensor_type"),
        "scan_pattern": meta.get("scan_pattern"),
        "lon": num(meta.get("map_longitude_wgs84")),
        "lat": num(meta.get("map_latitude_wgs84")),
        "location_tier": meta.get("location_tier") or "no_location",
        "location_quality": meta.get("map_location_quality"),
        "coordinate_accuracy": meta.get("coordinate_accuracy"),
        "crs_validation": meta.get("crs_validation_status"),
        "methods": [m for m in ("segmentanytree", "forestmamba")
                    if meta.get(f"{m}_count_status") in METHOD_AVAILABLE],
        "research_grade": bool(meta.get("research_grade")),
        "audit_grade": meta.get("audit_final_grade"),
        "tags": sorted(set((meta.get("characteristic_tags") or []) + (meta.get("system_type_tags") or []))),
        "preprocessing": meta.get("preprocessing_steps") or [],
        "copc_size_bytes": copc.get("size_bytes"),
        "package": pkg.name,
        "values": values,
        "status": status,
    }


def file_digest(path: Path) -> dict:
    st = path.stat()
    return {"path": str(path), "size": st.st_size, "mtime": int(st.st_mtime),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("packages", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    records, inputs = [], []
    for pkg in args.packages:
        # The package manifests cover every COPC file by SHA-256; hashing them pins the inputs.
        inputs += [file_digest(pkg / n) for n in ("manifest.json", "dataset_index.csv")]
        dirs = sorted((d for d in pkg.iterdir() if d.is_dir() and d.name.isdigit()), key=lambda d: int(d.name))
        for i, ds_dir in enumerate(dirs):
            meta_path = ds_dir / "metadata.json"
            if not meta_path.exists():
                continue
            records.append(build_record(pkg, ds_dir, json.loads(meta_path.read_text())))
            if i % 200 == 0:
                print(f"{pkg.name}: {i}/{len(dirs)}", file=sys.stderr)

    seen = {}
    for r in records:
        seen.setdefault(r["id"], r)  # first package wins on a duplicate id
    records = sorted(seen.values(), key=lambda r: r["id"])

    manifest_core = {"builder": BUILDER_VERSION, "inputs": [{k: v for k, v in i.items() if k != "mtime"} for i in inputs]}
    digest = hashlib.sha256(json.dumps(manifest_core, sort_keys=True).encode()).hexdigest()[:4]
    snap_id = f"{dt.date.today().isoformat()}-{digest}"
    out = args.out / snap_id
    if out.exists():
        print(f"snapshot {snap_id} already exists; nothing to do", file=sys.stderr)
        return 0
    out.mkdir(parents=True)

    descriptors = [dict(zip(("id", "label", "unit", "basis", "category", "skewed"), d)) for d in DESCRIPTORS]
    (out / "datasets.json").write_text(json.dumps({"descriptors": descriptors, "datasets": records}, separators=(",", ":")))
    manifest = {"id": snap_id, "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                "dataset_count": len(records), **manifest_core, "input_files": inputs}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    for p in out.iterdir():
        p.chmod(stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
    current = args.out / "current"
    if current.is_symlink() or current.exists():
        current.unlink()
    current.symlink_to(snap_id)
    print(f"built {snap_id}: {len(records)} Datasets -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
