"""Canopy, terrain and sampling descriptors from the 3Dtrees Raster Products
(canopy height model, terrain model, voxel counts). Geometric: fixed
algorithms, no learned Method. The Raster tool itself stays unchanged; these
read its outputs."""

from __future__ import annotations

import math

from descriptors.inputs import DatasetInputs, voxel_size
from descriptors.model import NotApplicable
from descriptors.registry import descriptor

COVER_HEIGHT_M = 3.0
GROUND_LAYER_M = 1.0


def _valid(values):
    import numpy as np

    found = values[np.isfinite(values)]
    if found.size == 0:
        raise NotApplicable("the raster has no valid cells")
    return found


@descriptor(
    name="canopy_height_p95",
    version=1,
    label="Canopy height (p95)",
    description="95th percentile of the canopy height model over its valid cells.",
    category="canopy",
    basis="geometric",
    value_type="number",
    unit="m",
    inputs=("canopy-height-model/raster",),
    cost="light",
    state="internal",
    bounds=(0, 120),
    website_filter={"control": "range", "label": "Canopy height"},
)
def canopy_height_p95(x: DatasetInputs):
    import numpy as np

    chm, _, _ = x.raster("canopy-height-model")
    return float(np.percentile(_valid(chm), 95))


@descriptor(
    name="canopy_cover",
    version=1,
    label="Canopy cover",
    description=f"Share of valid canopy height model cells at least {COVER_HEIGHT_M:g} m tall.",
    category="canopy",
    basis="geometric",
    value_type="number",
    unit="share",
    inputs=("canopy-height-model/raster",),
    cost="light",
    state="internal",
    bounds=(0, 1),
    website_filter={"control": "range", "label": "Canopy cover"},
)
def canopy_cover(x: DatasetInputs):
    chm, _, _ = x.raster("canopy-height-model")
    valid = _valid(chm)
    return float((valid >= COVER_HEIGHT_M).sum() / valid.size)


def layer_profile(counts, size: float):
    """Occupied voxels per whole-metre height layer above the ground layer.
    `counts` is (rows, cols, bands); band b holds [b·size, (b+1)·size) m."""
    import numpy as np

    occupied = np.nan_to_num(counts, nan=0) > 0
    per_band = occupied.sum(axis=(0, 1))
    heights = np.arange(per_band.size) * size
    layers = np.floor(heights).astype(int)
    keep = heights >= GROUND_LAYER_M
    profile = np.bincount(layers[keep], weights=per_band[keep])
    return profile[int(GROUND_LAYER_M) :]


@descriptor(
    name="vertical_complexity",
    version=1,
    label="Vertical complexity",
    description="Vertical complexity index: Shannon entropy of occupied voxels over one-metre layers above the first metre, divided by the log of the layer count up to the highest occupied layer.",
    category="canopy",
    basis="geometric",
    value_type="number",
    unit="index",
    inputs=("voxel-counts/raster",),
    cost="light",
    state="internal",
    bounds=(0, 1),
)
def vertical_complexity(x: DatasetInputs):
    import numpy as np

    counts, _, metadata = x.raster("voxel-counts")
    profile = layer_profile(counts, voxel_size(metadata))
    top = np.nonzero(profile)[0]
    if top.size == 0:
        raise NotApplicable("no vegetation above the first metre")
    profile = profile[: top[-1] + 1]
    if profile.size < 2:
        return 0.0
    p = profile[profile > 0] / profile.sum()
    return float(-(p * np.log(p)).sum() / math.log(profile.size))


@descriptor(
    name="slope_mean_deg",
    version=1,
    label="Mean slope",
    description="Mean terrain slope over the terrain model's valid cells, from central differences.",
    category="terrain",
    basis="geometric",
    value_type="number",
    unit="°",
    inputs=("terrain-model/raster",),
    cost="light",
    state="internal",
    bounds=(0, 90),
    website_filter={"control": "range", "label": "Slope"},
)
def slope_mean_deg(x: DatasetInputs):
    import numpy as np

    dtm, cell, _ = x.raster("terrain-model")
    if not cell:
        raise ValueError("the terrain model has no cell size")
    if dtm.shape[0] < 3 or dtm.shape[1] < 3:
        raise NotApplicable("the terrain model is too small for a slope")
    dz_dy, dz_dx = np.gradient(dtm, cell)
    slope = np.degrees(np.arctan(np.hypot(dz_dx, dz_dy)))
    return float(_valid(slope).mean())


@descriptor(
    name="data_hole_share",
    version=1,
    label="Data holes",
    description="Share of one-metre cells inside the convex hull of the covered cells that hold no recorded point.",
    category="quality",
    basis="geometric",
    value_type="number",
    unit="share",
    inputs=("voxel-counts/raster",),
    cost="light",
    state="internal",
    bounds=(0, 1),
)
def data_hole_share(x: DatasetInputs):
    found = x.footprint
    return float((found.inside & ~found.covered).sum() / found.inside.sum())
