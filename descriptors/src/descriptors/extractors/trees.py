"""Tree and agreement descriptors. Method descriptors have one variant per
Method that made tree instances; Methods are never averaged."""

from __future__ import annotations

from descriptors.inputs import DatasetInputs
from descriptors.model import NotApplicable, Pending
from descriptors.registry import descriptor

MATCH_IOU = 0.5


@descriptor(
    name="method_count",
    version=1,
    label="Segmentation Methods",
    description="How many Methods made tree instances for the Dataset.",
    category="agreement",
    basis="acquisition",
    value_type="number",
    unit="Methods",
    inputs=("tree-instances",),
    cost="free",
    state="internal",
    bounds=(0, 20),
)
def method_count(x: DatasetInputs):
    return len(x.tree_instances)


def _truthy(value: str | None) -> bool:
    return (value or "").strip().upper() in ("TRUE", "T", "1")


@descriptor(
    name="stem_density_per_ha",
    version=1,
    label="Stem density",
    description="Trees per hectare of footprint (see footprint_area_ha): segments of this Method that pass the tree checks, counted once at the tile holding their apex (segment diagnostics of 3Dtrees Raster).",
    category="trees",
    basis="method",
    per_method="tree-instances",
    value_type="number",
    unit="trees/ha",
    inputs=(
        "tree-instances/{method}",
        "segment-diagnostics/{method}",
        "voxel-counts/raster",
    ),
    cost="light",
    state="internal",
    bounds=(0, 20000),
    website_filter={"control": "range", "label": "Stem density", "method_picker": True},
)
def stem_density_per_ha(x: DatasetInputs, method: str):
    rows = x.table("segment-diagnostics", method)
    trees = sum(
        1 for r in rows if _truthy(r.get("is_tree")) and _truthy(r.get("apex_in_tile"))
    )
    return trees / (x.footprint.area_m2 / 10_000)


def pairwise_agreement(x: DatasetInputs) -> dict[tuple[str, str], float]:
    """Tree-matching F1 for every pair of Methods, over every point cloud with
    predictions: two trees match when their points overlap by more than half
    of their union (IoU > 0.5, so each tree has at most one match)."""
    import laspy
    import numpy as np

    if "pairwise_agreement" in x.cache:
        return x.cache["pairwise_agreement"]
    clouds = x.deliveries("point-cloud-with-predictions")
    if not clouds:
        raise Pending("no point clouds with predictions")
    totals: dict[tuple[str, str], list[int]] = {}
    for asset in clouds:
        # Read only the instance attributes, chunk by chunk: clouds can hold a
        # billion points.
        with laspy.open(x.path(asset)) as reader:
            names = set(reader.header.point_format.dimension_names)
            dims = {
                m: d
                for m, d in x.instance_dimensions.items()
                if m in x.tree_instances and d in names
            }
            parts: dict[str, list] = {m: [] for m in dims}
            for chunk in reader.chunk_iterator(5_000_000):
                for m, d in dims.items():
                    parts[m].append(np.asarray(chunk[d]).astype(np.int64))
        ids = {m: np.concatenate(p) if p else np.zeros(0, np.int64) for m, p in parts.items()}
        methods = sorted(ids)
        for i, a in enumerate(methods):
            for b in methods[i + 1 :]:
                matched, trees_a, trees_b = _match(ids[a], ids[b])
                t = totals.setdefault((a, b), [0, 0, 0])
                t[0] += matched
                t[1] += trees_a
                t[2] += trees_b
    result = {
        pair: (2 * m / (na + nb) if na + nb else 0.0)
        for pair, (m, na, nb) in totals.items()
    }
    x.cache["pairwise_agreement"] = result
    return result


def _match(a, b) -> tuple[int, int, int]:
    import numpy as np

    trees_a, size_a = np.unique(a[a > 0], return_counts=True)
    trees_b, size_b = np.unique(b[b > 0], return_counts=True)
    both = (a > 0) & (b > 0)
    if not both.any():
        return 0, trees_a.size, trees_b.size
    pairs, inter = np.unique(np.stack([a[both], b[both]]), axis=1, return_counts=True)
    sa = dict(zip(trees_a.tolist(), size_a.tolist()))
    sb = dict(zip(trees_b.tolist(), size_b.tolist()))
    matched = 0
    for (ta, tb), n in zip(pairs.T.tolist(), inter.tolist()):
        if n / (sa[ta] + sb[tb] - n) > MATCH_IOU:
            matched += 1
    return matched, trees_a.size, trees_b.size


