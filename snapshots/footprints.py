#!/usr/bin/env python3
"""Footprint inputs per Dataset for the world reference comparison (3DT-3421).

Reads only small things on geos: the COPC public header and VLRs (bounds and CRS), the
audit AOI polygon from metadata.json, and two descriptor values (canopy height p95,
footprint area). Prints one JSON line per Dataset to stdout, so nothing is written on geos:

    ssh geos python3 - --values /mnt/data/3dtrees/explore/values \
        /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc \
        < snapshots/footprints.py > data/references/footprints.jsonl

Reprojection to WGS84 happens later on the laptop (`snapshots/world_references.py`),
because geos has no pyproj. Standard library only.
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

VALUE_KEYS = ("canopy_height_p95", "footprint_area_ha", "canopy_cover")


def read_header(path: Path) -> dict:
    """Bounds and CRS (WKT or GeoKey EPSG) from a LAS 1.4 / COPC file."""
    out: dict = {}
    with open(path, "rb") as f:
        head = f.read(375)
        if head[:4] != b"LASF":
            return {"error": "not a LAS file"}
        header_size, = struct.unpack("<H", head[94:96])
        n_vlr, = struct.unpack("<I", head[100:104])
        max_x, min_x, max_y, min_y, max_z, min_z = struct.unpack("<6d", head[179:227])
        out["bounds"] = [min_x, min_y, max_x, max_y]
        out["z"] = [min_z, max_z]
        f.seek(header_size)
        for _ in range(n_vlr):
            vh = f.read(54)
            if len(vh) < 54:
                break
            user = vh[2:18].rstrip(b"\0").decode("ascii", "replace")
            rid, length = struct.unpack("<HH", vh[18:22])
            body = f.read(length)
            if user != "LASF_Projection":
                continue
            if rid == 2112:
                out["wkt"] = body.rstrip(b"\0").decode("utf-8", "replace")
            elif rid == 34735 and len(body) >= 8:
                keys = struct.unpack(f"<{len(body) // 2}H", body[: len(body) // 2 * 2])
                for i in range(1, keys[3] + 1):
                    key, loc, _, val = keys[4 * i: 4 * i + 4]
                    if key in (3072, 2048) and loc == 0:  # projected / geographic CRS
                        out["geokey_epsg"] = val
    return out


def num(v):
    try:
        return None if v is None or v == "" else float(v)
    except (TypeError, ValueError):
        return None


def values_for(values_dir: Path | None, ds_id: int) -> dict:
    if not values_dir:
        return {}
    p = values_dir / f"{ds_id}.json"
    if not p.exists():
        return {}
    rows = json.loads(p.read_text()).get("values") or []
    return {r["key"]: r.get("value") for r in rows if r.get("key") in VALUE_KEYS and r.get("status") == "ok"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("packages", nargs="+", type=Path)
    ap.add_argument("--values", type=Path)
    args = ap.parse_args()

    n = 0
    for pkg in args.packages:
        for ds_dir in sorted(p for p in pkg.iterdir() if p.is_dir() and p.name.isdigit()):
            meta_path = ds_dir / "metadata.json"
            if not meta_path.exists():
                continue
            meta = json.loads(meta_path.read_text())
            ds_id = int(meta["dataset_id"])
            copc = meta.get("copc") or {}
            rec = {
                "id": ds_id,
                "package": pkg.name,
                "source_epsg": meta.get("source_epsg"),
                "point_coordinate_crs": meta.get("point_coordinate_crs"),
                "aoi_wgs84": meta.get("audit_aoi_geometry_wgs84"),
                "lon": num(meta.get("map_longitude_wgs84")),
                "lat": num(meta.get("map_latitude_wgs84")),
            }
            try:
                rec.update(read_header(ds_dir / copc.get("file_name", f"{ds_dir.name}.copc.laz")))
            except OSError as e:
                rec["error"] = str(e)
            rec["values"] = values_for(args.values, ds_id)
            print(json.dumps(rec), flush=True)
            n += 1
    print(f"{n} Datasets", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
