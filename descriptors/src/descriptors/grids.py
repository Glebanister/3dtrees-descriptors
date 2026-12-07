"""Terrain model, canopy height model and voxel counts computed from the points.

Where no 3Dtrees Raster Products exist (the COPC packages on geos, and later
the Galaxy descriptors module), the package builds the three grids itself from
one point cloud, so both places give identical values. The grids have the same
shapes and meaning as the Raster Products the extractors were written for:

* terrain model: ground height per cell (NaN where unknown);
* canopy height model: highest point above the terrain per cell, 0 or more;
* voxel counts: (rows, cols, bands) points per cell and height band above the
  terrain, band b holding [b·size, (b+1)·size) metres.

The algorithm is deliberately simple and is versioned by `GRIDS_VERSION`;
bump it whenever any grid can change for the same points.

Points are read in chunks, so clouds of a billion points fit in memory: the
first pass finds the ground and the top per cell, the second counts voxels.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

GRIDS_VERSION = 1

TARGET_CELL_M = 0.5
MAX_CELLS = 2_000_000
"""Larger footprints get coarser cells so one grid stays under this many cells."""
VOXEL_SIZE_M = 0.5
MAX_HEIGHT_M = 80.0
"""Voxel bands stop here; points higher above the terrain are not counted."""
GROUND_WINDOW_M = 5.0
"""Without classified ground, the terrain is the lowest point within this window."""
GROUND_CLASS = 2
CHUNK = 5_000_000


@dataclass
class Grids:
    terrain: "object"  # float64 (rows, cols), NaN = unknown
    canopy: "object"  # float32 (rows, cols), NaN = no points
    voxels: "object"  # uint32 (rows, cols, bands)
    cell: float
    voxel_size: float
    ground_classified: bool
    points: int

    def terrain_model(self):
        """The terrain at twice the cell size (1 m at the usual 0.5 m), as the Raster
        terrain model has it: finer cells add noise to slopes."""
        import numpy as np

        rows, cols = (self.terrain.shape[0] // 2) * 2, (self.terrain.shape[1] // 2) * 2
        if rows == 0 or cols == 0:
            return self.terrain, self.cell
        blocks = self.terrain[:rows, :cols].reshape(rows // 2, 2, cols // 2, 2)
        with np.errstate(invalid="ignore"):
            return np.nanmean(blocks, axis=(1, 3)), self.cell * 2

    def metadata(self) -> str:
        """GDAL metadata, as the Raster voxel counts carry it."""
        return f'<GDALMetadata>\n  <Item name="voxel_size_m">{self.voxel_size}</Item>\n</GDALMetadata>'


def _cell_size(dx: float, dy: float) -> float:
    cells = (dx / TARGET_CELL_M) * (dy / TARGET_CELL_M)
    if cells <= MAX_CELLS:
        return TARGET_CELL_M
    return TARGET_CELL_M * math.sqrt(cells / MAX_CELLS)


def _min_filter(grid, radius: int):
    """Separable moving minimum over (2·radius+1)² cells, ignoring NaN."""
    import numpy as np
    from numpy.lib.stride_tricks import sliding_window_view

    if radius <= 0:
        return grid
    out = np.where(np.isnan(grid), np.inf, grid)
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (radius, radius)
        padded = np.pad(out, pad, constant_values=np.inf)
        out = sliding_window_view(padded, 2 * radius + 1, axis=axis).min(axis=-1)
    return np.where(np.isinf(out), np.nan, out)


def _fill(grid, iterations: int = 64):
    """Fill NaN cells from the mean of their known neighbours, ring by ring."""
    import numpy as np

    out = grid.copy()
    for _ in range(iterations):
        missing = np.isnan(out)
        if not missing.any() or missing.all():
            break
        padded = np.pad(out, 1, constant_values=np.nan)
        stack = np.stack(
            [padded[1 + dy : padded.shape[0] - 1 + dy, 1 + dx : padded.shape[1] - 1 + dx]
             for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx]
        )
        known = ~np.isnan(stack)
        n = known.sum(axis=0)
        mean = np.where(n > 0, np.nansum(stack, axis=0) / np.maximum(n, 1), np.nan)
        out = np.where(missing & (n > 0), mean, out)
    return out


def from_points(path: Path) -> Grids:
    """The three grids of one LAS/LAZ/COPC point cloud."""
    import laspy
    import numpy as np

    with laspy.open(path) as reader:
        h = reader.header
        x0, y0 = float(h.mins[0]), float(h.mins[1])
        dx, dy = float(h.maxs[0] - h.mins[0]), float(h.maxs[1] - h.mins[1])
        if not (dx > 0 and dy > 0):
            raise ValueError("the point cloud has no horizontal extent")
        cell = _cell_size(dx, dy)
        rows, cols = int(dy // cell) + 1, int(dx // cell) + 1
        n_cells = rows * cols

        lowest = np.full(n_cells, np.inf)
        lowest_ground = np.full(n_cells, np.inf)
        top = np.full(n_cells, -np.inf)
        has_ground = False
        total = 0
        for chunk in reader.chunk_iterator(CHUNK):
            idx = _index(chunk, x0, y0, cell, rows, cols)
            z = np.asarray(chunk.z, dtype="float64")
            np.minimum.at(lowest, idx, z)
            np.maximum.at(top, idx, z)
            cls = np.asarray(chunk.classification)
            ground = cls == GROUND_CLASS
            if ground.any():
                has_ground = True
                np.minimum.at(lowest_ground, idx[ground], z[ground])
            total += len(z)

    grid = lambda a: np.where(np.isinf(a), np.nan, a).reshape(rows, cols)  # noqa: E731
    if has_ground:
        terrain = grid(lowest_ground)
    else:
        terrain = _min_filter(grid(lowest), max(1, round(GROUND_WINDOW_M / cell / 2)))
    terrain = _fill(terrain)
    top_grid = grid(top)
    canopy = np.clip(top_grid - terrain, 0, None).astype("float32")

    bands = int(MAX_HEIGHT_M / VOXEL_SIZE_M)
    voxels = np.zeros(n_cells * bands, dtype="uint32")
    flat_terrain = terrain.ravel()
    with laspy.open(path) as reader:
        for chunk in reader.chunk_iterator(CHUNK):
            idx = _index(chunk, x0, y0, cell, rows, cols)
            height = np.asarray(chunk.z, dtype="float64") - flat_terrain[idx]
            band = np.floor(height / VOXEL_SIZE_M)
            keep = np.isfinite(band) & (band >= 0) & (band < bands)
            np.add.at(voxels, idx[keep] * bands + band[keep].astype(np.int64), 1)

    return Grids(
        terrain=terrain,
        canopy=canopy,
        voxels=voxels.reshape(rows, cols, bands),
        cell=cell,
        voxel_size=VOXEL_SIZE_M,
        ground_classified=has_ground,
        points=total,
    )


def _index(chunk, x0: float, y0: float, cell: float, rows: int, cols: int):
    import numpy as np

    col = np.clip(((np.asarray(chunk.x) - x0) // cell).astype(np.int64), 0, cols - 1)
    row = np.clip(((np.asarray(chunk.y) - y0) // cell).astype(np.int64), 0, rows - 1)
    return row * cols + col
