"""Acquisition and record descriptors: recorded or counted, nothing learned."""

from __future__ import annotations

from descriptors.inputs import DatasetInputs
from descriptors.model import NotApplicable, Pending
from descriptors.registry import descriptor

PLATFORMS = {"TLS", "MLS", "ULS"}


@descriptor(
    name="platform",
    version=1,
    label="Platform",
    description="How the scanner moved: terrestrial (TLS), mobile (MLS) or drone (ULS), as the Dataset Record says.",
    category="acquisition",
    basis="acquisition",
    value_type="text",
    unit=None,
    inputs=("record",),
    cost="free",
    state="internal",
    website_filter={"control": "chips", "label": "Platform"},
)
def platform(x: DatasetInputs):
    value = x.record.get("platform")
    if not value:
        raise Pending("the Dataset Record names no platform")
    if value not in PLATFORMS:
        raise ValueError(f"unknown platform {value!r}")
    return value


@descriptor(
    name="point_count",
    version=1,
    label="Point count",
    description="Points in all original point clouds, from the standardization summary.",
    category="acquisition",
    basis="acquisition",
    value_type="number",
    unit="points",
    inputs=("summary",),
    cost="free",
    state="internal",
    bounds=(1, 1e12),
)
def point_count(x: DatasetInputs):
    if x.point_count is None:
        raise Pending("no point cloud summary")
    return x.point_count


@descriptor(
    name="footprint_area_ha",
    version=1,
    label="Footprint area",
    description="Area the points cover: the convex hull of the one-metre cells of the voxel counts that hold a point, in the point cloud's own metres (also without a georeferenced outline).",
    category="acquisition",
    basis="geometric",
    value_type="number",
    unit="ha",
    inputs=("voxel-counts/raster",),
    cost="light",
    state="internal",
    bounds=(0, 1e6),
    website_filter={"control": "range", "label": "Area"},
)
def footprint_area_ha(x: DatasetInputs):
    return x.footprint.area_m2 / 10_000


@descriptor(
    name="point_density_m2",
    version=1,
    label="Point density",
    description="Points per square metre of footprint: point count divided by footprint area.",
    category="acquisition",
    basis="geometric",
    value_type="number",
    unit="pts/m²",
    inputs=("summary", "voxel-counts/raster"),
    cost="light",
    state="internal",
    bounds=(0, 1e7),
    website_filter={"control": "range", "label": "Density"},
)
def point_density_m2(x: DatasetInputs):
    if x.point_count is None:
        raise Pending("no point cloud summary")
    area = x.footprint.area_m2
    if area <= 0:
        raise NotApplicable("the outline has no area")
    return x.point_count / area


@descriptor(
    name="crs_georeferenced",
    version=1,
    label="Georeferenced",
    description="Whether the point clouds carry an EPSG-coded coordinate reference system (not a local one).",
    category="quality",
    basis="acquisition",
    value_type="boolean",
    unit=None,
    inputs=("summary",),
    cost="free",
    state="internal",
)
def crs_georeferenced(x: DatasetInputs):
    if x.point_count is None:
        raise Pending("no point cloud summary")
    return x.epsg is not None


METADATA_FIELDS = (
    "acquisition date",
    "sensor",
    "description",
    "author ORCID",
    "funding",
)


@descriptor(
    name="metadata_completeness",
    version=1,
    label="Metadata completeness",
    description="Share of five Dataset Record fields that are filled in: acquisition date, sensor, description, an author ORCID iD, funding.",
    category="quality",
    basis="acquisition",
    value_type="number",
    unit="share",
    inputs=("record",),
    cost="free",
    state="internal",
    bounds=(0, 1),
)
def metadata_completeness(x: DatasetInputs):
    r = x.record
    filled = [
        bool(r.get("acquisition_date")),
        bool((r.get("sensor") or "").strip()),
        bool((r.get("description") or "").strip()),
        (r.get("orcid_authors") or 0) > 0,
        (r.get("funding_count") or 0) > 0,
    ]
    return sum(filled) / len(METADATA_FIELDS)
