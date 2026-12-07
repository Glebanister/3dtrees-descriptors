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