@descriptor(
    name="agreement_with_others",
    version=1,
    label="Agreement with other Methods",
    description="Mean tree-matching F1 of this Method's trees against each other Method's, on the same points (IoU above 0.5).",
    category="agreement",
    basis="method",
    per_method="tree-instances",
    value_type="number",
    unit="F1",
    inputs=("tree-instances", "point-cloud-with-predictions"),
    cost="medium",
    state="internal",
    bounds=(0, 1),
)
def agreement_with_others(x: DatasetInputs, method: str):
    if len(x.tree_instances) < 2:
        raise NotApplicable("only one Method made tree instances")
    pairs = pairwise_agreement(x)
    scores = [f1 for pair, f1 in pairs.items() if method in pair]
    if not scores:
        raise Pending(f"the point clouds carry no {method} tree instances yet")
    return sum(scores) / len(scores)


# --- Tree models (RayCloudTools tree metrics) --------------------------------

MIN_TREE_HEIGHT_M = 2.0


def tree_metrics(x: DatasetInputs, method: str):
    """(height m, DBH m, crown radius m) of every tree at least 2 m tall in this
    Method's tree-metrics files. Each data line is one tree: its own attributes,
    then its branch segments; only the tree attributes are read."""
    import numpy as np

    key = ("tree_metrics", method)
    if key in x.cache:
        return x.cache[key]
    files = [a for a in x.assets.values() if a.product_type == "tree-metrics" and a.method == method]
    if not files:
        raise Pending(f"no tree metrics from {method}")
    rows = []
    for asset in sorted(files, key=lambda a: a.key):
        with x.path(asset).open() as f:
            columns = None
            for line in f:
                if line.startswith("#"):
                    continue
                if columns is None:
                    columns = [c.strip() for c in line.split(",")]
                    pick = [columns.index(c) for c in ("height", "DBH", "crown_radius")]
                    width = max(pick) + 1
                    continue
                parts = line.split(",", width)
                if len(parts) > width - 1:
                    rows.append([float(parts[i]) for i in pick])
    trees = np.array(rows, dtype=float).reshape(-1, 3)
    trees = trees[trees[:, 0] >= MIN_TREE_HEIGHT_M]
    x.cache[key] = trees
    return trees


def _tree_metric(name, label, description, unit, bounds, extract):
    descriptor(
        name=name,
        version=1,
        label=label,
        description=description,
        category="trees",
        basis="method",
        per_method="tree-metrics",
        value_type="number",
        unit=unit,
        inputs=("tree-metrics/{method}",),
        cost="light",
        state="internal",
        bounds=bounds,
    )(extract)


def _column(x: DatasetInputs, method: str, column: int, positive: bool = False):
    trees = tree_metrics(x, method)
    values = trees[:, column]
    if positive:
        values = values[values > 0]
    if values.size == 0:
        raise NotApplicable("no trees of at least 2 m with this measure")
    return values


def tree_model_density_per_ha(x: DatasetInputs, method: str):
    return len(tree_metrics(x, method)) / (x.footprint.area_m2 / 10_000)


_tree_metric(
    "tree_model_density_per_ha",
    "Tree density (tree models)",
    "Trees at least 2 m tall in this Method's tree models, per hectare of footprint (see footprint_area_ha). Unlike stem density, no segment-diagnostics tree checks are applied.",
    "trees/ha",
    (0, 20000),
    tree_model_density_per_ha,
)


def _percentile(column: int, q: float, scale: float = 1.0, positive: bool = False):
    import numpy as np

    def extract(x: DatasetInputs, method: str):
        return float(np.percentile(_column(x, method, column, positive), q)) * scale

    return extract


_tree_metric(
    "tree_height_median_m",
    "Tree height, median (tree models)",
    "Median height of the trees at least 2 m tall in this Method's tree models.",
    "m",
    (0, 120),
    _percentile(0, 50),
)
_tree_metric(
    "tree_height_p95_m",
    "Tree height p95 (tree models)",
    "95th percentile of tree height over the trees at least 2 m tall in this Method's tree models.",
    "m",
    (0, 120),
    _percentile(0, 95),
)
_tree_metric(
    "tree_dbh_median_cm",
    "DBH, median (tree models)",
    "Median diameter at breast height of the trees at least 2 m tall in this Method's tree models (trees with a DBH only).",
    "cm",
    (0, 500),
    _percentile(1, 50, 100.0, positive=True),
)
_tree_metric(
    "tree_dbh_p95_cm",
    "DBH p95 (tree models)",
    "95th percentile of diameter at breast height over the trees at least 2 m tall in this Method's tree models (trees with a DBH only).",
    "cm",
    (0, 500),
    _percentile(1, 95, 100.0, positive=True),
)
_tree_metric(
    "crown_radius_median_m",
    "Crown radius, median (tree models)",
    "Median crown radius of the trees at least 2 m tall in this Method's tree models.",
    "m",
    (0, 30),
    _percentile(2, 50, positive=True),
)
