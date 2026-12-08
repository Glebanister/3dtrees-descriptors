#!/usr/bin/env python3
"""Compare the Catalog with world reference maps and write a new snapshot (3DT-3421).

Inputs: a sample run (`references/sample.py`: world.csv, footprints.csv, lookups.json,
sources.json), the footprints GeoJSON and a base snapshot. We compare map with map: the
map's value at our footprints against the map's value at world forest points.

Per variable, per weighting (Datasets, scanned area, Collections) and per location setting
(verified only, verified + approximate): our share vs world share per bin, the
representation ratio (ours / world), Jensen-Shannon divergence and the worst bins. Plus
ranked under-represented combinations and a location check (our LiDAR canopy height p95
vs the ETH map). Writes references.json and adds map values to datasets.json.

With --alphaearth (a run of `references/alphaearth.py`), the AlphaEarth forest type is one
more variable, and the snapshot also gets the 2D projection, coverage per world point and the
coverage raster (alphaearth_coverage.png) (3DT-3422).

    .venv/bin/python references/compare.py --run data/references/run-2 \
        --footprints data/references/footprints.geojson --snapshots data/snapshots --base current \
        --alphaearth data/references/alphaearth-1
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import itertools
import json
import math
import struct
import zlib
from collections import defaultdict
from pathlib import Path

BUILDER = "references-1"

# Numeric variables: bin edges (last bin is open). Categorical ones are mapped to names.
EDGES = {
    "canopy_height": [0, 5, 10, 15, 20, 25, 30, 40],
    "tree_cover": [0, 30, 40, 50, 60, 70, 80, 90],
    "stem_density_ha": [0, 100, 250, 500, 1000, 2000, 4000],
    "temp_mean_c": [-15, -5, 0, 5, 10, 15, 20, 25],
    "precip_mm": [0, 250, 500, 1000, 1500, 2000, 3000, 4000],
    "elevation_m": [0, 250, 500, 1000, 1500, 2000, 3000],
    "slope_deg": [0, 2, 5, 10, 15, 20, 30],
}
VARIABLES = {
    "biome": ("Biome", "RESOLVE Ecoregions 2017", ""),
    "ecoregion": ("Ecoregion", "RESOLVE Ecoregions 2017", ""),
    "region": ("World region", "LSIB 2017 (US Department of State)", ""),
    "country": ("Country", "FAO GAUL 2015", ""),
    "canopy_height": ("Canopy height", "ETH global canopy height 2020 (Lang et al. 2023)", "m"),
    "tree_cover": ("Tree cover 2000", "Hansen Global Forest Change", "%"),
    "stem_density_ha": ("Stem density", "Crowther et al. 2015", "trees/ha"),
    "temp_mean_c": ("Mean annual temperature", "WorldClim 1.4 bio01", "°C"),
    "precip_mm": ("Annual precipitation", "WorldClim 1.4 bio12", "mm"),
    "elevation_m": ("Elevation", "Copernicus DEM GLO-30", "m"),
    "slope_deg": ("Slope", "Copernicus DEM GLO-30", "°"),
    "alphaearth_type": ("AlphaEarth forest type", "AlphaEarth Satellite Embedding, k-means on world forest", ""),
}
# Where each map comes from. Keys match sample.py's sources.json, which records the exact
# Earth Engine asset each run read. Licences checked 8 Dec 2026 on each provider's terms.
SOURCES = {
    "hansen": {
        "name": "Hansen Global Forest Change v1.13 (tree cover 2000)",
        "citation": "Hansen, M. C. et al. (2013). High-resolution global maps of 21st-century forest cover change. Science 342, 850–853.",
        "doi": "10.1126/science.1244693",
        "url": "https://glad.earthengine.app/view/global-forest-change",
        "licence": "CC BY 4.0",
    },
    "resolve": {
        "name": "RESOLVE Ecoregions 2017",
        "citation": "Dinerstein, E. et al. (2017). An ecoregion-based approach to protecting half the terrestrial realm. BioScience 67, 534–545.",
        "doi": "10.1093/biosci/bix014",
        "url": "https://ecoregions.appspot.com/",
        "licence": "CC BY 4.0",
    },
    "eth": {
        "name": "ETH Global Canopy Height 2020 (10 m)",
        "citation": "Lang, N., Jetz, W., Schindler, K. & Wegner, J. D. (2023). A high-resolution canopy height model of the Earth. Nature Ecology & Evolution 7, 1778–1789.",
        "doi": "10.1038/s41559-023-02206-6",
        "url": "https://langnico.github.io/globalcanopyheight/",
        "licence": "CC BY 4.0",
    },
    "gaul": {
        "name": "FAO GAUL 2015, level 0",
        "citation": "FAO (2015). Global Administrative Unit Layers (GAUL) 2015. Food and Agriculture Organization of the United Nations.",
        "url": "https://developers.google.com/earth-engine/datasets/catalog/FAO_GAUL_2015_level0",
        "licence": "FAO GAUL licence: noncommercial use, no redistribution of the data",
    },
    "lsib": {
        "name": "LSIB Simplified 2017",
        "citation": "US Department of State, Office of the Geographer (2017). Large Scale International Boundaries (LSIB), simplified.",
        "url": "https://developers.google.com/earth-engine/datasets/catalog/USDOS_LSIB_SIMPLE_2017",
        "licence": "Public domain (US Government)",
    },
    "worldclim": {
        "name": "WorldClim 1.4 bioclimatic variables",
        "citation": "Hijmans, R. J., Cameron, S. E., Parra, J. L., Jones, P. G. & Jarvis, A. (2005). Very high resolution interpolated climate surfaces for global land areas. International Journal of Climatology 25, 1965–1978.",
        "doi": "10.1002/joc.1276",
        "url": "https://www.worldclim.org/data/v1.4/worldclim14.html",
        "licence": "CC BY-SA 4.0",
    },
    "dem": {
        "name": "Copernicus DEM GLO-30",
        "citation": "European Space Agency & Airbus (2022). Copernicus DEM GLO-30.",
        "doi": "10.5270/ESA-c5d3d65",
        "url": "https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM",
        "licence": "Copernicus WorldDEM-30 licence: free; © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
    },
    "crowther": {
        "name": "Global tree density map",
        "citation": "Crowther, T. W. et al. (2015). Mapping tree density at a global scale. Nature 525, 201–205.",
        "doi": "10.1038/nature14967",
        "url": "https://elischolar.library.yale.edu/yale_fes_data/1/",
        "licence": "see the data page",
    },
    "alphaearth": {
        "name": "Google Satellite Embedding V1 annual (AlphaEarth Foundations)",
        "citation": "Brown, C. F. et al. (2025). AlphaEarth Foundations: An embedding field model for accurate and efficient global mapping from sparse label data. arXiv:2507.22291.",
        "doi": "10.48550/arXiv.2507.22291",
        "url": "https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_SATELLITE_EMBEDDING_V1_ANNUAL",
        "licence": "CC BY 4.0; attribution: The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind.",
    },
    "earthengine": {
        "name": "Google Earth Engine (how every map was read)",
        "citation": "Gorelick, N. et al. (2017). Google Earth Engine: planetary-scale geospatial analysis for everyone. Remote Sensing of Environment 202, 18–27.",
        "doi": "10.1016/j.rse.2017.06.031",
        "url": "https://earthengine.google.com/",
        "licence": "Earth Engine terms of service",
    },
}
VARIABLE_SOURCE = {
    "biome": "resolve", "ecoregion": "resolve", "region": "lsib", "country": "gaul",
    "canopy_height": "eth", "tree_cover": "hansen", "stem_density_ha": "crowther",
    "temp_mean_c": "worldclim", "precip_mm": "worldclim", "elevation_m": "dem", "slope_deg": "dem",
    "alphaearth_type": "alphaearth",
}


def sources_used(run_sources: dict, keys) -> dict:
    """Source records for some keys, with the Earth Engine asset this run actually read."""
    out = {}
    for k in keys:
        rec = dict(SOURCES[k])
        if isinstance(run_sources.get(k), str):
            rec["asset"] = run_sources[k]
        out[k] = rec
    return out


COMBO_VARS = ["biome", "region", "canopy_height", "temp_mean_c", "precip_mm", "elevation_m"]
WEIGHTS = ("datasets", "area", "collections")
LOCATIONS = ("verified", "all")
# Location check: flag when LiDAR and map p95 canopy heights disagree on both counts.
CHECK_ABS_M, CHECK_RATIO = 10.0, 2.0


def fnum(v):
    try:
        f = float(v)
        return None if math.isnan(f) else f
    except (TypeError, ValueError):
        return None


def bin_label(var: str, v: float) -> str:
    e = EDGES[var]
    if v < e[0]:
        return f"<{e[0]}"
    for lo, hi in zip(e, e[1:]):
        if v < hi:
            return f"{lo}–{hi}"
    return f"≥{e[-1]}"


def bin_order(var: str) -> list[str]:
    e = EDGES[var]
    return [f"<{e[0]}"] + [f"{lo}–{hi}" for lo, hi in zip(e, e[1:])] + [f"≥{e[-1]}"]


class Names:
    def __init__(self, lookups: dict):
        self.eco = {int(r[0]): (r[1], r[2]) for r in lookups["eco"]["list"]}
        self.biome_of_num: dict[int, str] = {}
        self.country = {int(r[0]): r[1] for r in lookups["country"]["list"]}
        self.region = lookups["region"]

    def row(self, r: dict) -> dict:
        """Map one sampled row (world point or footprint) to variable -> bin label."""
        out: dict[str, str | None] = {}
        eco = fnum(r.get("eco_id"))
        name, biome = self.eco.get(int(eco), (None, None)) if eco is not None else (None, None)
        out["ecoregion"], out["biome"] = name, biome
        if biome and fnum(r.get("biome_num")) is not None:
            self.biome_of_num[int(fnum(r["biome_num"]))] = biome
        c = fnum(r.get("country_code"))
        out["country"] = self.country.get(int(c)) if c is not None else None
        g = fnum(r.get("region_code"))
        out["region"] = self.region[int(g)] if g is not None and 0 <= int(g) < len(self.region) else None
        out["alphaearth_type"] = r.get("alphaearth_type")
        for var in EDGES:
            v = fnum(r.get("canopy_height_p95" if var == "canopy_height" and "canopy_height_p95" in r else var))
            out[var] = bin_label(var, v) if v is not None else None
        return out


def shares(rows: list[tuple[dict, float]], var: str) -> dict[str, float]:
    tot: dict[str, float] = defaultdict(float)
    for binned, w in rows:
        if binned.get(var) is not None:
            tot[binned[var]] += w
    s = sum(tot.values())
    return {k: v / s for k, v in tot.items()} if s else {}


def jsd(p: dict[str, float], q: dict[str, float]) -> float | None:
    if not p or not q:
        return None
    keys = set(p) | set(q)
    m = {k: (p.get(k, 0) + q.get(k, 0)) / 2 for k in keys}

    def kl(a):
        return sum(a[k] * math.log2(a[k] / m[k]) for k in a if a[k] > 0)
    return round((kl(p) + kl(q)) / 2, 4)


def compare_var(world: dict[str, float], ours: dict[str, float], var: str) -> dict:
    keys = [k for k in bin_order(var) if k in world or k in ours] if var in EDGES else \
        sorted(set(world) | set(ours), key=lambda k: -world.get(k, 0))
    bins = [{"bin": k, "world": round(world.get(k, 0), 5), "ours": round(ours.get(k, 0), 5),
             "ratio": round(ours.get(k, 0) / world[k], 3) if world.get(k) else None} for k in keys]
    worst = sorted((b for b in bins if b["world"] >= 0.01), key=lambda b: (b["ratio"], -b["world"]))[:5]
    return {"bins": bins, "jsd": jsd(world, ours), "worst": [b["bin"] for b in worst]}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", type=Path, required=True)
    ap.add_argument("--footprints", type=Path, required=True)
    ap.add_argument("--snapshots", type=Path, required=True)
    ap.add_argument("--base", default="current")
    ap.add_argument("--alphaearth", type=Path, help="run folder of references/alphaearth.py")
    args = ap.parse_args()

    names = Names(json.loads((args.run / "lookups.json").read_text()))
    sources = json.loads((args.run / "sources.json").read_text())
    world_raw = list(csv.DictReader((args.run / "world.csv").open()))
    foot_raw = {int(float(r["id"])): r for r in csv.DictReader((args.run / "footprints.csv").open())}
    fprops = {f["properties"]["id"]: f["properties"] for f in json.loads(args.footprints.read_text())["features"]}

    base_dir = (args.snapshots / args.base).resolve()
    base_manifest = json.loads((base_dir / "manifest.json").read_text())
    data = json.loads((base_dir / "datasets.json").read_text())
    have_density = any(fnum(r.get("stem_density_ha")) is not None for r in world_raw)
    variables = [v for v in VARIABLES if (v != "stem_density_ha" or have_density)
                 and (v != "alphaearth_type" or args.alphaearth)]
    ae = load_alphaearth(args.alphaearth, world_raw, foot_raw) if args.alphaearth else None
    combo_vars = COMBO_VARS + (["alphaearth_type"] if ae else [])
    if ae:
        ae["meta"]["types"] = name_types(world_raw, list(foot_raw.values()), names, ae["world_xy"])

    world = [(names.row(r), 1.0) for r in world_raw]

    # Our Datasets, with their three weights.
    coll_size: dict = defaultdict(int)
    for d in data["datasets"]:
        coll_size[d["collection_id"] or f"ds-{d['id']}"] += 1
    ours: list[dict] = []
    for d in data["datasets"]:
        raw = foot_raw.get(d["id"])
        fp = fprops.get(d["id"])
        ref: dict = {"approximate": None}
        if raw and fp:
            binned = names.row(raw)
            area = fp.get("footprint_area_ha") or d["values"].get("bbox_area_ha") or 0.0
            ours.append({"binned": binned, "platform": d["platform"], "approximate": fp["approximate"],
                         "w": {"datasets": 1.0, "area": float(area),
                               "collections": 1 / coll_size[d["collection_id"] or f"ds-{d['id']}"]}})
            lidar, mapped = fp.get("canopy_height_p95"), fnum(raw.get("canopy_height_p95"))
            check = None
            if lidar is not None and mapped is not None:
                diff = lidar - mapped
                bad = abs(diff) > CHECK_ABS_M and max(lidar, 1) / max(mapped, 1) not in _range(CHECK_RATIO)
                check = "suspect" if bad else "ok"
            ref = {
                "approximate": fp["approximate"],
                "biome": binned["biome"], "ecoregion": binned["ecoregion"],
                "country": binned["country"], "region": binned["region"],
                "location_check": check,
                "bins": {v: binned.get(v) for v in VARIABLES if binned.get(v) is not None},
            }
            d["values"]["map_canopy_height_p95"] = mapped
            d["values"]["lidar_canopy_height_p95"] = lidar
            d["values"]["map_tree_cover"] = fnum(raw.get("tree_cover"))
            d["values"]["map_temp_mean_c"] = fnum(raw.get("temp_mean_c"))
            d["values"]["map_precip_mm"] = fnum(raw.get("precip_mm"))
            d["values"]["map_elevation_m"] = fnum(raw.get("elevation_m"))
            d["values"]["map_slope_deg"] = fnum(raw.get("slope_deg"))
            if have_density:
                d["values"]["map_stem_density_ha"] = fnum(raw.get("stem_density_ha"))
            if ae:
                for k, v in ae["per_dataset"].get(d["id"], {}).items():
                    d["values"][k] = v
            d["values"]["canopy_height_gap_m"] = round(lidar - mapped, 2) if check else None
        else:
            why = "not_applicable: no location" if d["location_tier"] == "no_location" else "not_applicable: not sampled"
            for k in MAP_DESCRIPTORS + AE_DESCRIPTORS + [("lidar_canopy_height_p95",)]:
                d["values"][k[0]] = None
                d["status"][k[0]] = why
        d["reference"] = ref

    known = {x["id"] for x in data["descriptors"]}
    if "lidar_canopy_height_p95" not in known:
        data["descriptors"].append({"id": "lidar_canopy_height_p95", "label": "Canopy height p95 (LiDAR)", "unit": "m",
                                    "basis": "geometric", "category": "Canopy structure", "skewed": False})
    data["descriptors"] = [x for x in data["descriptors"] if x["id"] not in {k[0] for k in MAP_DESCRIPTORS}]
    data["descriptors"] += [{**dict(zip(("id", "label", "unit", "basis", "category", "skewed"), k[:6])),
                             "sources": list(k[6]), "source_records": sources_used(sources, k[6])}
                            for k in MAP_DESCRIPTORS if k[0] != "map_stem_density_ha" or have_density]
    if ae:
        data["descriptors"] = [x for x in data["descriptors"] if x["id"] not in {k[0] for k in AE_DESCRIPTORS}]
        data["descriptors"] += [{**dict(zip(("id", "label", "unit", "basis", "category", "skewed"), k[:6])),
                                 "sources": list(k[6]), "source_records": sources_used(sources, k[6])}
                                for k in AE_DESCRIPTORS]

    def pick(loc: str) -> list[dict]:
        return [o for o in ours if loc == "all" or not o["approximate"]]

    results: dict = {}
    for var in variables:
        w_share = shares(world, var)
        results[var] = {"label": VARIABLES[var][0], "reference": VARIABLES[var][1], "unit": VARIABLES[var][2],
                        "by": {loc: {wt: compare_var(w_share, shares([(o["binned"], o["w"][wt]) for o in pick(loc)], var), var)
                                     for wt in WEIGHTS} for loc in LOCATIONS}}

    combos: dict = {}
    for loc in LOCATIONS:
        for wt in WEIGHTS:
            sel = pick(loc)
            rows = []
            for a, b in itertools.combinations(combo_vars, 2):
                key = f"{a}×{b}"
                wj = shares([({key: f"{x[a]} | {x[b]}"} if x.get(a) and x.get(b) else {}, w) for x, w in world], key)
                oj = shares([({key: f"{o['binned'][a]} | {o['binned'][b]}"} if o["binned"].get(a) and o["binned"].get(b) else {},
                              o["w"][wt]) for o in sel], key)
                rows += [{"variables": [a, b], "bin": k, "world": round(v, 5), "ours": round(oj.get(k, 0), 5),
                          "missing": round(v - oj.get(k, 0), 5)} for k, v in wj.items() if v > oj.get(k, 0)]
            for a in combo_vars:  # variable x platform: each platform against the world
                ws = shares(world, a)
                for plat in sorted({o["platform"] for o in sel} - {"unknown"}):  # 42 Datasets, no platform
                    os_ = shares([(o["binned"], o["w"][wt]) for o in sel if o["platform"] == plat], a)
                    rows += [{"variables": [a, "platform"], "bin": f"{k} | {plat}", "world": round(v, 5),
                              "ours": round(os_.get(k, 0), 5), "missing": round(v - os_.get(k, 0), 5)}
                             for k, v in ws.items() if v > os_.get(k, 0)]
            combos.setdefault(loc, {})[wt] = sorted(rows, key=lambda r: -r["missing"])[:60]

    checked = [d for d in data["datasets"] if d["reference"].get("location_check")]
    references = {
        "world_points": len(world_raw),
        "forest_definition": f"Hansen tree cover 2000 ≥ {sources['forest_min_cover']}%, area-weighted",
        "weights": {"datasets": "each Dataset counts once", "area": "by scanned footprint area",
                    "collections": "each Collection counts once (its Datasets share one vote)"},
        "locations": {"verified": "verified locations only", "all": "verified + approximate (1 km square)"},
        "variables": results,
        "combinations": combos,
        "location_check": {
            "rule": f"LiDAR canopy height p95 vs ETH map p95 differ by more than {CHECK_ABS_M:g} m and a factor {CHECK_RATIO:g}",
            "checked": len(checked),
            "suspect": sorted(d["id"] for d in checked if d["reference"]["location_check"] == "suspect"),
        },
        "sources": sources,
        "citations": sources_used(sources, {VARIABLE_SOURCE[v] for v in variables} | {"hansen", "earthengine"}),
        "licences": LICENCES,
    }
    if ae:
        references["alphaearth"] = ae["meta"]

    world_table = {
        "points": len(world),
        "forest_definition": references["forest_definition"],
        # The world sample itself rests on Hansen (what is forest) and Earth Engine (how it was read).
        "forest_sources": ["hansen", "earthengine"],
        "sources": references["citations"],
        "variables": [],
        "codes": {},
    }
    for var in variables:
        if var in EDGES:
            order = bin_order(var)
        else:
            ws = shares(world, var)
            seen = set(ws) | {o["binned"][var] for o in ours if o["binned"].get(var)}
            order = sorted(seen, key=lambda k: (-ws.get(k, 0), k))
        index = {k: i for i, k in enumerate(order)}
        world_table["variables"].append({"id": var, "label": VARIABLES[var][0], "reference": VARIABLES[var][1],
                                         "source": VARIABLE_SOURCE[var],
                                         "unit": VARIABLES[var][2], "numeric": var in EDGES, "order": order})
        world_table["codes"][var] = [index.get(b.get(var), -1) if b.get(var) is not None else -1 for b, _ in world]
    if ae:
        # Per world point, in world.csv order: 2D projection and distance to our nearest Dataset.
        world_table["alphaearth"] = {**ae["meta"], "xy": ae["world_xy"], "coverage": ae["world_coverage"],
                                     "neighbours": ae["neighbours"]["meta"]}

    run_sha = hashlib.sha256(b"".join((args.run / f).read_bytes() for f in
                                      ("world.csv", "footprints.csv", "lookups.json", "sources.json"))
                             + (ae["sha"].encode() if ae else b"")).hexdigest()
    core = {"builder": BUILDER, "base": base_manifest["id"], "run_sha256": run_sha}
    snap_id = f"{dt.date.today().isoformat()}-{hashlib.sha256(json.dumps(core, sort_keys=True).encode()).hexdigest()[:4]}"
    out = args.snapshots / snap_id
    out.mkdir(parents=True, exist_ok=True)
    (out / "datasets.json").write_text(json.dumps(data, separators=(",", ":")))
    (out / "references.json").write_text(json.dumps(references, separators=(",", ":")))
    (out / "world.json").write_text(json.dumps(world_table, separators=(",", ":")))
    if ae and ae.get("png"):
        (out / "alphaearth_coverage.png").write_bytes(ae["png"])
    if ae:
        (out / "alphaearth_neighbours.bin").write_bytes(ae["neighbours"]["blob"])
    manifest = {
        **{k: v for k, v in base_manifest.items() if k not in ("id", "created_at", "builder")},
        "id": snap_id,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "builder": f"{base_manifest.get('builder')}+{BUILDER}",
        "base": base_manifest["id"],
        "references": {"run": str(args.run), "sha256": run_sha, "sources": sources},
    }
    if ae:
        manifest["alphaearth"] = {"run": str(args.alphaearth), "sha256": ae["sha"], "sources": ae["sources"]}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    current = args.snapshots / "current"
    if current.is_symlink() or current.exists():
        current.unlink()
    current.symlink_to(snap_id)
    print(f"{snap_id}: {len(ours)} footprints, {len(world_raw)} world points, "
          f"{len(references['location_check']['suspect'])} suspect locations")
    return 0


def _range(f: float):
    class R:
        def __contains__(self, x):
            return 1 / f <= x <= f
    return R()


# Checked 8 Dec 2026 from each provider's terms (EE catalogue pages). All allow this internal,
# noncommercial use; GAUL forbids redistributing the data itself, so share results, not the map.
LICENCES = {
    "Hansen Global Forest Change v1.13": "CC BY 4.0",
    "RESOLVE Ecoregions 2017": "CC BY 4.0",
    "ETH global canopy height 2020": "CC BY 4.0",
    "FAO GAUL 2015": "FAO GAUL licence: noncommercial use, no redistribution of the data",
    "LSIB 2017": "public domain (US Government)",
    "WorldClim 1.4": "CC BY-SA 4.0 (share-alike)",
    "AlphaEarth Satellite Embedding V1": "CC BY 4.0 (produced by Google and Google DeepMind)",
    "Copernicus DEM GLO-30": "Copernicus WorldDEM-30 licence: free; notice © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
}

MAP_DESCRIPTORS = [
    ("map_canopy_height_p95", "Canopy height p95 (ETH map)", "m", "reference", "World references", False, ("eth",)),
    ("map_tree_cover", "Tree cover 2000 (Hansen map)", "%", "reference", "World references", False, ("hansen",)),
    ("map_stem_density_ha", "Stem density (Crowther map)", "trees/ha", "reference", "World references", True, ("crowther",)),
    ("map_temp_mean_c", "Mean annual temperature (WorldClim)", "°C", "reference", "World references", False, ("worldclim",)),
    ("map_precip_mm", "Annual precipitation (WorldClim)", "mm", "reference", "World references", True, ("worldclim",)),
    ("map_elevation_m", "Elevation (Copernicus DEM)", "m", "reference", "World references", True, ("dem",)),
    ("map_slope_deg", "Slope (Copernicus DEM)", "°", "reference", "World references", False, ("dem",)),
    ("canopy_height_gap_m", "LiDAR minus map canopy height p95", "m", "reference", "World references", False, ("eth",)),
]

AE_DESCRIPTORS = [
    ("alphaearth_x", "AlphaEarth map x (UMAP)", "", "reference", "AlphaEarth", False, ("alphaearth",)),
    ("alphaearth_y", "AlphaEarth map y (UMAP)", "", "reference", "AlphaEarth", False, ("alphaearth",)),
    ("alphaearth_nn_distance", "Distance to the most similar Dataset (AlphaEarth)", "cosine", "reference",
     "AlphaEarth", True, ("alphaearth",)),
]


def png_gray(grid, nodata_mask) -> bytes:
    """8-bit greyscale + alpha PNG, no dependencies (value 0-255, alpha 0 where no forest)."""
    h, w = grid.shape
    raw = b"".join(b"\0" + b"".join(struct.pack("BB", int(grid[y, x]), 0 if nodata_mask[y, x] else 255)
                                     for x in range(w)) for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 4, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


# How similar a world point must be to a Dataset to count as covered, by name. "close" is the
# 95th percentile of our own Datasets' distances to their nearest neighbour (the threshold of the
# area of applicability); the others are looser, for asking "roughly similar".
REACH_LOOSE = {"medium": 0.12, "far": 0.15}


def neighbours(folder: Path, a, world_raw: list[dict], close: float) -> dict:
    """Every (world point, Dataset) pair within the loosest reach, so the site can recompute
    coverage for any selection. Binary, little-endian:
    float32 lon[N], float32 lat[N], uint32 offsets[N+1], uint16 dataset[P], uint8 distance[P]
    (dataset indexes `datasets`; distance = byte / 255 x max_distance; pairs sorted by distance).
    """
    import numpy as np

    W = np.load(folder / "world_emb.npy")
    F = np.load(folder / "footprint_emb.npy")
    ids = a["footprint_ids"]
    reach = {"close": float(close), **REACH_LOOSE}
    far = max(reach.values())
    fok = np.isfinite(F[:, 0])
    Fu = F[fok] / np.linalg.norm(F[fok], axis=1, keepdims=True)
    fid = ids[fok]
    offsets = [0]
    idx_parts, dist_parts = [], []
    for s in range(0, len(W), 20000):
        block = W[s:s + 20000]
        ok = np.isfinite(block[:, 0])
        Bu = np.zeros_like(block)
        Bu[ok] = block[ok] / np.linalg.norm(block[ok], axis=1, keepdims=True)
        dist = 1 - Bu @ Fu.T
        dist[~ok] = np.inf
        for row in dist:
            j = np.nonzero(row <= far)[0]
            j = j[np.argsort(row[j])]
            idx_parts.append(j.astype(np.uint16))
            dist_parts.append(np.round(row[j] / far * 255).astype(np.uint8))
            offsets.append(offsets[-1] + len(j))
    lon = np.array([float(r["lon"]) for r in world_raw], dtype="<f4")
    lat = np.array([float(r["lat"]) for r in world_raw], dtype="<f4")
    blob = (lon.tobytes() + lat.tobytes() + np.array(offsets, dtype="<u4").tobytes()
            + np.concatenate(idx_parts).astype("<u2").tobytes() + np.concatenate(dist_parts).tobytes())
    return {"blob": blob, "reach": reach,
            "meta": {"file": "alphaearth_neighbours.bin", "points": len(W), "pairs": int(offsets[-1]),
                     "max_distance": far, "datasets": [int(i) for i in fid],
                     "layout": "float32 lon[N], float32 lat[N], uint32 offsets[N+1], uint16 dataset[P], "
                               "uint8 distance[P] (byte / 255 x max_distance); little-endian"}}


BIOME_SHORT = {
    "Tropical & Subtropical Moist Broadleaf Forests": "Tropical moist",
    "Tropical & Subtropical Dry Broadleaf Forests": "Tropical dry",
    "Tropical & Subtropical Coniferous Forests": "Tropical conifer",
    "Temperate Broadleaf & Mixed Forests": "Temperate broadleaf",
    "Temperate Conifer Forests": "Temperate conifer",
    "Boreal Forests/Taiga": "Boreal",
    "Tropical & Subtropical Grasslands, Savannas & Shrublands": "Tropical savanna",
    "Temperate Grasslands, Savannas & Shrublands": "Temperate savanna",
    "Flooded Grasslands & Savannas": "Flooded savanna",
    "Montane Grasslands & Shrublands": "Montane",
    "Tundra": "Tundra",
    "Mediterranean Forests, Woodlands & Scrub": "Mediterranean",
    "Deserts & Xeric Shrublands": "Dry shrubland",
    "Mangroves": "Mangroves",
}


def name_types(world_raw: list[dict], foot_rows: list[dict], names: Names, world_xy: list) -> list[dict]:
    """Describe each k-means type by the world forest in it, and rename "Type 03" to a readable
    label ("03 · Boreal, N Asia · −2 °C · 480 mm · 14 m") on the world and footprint rows.

    The profile is what the reference maps say about the type's world points: biome, region,
    median climate and canopy, and where the type sits in AlphaEarth space (median x, y).
    """
    import statistics as st

    groups: dict[str, list[int]] = defaultdict(list)
    for i, r in enumerate(world_raw):
        if r.get("alphaearth_type"):
            groups[r["alphaearth_type"]].append(i)
    total = sum(len(g) for g in groups.values())
    binned = [names.row(r) for r in world_raw]

    def top(idx: list[int], var: str, n: int) -> list[list]:
        c: dict[str, int] = defaultdict(int)
        for i in idx:
            if binned[i].get(var) and binned[i][var] != "N/A":
                c[binned[i][var]] += 1
        return [[k, round(v / len(idx), 3)] for k, v in sorted(c.items(), key=lambda kv: -kv[1])[:n]]

    def med(idx: list[int], col: str) -> float | None:
        v = [x for i in idx if (x := fnum(world_raw[i].get(col))) is not None]
        return round(st.median(v), 1) if v else None

    types, rename = [], {}
    for old in sorted(groups):
        idx = groups[old]
        biomes = top(idx, "biome", 3)
        regions = top(idx, "region", 3)
        p = {"temp_mean_c": med(idx, "temp_mean_c"), "precip_mm": med(idx, "precip_mm"),
             "canopy_height": med(idx, "canopy_height"), "tree_cover": med(idx, "tree_cover"),
             "elevation_m": med(idx, "elevation_m")}
        bits = [old.removeprefix("Type ")]
        if biomes:
            bits.append(BIOME_SHORT.get(biomes[0][0], biomes[0][0]))
        if regions:  # one region when it holds most of the type, else the top two
            bits[-1] += ", " + (regions[0][0] if regions[0][1] >= 0.5 else "/".join(r[0] for r in regions[:2]))
        if p["temp_mean_c"] is not None:
            bits.append(f"{p['temp_mean_c']:.0f} °C".replace("-", "−"))
        if p["precip_mm"] is not None:
            bits.append(f"{round(p['precip_mm'], -1):.0f} mm")
        if p["canopy_height"] is not None:
            bits.append(f"{p['canopy_height']:.0f} m")
        label = " · ".join(bits)
        rename[old] = label
        xy = [world_xy[i] for i in idx if world_xy[i] is not None]
        types.append({"label": label, "world_share": round(len(idx) / total, 4), "biomes": biomes,
                      "regions": regions, "countries": top(idx, "country", 3),
                      "medians": p,
                      "center": [round(st.median(q[0] for q in xy), 3), round(st.median(q[1] for q in xy), 3)] if xy else None})
    for r in [*world_raw, *foot_rows]:
        if r.get("alphaearth_type") in rename:
            r["alphaearth_type"] = rename[r["alphaearth_type"]]
    return types


def load_alphaearth(folder: Path, world_raw: list[dict], foot_raw: dict) -> dict:
    """Read an alphaearth.py run and put the forest type onto the sampled rows."""
    import numpy as np

    a = np.load(folder / "analysis.npz")
    meta = json.loads((folder / "analysis.json").read_text())
    srcs = json.loads((folder / "sources.json").read_text())
    if srcs["world_points"] != len(world_raw):
        raise SystemExit(f"AlphaEarth run has {srcs['world_points']} world points, the reference run {len(world_raw)}")
    label = lambda t: f"Type {int(t) + 1:02d}" if t >= 0 else None
    for r, t in zip(world_raw, a["world_type"]):
        r["alphaearth_type"] = label(t)
    per_dataset = {}
    for i, t, xy, nn in zip(a["footprint_ids"], a["footprint_type"], a["footprint_xy"], a["footprint_nn_distance"]):
        if int(i) in foot_raw:
            foot_raw[int(i)]["alphaearth_type"] = label(t)
        ok = t >= 0
        per_dataset[int(i)] = {"alphaearth_x": round(float(xy[0]), 3) if ok else None,
                               "alphaearth_y": round(float(xy[1]), 3) if ok else None,
                               "alphaearth_nn_distance": round(float(nn), 4) if ok else None}
    out = {
        "per_dataset": per_dataset,
        "world_xy": [[round(float(x), 3), round(float(y), 3)] if np.isfinite(x) else None for x, y in a["world_xy"]],
        "world_coverage": [round(float(c), 4) if np.isfinite(c) else None for c in a["world_coverage"]],
        "sources": srcs,
        "meta": {"k": meta["k"], "coverage_threshold": round(meta["coverage_threshold"], 4),
                 "world_covered_share": round(meta["world_covered_share"], 4),
                 "coverage_rule": "cosine distance to our nearest Dataset; covered when within the 95th percentile "
                                  "of our Datasets' distances to each other (Meyer & Pebesma 2021)",
                 "years": f"{srcs['years'][0]}–{srcs['years'][1]}; each Dataset at its acquisition year (clamped), "
                          "world points at years drawn from ours", "umap": meta["umap"]},
        "sha": hashlib.sha256(b"".join((folder / f).read_bytes() for f in
                                       ("analysis.npz", "analysis.json", "sources.json"))).hexdigest(),
    }
    out["neighbours"] = neighbours(folder, a, world_raw, meta["coverage_threshold"])
    out["meta"]["reach"] = {k: round(v, 4) for k, v in out["neighbours"]["reach"].items()}
    if (folder / "coverage_raster.npy").exists():
        g = np.load(folder / "coverage_raster.npy")
        nod = ~np.isfinite(g)
        hi = float(np.nanpercentile(g, 99))
        q = np.clip(np.nan_to_num(g, nan=0) / hi * 255, 0, 255)
        out["png"] = png_gray(q, nod)
        out["meta"]["raster"] = {**meta["raster"], "file": "alphaearth_coverage.png",
                                 "value": f"grey level / 255 × {hi:.4f} = cosine distance to our nearest Dataset; "
                                          "transparent where no forest", "max_distance": round(hi, 4)}
    return out


if __name__ == "__main__":
    raise SystemExit(main())
