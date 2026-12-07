"""Dataset descriptors (P-3DT-257): extractors on synthetic Datasets with known
answers, the runner's statuses and staleness, and a golden set of real public
Datasets whose values are pinned.

The synthetic Dataset is a 40 m × 40 m plot on 0.5 m rasters: a terrain model
tilting 10 % to the east, a canopy 12 m tall over its western half, four trees
in the segment diagnostics, and a point cloud whose two Methods agree on three
of four trees.
"""

from __future__ import annotations

import csv
import json
import math
import os
from pathlib import Path

import numpy as np
import pytest
import yaml

from descriptors.inputs import from_item_dir
from descriptors.model import (
    Definition,
    InputUnavailable,
    NotApplicable,
    Pending,
)
from descriptors.registry import definition, definitions
from descriptors.runner import Stored, compute

PACKAGE = Path(__file__).resolve().parents[1]
GOLDEN = Path(__file__).with_name("descriptor_golden.json")
NODATA = -999999.0
SIDE = 80  # cells of 0.5 m: 40 m
CELL = 0.5
VOXEL_BANDS = 40  # 20 m in 0.5 m bands


def _tif(path: Path, data, cell: float, metadata: str = "", nodata: str = "-999999"):
    import tifffile

    tags = [(33550, "d", 3, (cell, cell, 0.0), False), (42113, "s", 0, nodata, False)]
    if metadata:
        tags.append((42112, "s", 0, metadata, False))
    layout = (
        {"photometric": "minisblack", "planarconfig": "contig"}
        if data.ndim == 3
        else {}
    )
    tifffile.imwrite(path, data, extratags=tags, **layout)


def _voxel_metadata(size: float) -> str:
    return f'<GDALMetadata>\n  <Item name="voxel_size_m">{size}</Item>\n</GDALMetadata>'


