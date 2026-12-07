"""The inputs extractors read: one Dataset's record and Products.

Every source gives the same `DatasetInputs`:

* `from_item_dir`: a folder the 3dtrees CLI downloaded (`item.json` and each
  asset saved as `<asset key><extension>`);
* `descriptors.copc_package.from_copc_package`: one Dataset of the COPC
  packages on geos (`metadata.json` and the COPC point cloud);
* the 3dtrees API's database reader, which stays in 3dtrees (it needs the
  STAC asset rules) and builds the same object.

Either way Products are addressed by their STAC asset key, product type and
Method, so a new Product Type or Method needs no change here.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path
from typing import Any, Callable

from descriptors.model import InputUnavailable, NotApplicable, Pending

# Asset key suffix of a per-segmentation table -> the Method whose trees it
# counts. `contributed` is the contributor's own tree instances (Method
# `contributor` in the vocabulary).
TABLE_SEGMENTATIONS = {
    "segmentanytree": "segmentanytree",
    "forestmamba": "forestmamba",
    "raycloudtools": "raycloudtools",
    "contributed": "contributor",
}
# Point attribute of each Method's tree instances in the point clouds with
# predictions (vocabulary.yaml, `dimensions`).
INSTANCE_DIMENSIONS = {
    "segmentanytree": "PredInstance_SAT",
    "forestmamba": "PredInstance_FM",
    "raycloudtools": "PredInstance_RCT",
    "contributor": "PredInstance",
}
SUFFIXES = {".tif", ".csv", ".laz", ".copc.laz", ".png", ".txt", ".ply", ".zip"}


def fingerprint(value: Any) -> str:
    """A short, stable digest of a non-Product input, as its Lineage entry."""
    text = json.dumps(value, sort_keys=True, default=str)
    return "sha1:" + hashlib.sha1(text.encode()).hexdigest()[:16]


@dataclass(frozen=True)
class ProductAsset:
    key: str
    product_type: str | None
    method: str | None
    delivery: str | None
    generation_id: str | None

    @property
    def segmentation(self) -> str | None:
        """For a per-segmentation table, the Method whose trees it counts."""
        if self.product_type in ("tile-metrics", "segment-diagnostics"):
            return TABLE_SEGMENTATIONS.get(
                self.key.removeprefix(self.product_type + "-")
            )
        return None


@dataclass
class DatasetInputs:
    dataset_id: int
    record: dict[str, Any]
    """platform, sensor, description, acquisition_date, orcid_authors,
    funding_count."""
    point_count: int | None
    epsg: int | None
    location: dict | None
    """source, lon, lat and geometry (GeoJSON) of the stored location."""
    location_areas: dict | None
    """country_code, admin_1, ecoregion, biome; None while not looked up."""
    location_areas_pending: bool
    assets: dict[str, ProductAsset]
    tree_instances: dict[str, str]
    """Method -> generation id of every tree-instances Product."""
    opener: Callable[[str], Path] = field(repr=False)
    rasters: Callable[[str], tuple] | None = field(default=None, repr=False)
    """Where the grids are computed rather than read from Raster Products:
    product type -> (array, cell size in metres, GDAL metadata)."""
    instance_dimensions: dict[str, str] = field(
        default_factory=lambda: dict(INSTANCE_DIMENSIONS)
    )
    """Method -> point attribute of its tree instances in the point clouds."""
    _opened: dict[str, Path] = field(default_factory=dict, repr=False)
    cache: dict[str, Any] = field(default_factory=dict, repr=False)
    """Results several extractors share within one run (pairwise agreement)."""

    # --- Products -------------------------------------------------------

    def find(self, product_type: str, method: str | None = None) -> ProductAsset:
        """The one asset of this type (and Method, or for a table the
        segmentation); `Pending` when not published."""
        for asset in self.assets.values():
            if asset.product_type != product_type:
                continue
            if method is None or method in (asset.method, asset.segmentation):
                return asset
        raise Pending(f"no {product_type} {method or ''}".strip())

    def deliveries(self, delivery: str) -> list[ProductAsset]:
        return sorted(
            (a for a in self.assets.values() if a.delivery == delivery),
            key=lambda a: a.key,
        )

    def path(self, asset: ProductAsset) -> Path:
        if asset.key not in self._opened:
            try:
                self._opened[asset.key] = self.opener(asset.key)
            except (Pending, NotApplicable):
                raise
            except Exception as error:
                raise InputUnavailable(f"{asset.key}: {error}") from error
        return self._opened[asset.key]

    # --- Lineage ----------------------------------------------------------

    def lineage(self, name: str, method: str | None = None) -> str:
        """What one declared input currently is: a generation id for a
        Product, a fingerprint otherwise. Raises `Pending` when absent."""
        name = name.replace("{method}", method or "")
        if name == "record":
            return fingerprint(self.record)
        if name == "summary":
            if self.point_count is None:
                raise Pending("no point cloud summary")
            return fingerprint([self.point_count, self.epsg])
        if name == "location":
            if self.location is None:
                raise NotApplicable("the Dataset has no location")
            return fingerprint(self.location)
        if name == "location-areas":
            if self.location_areas is None:
                if self.location is None:
                    raise NotApplicable("the Dataset has no location")
                raise Pending("location areas not looked up yet")
            return fingerprint(self.location_areas)
        if name == "tree-instances":
            return fingerprint(sorted(self.tree_instances.items()))
        if name.startswith("tree-instances/"):
            m = name.split("/", 1)[1]
            if m not in self.tree_instances:
                raise Pending(f"no tree instances from {m}")
            return self.tree_instances[m]
        if name == "point-cloud-with-predictions":
            found = self.deliveries(name)
            if not found:
                raise Pending("no point clouds with predictions")
            return ",".join(sorted({a.generation_id or "" for a in found}))
        product_type, _, product_method = name.partition("/")
        asset = self.find(product_type, product_method or None)
        return asset.generation_id or fingerprint(asset.key)

    # --- Readers ----------------------------------------------------------

    def raster(self, product_type: str):
        """(array with NaN for nodata, cell size in metres, GDAL metadata)
        of a raster Product of the 3Dtrees Raster Method."""
        asset = self.find(product_type, "raster")
        if self.rasters is not None:
            return self.rasters(product_type)
        return read_raster(self.path(asset))

    def table(self, product_type: str, method: str) -> list[dict[str, str]]:
        import csv

        with self.path(self.find(product_type, method)).open(newline="") as f:
            return list(csv.DictReader(f))

    @cached_property
    def footprint(self) -> "Footprint":
        """The area the points cover, in the point cloud's own metres: the
        convex hull of the one-metre cells of the voxel counts that hold a
        point. Works without a georeferenced outline (local CRS, approximate
        location), and stem density counts its trees on the same grid."""
        import numpy as np
        import shapely

        counts, cell, _ = self.raster("voxel-counts")
        covered = np.nan_to_num(counts, nan=0).sum(axis=2) > 0
        factor = max(1, round(1.0 / cell)) if cell else 1
        side = (cell or 1.0) * factor
        rows = (covered.shape[0] // factor) * factor
        cols = (covered.shape[1] // factor) * factor
        if rows == 0 or cols == 0:
            raise NotApplicable("the voxel raster is smaller than one metre")
        metre = (
            covered[:rows, :cols]
            .reshape(rows // factor, factor, cols // factor, factor)
            .any(axis=(1, 3))
        )
        ys, xs = np.nonzero(metre)
        if ys.size < 3:
            raise NotApplicable("too few covered cells for a footprint")
        # The hull of the covered cells' centres is within a few percent of
        # the points' own hull (checked on 5 public Datasets, 4 Dec 2026).
        hull = shapely.MultiPoint(np.column_stack([xs, ys]).astype(float)).convex_hull
        if hull.area <= 0:
            raise NotApplicable("the covered cells lie on a line")
        grid_y, grid_x = np.mgrid[0 : metre.shape[0], 0 : metre.shape[1]]
        inside = shapely.intersects_xy(hull, grid_x.ravel(), grid_y.ravel()).reshape(
            metre.shape
        )
        return Footprint(
            area_m2=float(hull.area) * side * side, covered=metre, inside=inside
        )


@dataclass(frozen=True)
class Footprint:
    area_m2: float
    covered: Any
    """Covered one-metre cells (bool array)."""
    inside: Any
    """Cells inside the hull (bool array)."""


def read_raster(path: Path):
    import numpy as np
    import tifffile

    with tifffile.TiffFile(path) as tif:
        page = tif.pages[0]
        if not isinstance(page, tifffile.TiffPage):
            raise ValueError(f"{path.name} has no first TIFF page")
        data = page.asarray().astype("float64")
        nodata = page.tags.get("GDAL_NODATA")
        if nodata is not None:
            data[data == float(str(nodata.value).strip("\x00"))] = np.nan
        data[data <= -1e5] = np.nan
        scale = page.tags.get("ModelPixelScaleTag")
        cell = float(scale.value[0]) if scale else None
        metadata = page.tags.get("GDAL_METADATA")
        return data, cell, metadata.value if metadata else ""


def voxel_size(metadata: str) -> float:
    found = re.search(r'<Item name="voxel_size_m">([0-9.]+)</Item>', metadata or "")
    if not found:
        raise ValueError("voxel counts carry no voxel_size_m")
    return float(found[1])


# --- A folder the CLI downloaded ---------------------------------------------


def _epsg(code: str | None) -> int | None:
    found = re.fullmatch(r"EPSG:(\d+)", code or "")
    return int(found[1]) if found else None


def from_item_dir(directory: Path) -> DatasetInputs:
    """Inputs of a Dataset folder written by `3dtrees download`."""
    item = json.loads((directory / "item.json").read_text())
    props = item.get("properties", {})
    files = {
        p.name.split(".", 1)[0]: p
        for p in directory.iterdir()
        if p.is_file() and p.name != "item.json" and not p.name.endswith(".part")
    }
    assets = {
        key: ProductAsset(
            key=key,
            product_type=a.get("3dtrees:product_type"),
            method=a.get("3dtrees:method"),
            delivery=a.get("3dtrees:delivery"),
            generation_id=a.get("3dtrees:generation"),
        )
        for key, a in item.get("assets", {}).items()
        if key in files
    }
    tree_instances = {
        g["method"]: g["id"]
        for g in props.get("3dtrees:generations", [])
        if "tree-instances" in g.get("product_types", []) and g.get("method")
    }
    contributed = [
        c
        for c in props.get("3dtrees:contributed_products", [])
        if c.get("product_type") == "tree-instances" and c.get("attribute_name")
    ]
    if contributed:
        tree_instances["contributor"] = fingerprint(contributed)
    location = None
    if item.get("geometry"):
        location = {
            "source": props.get("3dtrees:location_source"),
            "geometry": item["geometry"],
        }
    areas = None
    if props.get("3dtrees:biome") or props.get("3dtrees:country"):
        areas = {
            "country_code": props.get("3dtrees:country"),
            "admin_1": props.get("3dtrees:admin_1"),
            "ecoregion": props.get("3dtrees:ecoregion"),
            "biome": props.get("3dtrees:biome"),
        }
    date = (props.get("start_datetime") or "")[:10] or None
    record = {
        "platform": props.get("3dtrees:platform"),
        "sensor": (props.get("instruments") or [None])[0],
        "description": props.get("description"),
        "acquisition_date": date
        if props.get("3dtrees:acquisition_date_known")
        else None,
        "orcid_authors": sum(
            1 for a in props.get("3dtrees:authors", []) if a.get("orcid")
        ),
        "funding_count": len(props.get("3dtrees:funding") or []),
    }

    def opener(key: str) -> Path:
        if key not in files:
            raise Pending(f"{key} was not downloaded")
        return files[key]

    return DatasetInputs(
        dataset_id=int(item["id"]),
        record=record,
        point_count=props.get("pc:count"),
        epsg=_epsg(props.get("proj:code")),
        location=location,
        location_areas=areas,
        location_areas_pending=False,
        assets=assets,
        tree_instances=tree_instances,
        opener=opener,
    )
