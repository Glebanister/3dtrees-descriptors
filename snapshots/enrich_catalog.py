#!/usr/bin/env python3
"""Add live-catalogue fields (biome, ecoregion, country, regions, products, funders) to a snapshot.

The fields come from the 3Dtrees STAC catalogue, fetched with the 3dtrees CLI:

    3dtrees search --max-items 10000 --json > data/stac/items.jsonl
    python3 snapshots/enrich_catalog.py --snapshots data/snapshots --base current --stac data/stac/items.jsonl

Writes a new frozen snapshot (its id hashes the base snapshot and the STAC file) and points
`current` at it. The base snapshot is left as it is. Stdlib only.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path

BUILDER = "catalog-1"

# STAC property -> snapshot field. Missing items get None, and status says why.
FIELDS = {
    "3dtrees:biome": "biome",
    "3dtrees:ecoregion": "ecoregion",
    "3dtrees:country": "country",
    "3dtrees:admin_1": "admin_1",
    "3dtrees:admin_2": "admin_2",
    "3dtrees:location_source": "location_source",
}


def funders(props: dict) -> list[str]:
    out = []
    for f in props.get("3dtrees:funding") or []:
        name = f.get("funder") if isinstance(f, dict) else None
        if name and name not in out:
            out.append(name)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--base", default="current")
    ap.add_argument("--stac", type=Path, required=True)
    args = ap.parse_args()

    base_dir = (args.snapshots / args.base).resolve()
    base_manifest = json.loads((base_dir / "manifest.json").read_text())
    data = json.loads((base_dir / "datasets.json").read_text())

    items = {}
    for line in args.stac.read_text().splitlines():
        if not line.startswith("{"):
            continue
        it = json.loads(line)
        if "properties" in it:
            items[str(it["id"])] = it["properties"]

    found = 0
    for d in data["datasets"]:
        props = items.get(str(d["id"]))
        if props is not None:
            found += 1
        for src, dst in FIELDS.items():
            d[dst] = props.get(src) if props else None
        d["product_types"] = (props.get("3dtrees:product_types") or []) if props else []
        d["deliveries"] = (props.get("3dtrees:deliveries") or []) if props else []
        d["funders"] = funders(props) if props else []
        d["in_live_catalogue"] = props is not None

    stac_sha = hashlib.sha256(args.stac.read_bytes()).hexdigest()
    core = {"builder": BUILDER, "base": base_manifest["id"], "stac_sha256": stac_sha}
    digest = hashlib.sha256(json.dumps(core, sort_keys=True).encode()).hexdigest()[:4]
    snap_id = f"{dt.date.today().isoformat()}-{digest}"
    out = args.snapshots / snap_id
    out.mkdir(parents=True, exist_ok=True)
    (out / "datasets.json").write_text(json.dumps(data, separators=(",", ":")))
    manifest = {
        **{k: v for k, v in base_manifest.items() if k not in ("id", "created_at", "builder")},
        "id": snap_id,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "builder": f"{base_manifest.get('builder')}+{BUILDER}",
        "base": base_manifest["id"],
        "stac": {"path": str(args.stac), "sha256": stac_sha, "items": len(items), "matched": found},
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    current = args.snapshots / "current"
    if current.is_symlink() or current.exists():
        current.unlink()
    current.symlink_to(snap_id)
    print(f"{snap_id}: {found} of {len(data['datasets'])} Datasets found in the live catalogue")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