def make_dataset(
    directory: Path, *, platform="ULS", methods=("segmentanytree", "forestmamba")
) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    # Terrain: z = 0.1·x, a 10 % slope (5.71°). The DTM has 1 m cells.
    xs = np.arange(40, dtype="float64")
    _tif(directory / "terrain-model-raster.tif", np.tile(0.1 * xs, (40, 1)), 1.0)
    # Canopy: 12 m over the western half, 0 m over the eastern half.
    chm = np.zeros((SIDE, SIDE), dtype="float32")
    chm[:, : SIDE // 2] = 12.0
    _tif(directory / "canopy-height-model-raster.tif", chm, CELL)
    # Voxels: every column covered in band 0 (ground) except a 10 m × 10 m hole
    # in the south-east; the western half also has vegetation from 2 m to 12 m.
    counts = np.zeros((SIDE, SIDE, VOXEL_BANDS), dtype="uint32")
    counts[:, :, 0] = 5
    counts[60:80, 60:80, 0] = 0
    counts[:, : SIDE // 2, 4:24] = 3
    _tif(
        directory / "voxel-counts-raster.tif",
        counts,
        CELL,
        _voxel_metadata(CELL),
        "4294967295",
    )
    # Segment diagnostics: four trees, one rejected, one counted in another tile.
    for method in methods:
        with (directory / f"segment-diagnostics-{method}.csv").open(
            "w", newline=""
        ) as f:
            w = csv.writer(f)
            w.writerow(["tile_id", "PredInstance", "is_tree", "apex_in_tile"])
            w.writerows(
                [
                    [1, 1, "TRUE", "TRUE"],
                    [1, 2, "TRUE", "TRUE"],
                    [1, 3, "FALSE", "TRUE"],
                    [2, 4, "TRUE", "FALSE"],
                    [2, 4, "TRUE", "TRUE"],
                ]
            )
    _cloud(directory / "point-cloud-with-predictions-7.laz", methods)
    generations = [
        {
            "id": f"gen-{m}",
            "method": m,
            "product_types": ["tree-instances", "semantic-classes"],
        }
        for m in methods
    ]
    assets = {
        "terrain-model-raster": {
            "3dtrees:product_type": "terrain-model",
            "3dtrees:method": "raster",
            "3dtrees:generation": "gen-raster",
        },
        "canopy-height-model-raster": {
            "3dtrees:product_type": "canopy-height-model",
            "3dtrees:method": "raster",
            "3dtrees:generation": "gen-raster",
        },
        "voxel-counts-raster": {
            "3dtrees:product_type": "voxel-counts",
            "3dtrees:method": "raster",
            "3dtrees:generation": "gen-raster",
        },
        "point-cloud-with-predictions-7": {
            "3dtrees:delivery": "point-cloud-with-predictions",
            "3dtrees:generation": "gen-viewer",
        },
        **{
            f"segment-diagnostics-{m}": {
                "3dtrees:product_type": "segment-diagnostics",
                "3dtrees:method": "raster",
                "3dtrees:generation": "gen-raster",
            }
            for m in methods
        },
    }
    item = {
        "id": "7",
        "geometry": {
            "type": "Polygon",
            "coordinates": [
                [
                    [7.8, 48.0],
                    [7.8005, 48.0],
                    [7.8005, 48.0004],
                    [7.8, 48.0004],
                    [7.8, 48.0],
                ]
            ],
        },
        "properties": {
            "3dtrees:platform": platform,
            "instruments": ["Zenmuse L1"],
            "description": "A synthetic plot.",
            "start_datetime": "2024-05-19T00:00:00Z",
            "3dtrees:acquisition_date_known": True,
            "3dtrees:authors": [{"name": "A B", "orcid": "0000-0000-0000-0001"}],
            "3dtrees:funding": [],
            "pc:count": 160_000,
            "proj:code": "EPSG:32632",
            "3dtrees:location_source": "outline",
            "3dtrees:country": "DE",
            "3dtrees:biome": "Temperate Broadleaf & Mixed Forests",
            "3dtrees:generations": generations,
        },
        "assets": assets,
    }
    (directory / "item.json").write_text(json.dumps(item))
    return directory


def _cloud(path: Path, methods):
    """Four trees of 100 points each; ForestMamba splits tree 4 in two."""
    import laspy

    ids = np.repeat(np.arange(1, 5), 100)
    header = laspy.LasHeader(point_format=3, version="1.4")
    dims = {
        "segmentanytree": "PredInstance_SAT",
        "forestmamba": "PredInstance_FM",
        "raycloudtools": "PredInstance_RCT",
    }
    for m in methods:
        header.add_extra_dim(laspy.ExtraBytesParams(name=dims[m], type=np.int32))
    cloud = laspy.LasData(header)
    cloud.x = np.arange(ids.size, dtype=float)
    cloud.y = np.zeros(ids.size)
    cloud.z = np.zeros(ids.size)
    for m in methods:
        values = ids.copy()
        if m == "forestmamba":
            values[350:] = 5
        cloud[dims[m]] = values
    cloud.write(path)


def values_of(directory: Path) -> dict:
    found = compute(definitions(), from_item_dir(directory), force=True)
    return {v.key: v for v in found}


@pytest.fixture(scope="module")
def synthetic(tmp_path_factory) -> dict:
    return values_of(make_dataset(tmp_path_factory.mktemp("descriptors") / "7"))


@pytest.mark.unit
def test_record_descriptors(synthetic):
    assert synthetic["platform"].value == "ULS"
    assert synthetic["point_count"].value == 160_000
    assert synthetic["crs_georeferenced"].value is True
    # Date, sensor, description and ORCID; no funding.
    assert synthetic["metadata_completeness"].value == pytest.approx(0.8)
    assert synthetic["country"].value == "DE"
    assert synthetic["biome"].value == "Temperate Broadleaf & Mixed Forests"


@pytest.mark.unit
def test_canopy_and_terrain(synthetic):
    assert synthetic["canopy_height_p95"].value == pytest.approx(12.0)
    assert synthetic["canopy_cover"].value == pytest.approx(0.5)
    assert synthetic["slope_mean_deg"].value == pytest.approx(
        math.degrees(math.atan(0.1)), abs=1e-6
    )
    # Vegetation fills 2 m to 12 m evenly: 10 equal one-metre layers above
    # the first metre, then one empty layer (1 m to 2 m) of 11 in all.
    assert synthetic["vertical_complexity"].value == pytest.approx(
        math.log(10) / math.log(11), abs=1e-6
    )


@pytest.mark.unit
def test_footprint_holes_and_density(synthetic):
    # The covered cells' centres span 39 m × 39 m, less the 10 m × 10 m hole
    # in one corner, which the convex hull bridges.
    area_m2 = synthetic["footprint_area_ha"].value * 10_000
    assert area_m2 == pytest.approx(39 * 39 - 0.5 * 9 * 9, rel=0.01)
    # On the 40 × 40 one-metre grid the hull cuts the empty corner along
    # x + y = 68: 45 of its 100 empty cells lie inside, of 1,545 in all.
    assert synthetic["data_hole_share"].value == pytest.approx(45 / 1545)
    assert synthetic["point_density_m2"].value == pytest.approx(160_000 / area_m2)


@pytest.mark.unit
def test_method_variants(synthetic):
    assert synthetic["method_count"].value == 2
    area_ha = synthetic["footprint_area_ha"].value
    for method in ("segmentanytree", "forestmamba"):
        # Trees 1, 2 and 4 (once, at its apex tile); tree 3 fails the checks.
        assert synthetic[f"stem_density_per_ha[{method}]"].value == pytest.approx(
            3 / area_ha
        )
    # Three of four trees match one to one: F1 = 2·3 / (4 + 5).
    for method in ("segmentanytree", "forestmamba"):
        assert synthetic[f"agreement_with_others[{method}]"].value == pytest.approx(
            6 / 9
        )
    assert synthetic["agreement_with_others[forestmamba]"].input_generations == {
        "tree-instances": synthetic["method_count"].input_generations["tree-instances"],
        "point-cloud-with-predictions": "gen-viewer",
    }


@pytest.mark.unit
def test_one_method_has_no_agreement(tmp_path):
    found = values_of(make_dataset(tmp_path / "7", methods=("segmentanytree",)))
    assert found["agreement_with_others[segmentanytree]"].status == "not_applicable"
    assert found["method_count"].value == 1


@pytest.mark.unit
def test_missing_products_are_pending(tmp_path):
    directory = make_dataset(tmp_path / "7")
    (directory / "canopy-height-model-raster.tif").unlink()
    found = values_of(directory)
    assert found["canopy_height_p95"].status == "pending"
    assert found["canopy_cover"].status == "pending"
    assert found["slope_mean_deg"].status == "ok"


def _definition(extract, **overrides) -> Definition:
    fields = dict(
        name="test_value",
        version=1,
        label="Test",
        description="Test.",
        category="quality",
        basis="acquisition",
        value_type="number",
        unit=None,
        inputs=("record",),
        cost="free",
        state="internal",
        extract=extract,
        bounds=(0, 1),
    )
    fields.update(overrides)
    return Definition(**fields)


@pytest.mark.unit
def test_runner_statuses(tmp_path):
    inputs = from_item_dir(make_dataset(tmp_path / "7"))

    def raises(error):
        def extract(_):
            raise error

        return extract

    cases = {
        "ok": _definition(lambda _: 0.5),
        "invalid": _definition(lambda _: 1.5),
        "failed": _definition(raises(ZeroDivisionError("x"))),
        "pending": _definition(raises(Pending("later"))),
        "not_applicable": _definition(raises(NotApplicable("never"))),
    }
    for expected, d in cases.items():
        (value,) = compute([d], inputs)
        assert value.status == expected, expected
    (invalid,) = compute([cases["invalid"]], inputs)
    assert invalid.value == 1.5, "an out-of-bounds value is kept, marked invalid"
    (failed,) = compute([_definition(lambda _: "text")], inputs)
    assert failed.status == "failed"


@pytest.mark.unit
def test_runner_skips_values_whose_inputs_did_not_change(tmp_path):
    inputs = from_item_dir(make_dataset(tmp_path / "7"))
    d = _definition(lambda _: 0.5)
    (first,) = compute([d], inputs)
    stored = [Stored("test_value", "", 1, "ok", first.input_generations)]
    assert compute([d], inputs, stored) == []
    moved = [Stored("test_value", "", 1, "ok", {"record": "sha1:older"})]
    assert len(compute([d], inputs, moved)) == 1
    bumped = _definition(lambda _: 0.5, version=2)
    assert len(compute([bumped], inputs, stored)) == 1, "a new version is computed"


@pytest.mark.unit
def test_a_method_that_disappears_is_retired(tmp_path):
    inputs = from_item_dir(make_dataset(tmp_path / "7", methods=("segmentanytree",)))
    d = definition("stem_density_per_ha")
    stored = [
        Stored(d.name, "segmentanytree", d.version, "ok", {}),
        Stored(d.name, "contributor", d.version, "ok", {"tree-instances": "old"}),
    ]
    retired = [v for v in compute([d], inputs, stored) if v.variant == "contributor"]
    assert [(v.status, v.value) for v in retired] == [("not_applicable", None)]
    already = [Stored(d.name, "contributor", d.version, "not_applicable", {})]
    assert not [v for v in compute([d], inputs, already) if v.variant == "contributor"]


@pytest.mark.unit
def test_storage_failure_retries_the_job_instead_of_storing_failed(tmp_path):
    inputs = from_item_dir(make_dataset(tmp_path / "7"))

    def unreachable(_key):
        raise ConnectionError("object storage unreachable")

    inputs.opener = unreachable
    asset = next(iter(inputs.assets.values()))
    d = _definition(lambda i: i.path(asset) and 0.5)
    with pytest.raises(InputUnavailable):
        compute([d], inputs)


@pytest.mark.unit
def test_contributed_tree_instances_are_a_method(tmp_path):
    directory = make_dataset(tmp_path / "7")
    item = json.loads((directory / "item.json").read_text())
    item["properties"]["3dtrees:contributed_products"] = [
        {
            "product_type": "tree-instances",
            "method": "contributor",
            "origin": "label",
            "attribute_name": "PredInstance",
        }
    ]
    (directory / "item.json").write_text(json.dumps(item))
    found = values_of(directory)
    assert found["method_count"].value == 3
    assert "stem_density_per_ha[contributor]" in found


class _FakeWorkerClient:
    """Claims, inputs and writes of the descriptor worker's RPCs."""

    def __init__(self, jobs):
        self.jobs = list(jobs)
        self.calls = []

    def rpc(self, name, params):
        self.calls.append((name, params))
        data = None
        if name == "claim_descriptor_jobs_v1":
            data = [self.jobs.pop(0)] if self.jobs else []
        elif name == "descriptor_inputs_v1":
            data = {"id": params["p_dataset_id"], "archived": False, "platform": "ULS"}
        elif name == "record_descriptor_values_v1":
            data = len(params["p_rows"])
        elif name == "finish_descriptor_job_v1":
            data = "done"

        class _Result:
            def execute(self_inner):
                return type("R", (), {"data": data})()

        return _Result()


@pytest.mark.unit
def test_registry_rules():
    found = definitions()
    names = [d.name for d in found]
    assert len(names) == len(set(names))
    for d in found:
        assert (d.basis == "method") == (d.per_method is not None), d.name
        assert d.location_derived or not any(
            i.startswith("location") for i in d.inputs
        ), d.name
        json.dumps(d.registry_row())
    assert {d.basis for d in found} == {
        "acquisition",
        "geometric",
        "method",
        "external",
    }
    assert definition("stem_density_per_ha").per_method == "tree-instances"


@pytest.mark.unit
def test_vocabulary_names_every_descriptor():
    vocabulary = yaml.safe_load((PACKAGE / "vocabulary/vocabulary.yaml").read_text())
    named = vocabulary["descriptors"]
    registered = {d.name: d for d in definitions()}
    assert list(named) == list(registered)
    for name, entry in named.items():
        assert entry["label"] == registered[name].label, name
        assert entry["basis"] == registered[name].basis, name
        assert entry.get("status") == "planned", (
            "descriptors are planned until they ship"
        )
        assert set(vocabulary["descriptor_bases"]) >= {entry["basis"]}


# --- Golden set --------------------------------------------------------------
# Values of real public Datasets, pinned per descriptor version. Their files
# are not in the repository; point DESCRIPTOR_GOLDEN_DIR at folders downloaded
# with `3dtrees download <id> -o DIR` (see descriptor_golden.json for the
# assets). A changed value at the same version fails: bump the version.


def _golden():
    return json.loads(GOLDEN.read_text())


@pytest.mark.unit
@pytest.mark.skipif(
    not os.environ.get("DESCRIPTOR_GOLDEN_DIR"), reason="DESCRIPTOR_GOLDEN_DIR not set"
)
@pytest.mark.parametrize("dataset_id", sorted(_golden()["datasets"]))
def test_golden_values(dataset_id):
    pinned = _golden()["datasets"][dataset_id]
    found = values_of(Path(os.environ["DESCRIPTOR_GOLDEN_DIR"]) / dataset_id)
    for key, expected in pinned.items():
        name = key.split("[")[0]
        if definition(name).version != expected["version"]:
            continue  # bumped: re-pin after checking the new values
        value = found[key]
        assert value.status == expected["status"], key
        if isinstance(expected.get("value"), float):
            assert value.value == pytest.approx(expected["value"], rel=1e-6), key
        else:
            assert value.value == expected.get("value"), key
