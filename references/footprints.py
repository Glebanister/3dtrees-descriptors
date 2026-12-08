#!/usr/bin/env python3
"""Turn footprint inputs from geos into WGS84 polygons for Earth Engine (3DT-3421).

Most COPC headers have no usable CRS, so a footprint is the header's bounding box
(width x height in metres) centred on the Dataset's recorded location. At the 30 m
resolution of the reference maps the box orientation does not matter.

* Verified locations: the header box (at least 30 x 30 m, one map pixel).
* Approximate locations: a 1 km square, or the header box if larger; flagged.
* No location: left out.

    .venv/bin/python references/footprints.py --inputs data/references/footprints.jsonl \
        --snapshot data/snapshots/current --out data/references/footprints.geojson
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

MIN_SIDE_M = 30
APPROX_SIDE_M = 1000


def box(lon: float, lat: float, w: float, h: float) -> list[list[list[float]]]:
    dlat = h / 2 / 111_320
    dlon = w / 2 / (111_320 * max(math.cos(math.radians(lat)), 0.01))
    return [[[lon - dlon, lat - dlat], [lon + dlon, lat - dlat], [lon + dlon, lat + dlat],
             [lon - dlon, lat + dlat], [lon - dlon, lat - dlat]]]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--inputs", type=Path, required=True)
    ap.add_argument("--snapshot", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    heads = {r["id"]: r for r in map(json.loads, args.inputs.read_text().splitlines())}
    feats = []
    for d in json.loads((args.snapshot / "datasets.json").read_text())["datasets"]:
        if d["lon"] is None or d["lat"] is None or d["location_tier"] == "no_location":
            continue
        h = heads.get(d["id"], {})
        b = h.get("bounds")
        w, hh = (b[2] - b[0], b[3] - b[1]) if b else (0, 0)
        if not (0 < w < 50_000 and 0 < hh < 50_000):  # degenerate or geographic units
            side = math.sqrt((h.get("values") or {}).get("footprint_area_ha") or 0) * 100
            w = hh = side
        approximate = d["location_tier"] != "crs_verified_core"
        if approximate:
            w, hh = max(w, APPROX_SIDE_M), max(hh, APPROX_SIDE_M)
        w, hh = max(w, MIN_SIDE_M), max(hh, MIN_SIDE_M)
        feats.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": box(d["lon"], d["lat"], w, hh)},
            "properties": {"id": d["id"], "approximate": approximate, "width_m": round(w, 1),
                           "height_m": round(hh, 1),
                           "canopy_height_p95": (h.get("values") or {}).get("canopy_height_p95"),
                           "footprint_area_ha": (h.get("values") or {}).get("footprint_area_ha")},
        })
    args.out.write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    print(f"{len(feats)} footprints ({sum(f['properties']['approximate'] for f in feats)} approximate)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
