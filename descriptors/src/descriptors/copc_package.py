"""Inputs of one Dataset in the COPC packages on geos.

Each Dataset folder holds `metadata.json` (the Dataset Record and Method
facts, schema `ayushi-copc-dataset-metadata-v4`) and `<id>.copc.laz`, one
point cloud carrying every Method's tree instances. There are no Raster
Products: the canopy height model, terrain model and voxel counts are computed
from the points (`descriptors.grids`), and served to the extractors as if they
were Raster Products.

Production tables the packages lack (segment diagnostics and tile metrics,
which stem density counts) can be added from a folder the 3dtrees CLI wrote:
`3dtrees download <ids> --asset 'segment-diagnostics-*' --asset 'tile-metrics-*'
-o <products>`, then `from_copc_package(directory, products=<products>)`.
"""

from __future__ import annotations

import json
from pathlib import Path

from descriptors.grids import GRIDS_VERSION, Grids, from_points
from descriptors.inputs import DatasetInputs, ProductAsset, fingerprint
from descriptors.model import Pending

# Both statuses mean the Method's labels are in the COPC file.
METHOD_AVAILABLE = {"available", "verified_from_full_copc_unique_positive_labels"}
DEFAULT_ATTRIBUTES = {"segmentanytree": "PredInstance_SAT", "forestmamba": "PredInstance_FM"}
GRID_PRODUCTS = ("terrain-model", "canopy-height-model", "voxel-counts")
CLOUD_KEY = "point-cloud-copc"
TABLE_PRODUCTS = ("segment-diagnostics", "tile-metrics")


def downloaded_tables(folder: Path | None) -> dict[str, tuple[ProductAsset, Path]]:
    """The production tables the CLI downloaded for one Dataset, by asset key."""
    if folder is None or not (folder / "item.json").exists():
        return {}
    item = json.loads((folder / "item.json").read_text())
    found = {}
    for path in folder.iterdir():
        key = path.name.split(".", 1)[0]
        a = item.get("assets", {}).get(key)
        if path.name.endswith(".part") or not a or a.get("3dtrees:product_type") not in TABLE_PRODUCTS:
            continue
        found[key] = (
            ProductAsset(
                key=key,
                product_type=a["3dtrees:product_type"],
                method=a.get("3dtrees:method"),
                delivery=None,
                generation_id=a.get("3dtrees:generation"),
            ),
            path,
        )
    return found


def from_copc_package(directory: Path, products: Path | None = None) -> DatasetInputs:
    meta = json.loads((directory / "metadata.json").read_text())
    copc = meta.get("copc") or {}
    cloud = directory / (copc.get("file_name") or f"{directory.name}.copc.laz")
    cloud_id = (copc.get("sha256") or fingerprint(str(cloud)))[:16]

    methods = [
        m for m in DEFAULT_ATTRIBUTES if meta.get(f"{m}_count_status") in METHOD_AVAILABLE
    ]
    # Older files name SegmentAnyTree's attribute `PredInstance`: the metadata says which.
    attributes = {
        m: meta.get(f"{m}_attribute") or DEFAULT_ATTRIBUTES[m] for m in methods
    }

    grids_generation = f"points:{cloud_id}:grids-v{GRIDS_VERSION}"
    assets = {
        f"{p}-raster": ProductAsset(
            key=f"{p}-raster",
            product_type=p,
            method="raster",
            delivery=None,
            generation_id=grids_generation,
        )
        for p in GRID_PRODUCTS
    }
    assets[CLOUD_KEY] = ProductAsset(
        key=CLOUD_KEY,
        product_type=None,
        method=None,
        delivery="point-cloud-with-predictions",
        generation_id=f"copc:{cloud_id}",
    )

    location = None
    lon, lat = meta.get("map_longitude_wgs84"), meta.get("map_latitude_wgs84")
    if lon is not None and lat is not None:
        location = {
            "source": meta.get("location_tier"),
            "lon": float(lon),
            "lat": float(lat),
            "geometry": {"type": "Point", "coordinates": [float(lon), float(lat)]},
        }

    record = {
        "platform": meta.get("platform"),
        "sensor": meta.get("sensor_type"),
        "description": meta.get("description"),
        "acquisition_date": meta.get("acquisition_date"),
        "orcid_authors": sum(1 for a in meta.get("authors") or [] if a.get("orcid")),
        "funding_count": len(meta.get("funding") or []),
    }

    tables = downloaded_tables(products / directory.name if products else None)
    assets.update({key: asset for key, (asset, _) in tables.items()})

    def grids() -> Grids:
        # Computed once, on first use; `inputs.cache["grids"]` then says how.
        if "grids" not in inputs.cache:
            inputs.cache["grids"] = from_points(cloud)
        return inputs.cache["grids"]

    def rasters(product_type: str) -> tuple:
        g = grids()
        if product_type == "terrain-model":
            terrain, cell = g.terrain_model()
            return terrain, cell, ""
        if product_type == "canopy-height-model":
            return g.canopy, g.cell, ""
        if product_type == "voxel-counts":
            return g.voxels, g.cell, g.metadata()
        raise Pending(f"no {product_type} on geos")

    def opener(key: str) -> Path:
        if key == CLOUD_KEY:
            return cloud
        if key in tables:
            return tables[key][1]
        raise Pending(f"{key} is not in the package")

    epsg = meta.get("source_epsg")
    inputs = DatasetInputs(
        dataset_id=int(meta["dataset_id"]),
        record=record,
        point_count=meta.get("point_count") or copc.get("point_count"),
        epsg=int(epsg) if epsg else None,
        location=location,
        location_areas=None,
        location_areas_pending=location is not None,
        assets=assets,
        tree_instances={m: f"copc:{cloud_id}:{attributes[m]}" for m in methods},
        opener=opener,
        rasters=rasters,
        instance_dimensions=attributes,
    )
    return inputs
