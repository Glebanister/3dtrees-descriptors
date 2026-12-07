"""The kit must mean what the site means. Needs a local snapshot (data/snapshots); skips otherwise."""

import pytest

import explore_kit as kit
from explore_kit.data import _data_dir

pytestmark = pytest.mark.skipif(_data_dir() is None, reason="no local snapshot")


@pytest.fixture(scope="module")
def df():
    return kit.load()


def test_one_row_per_dataset(df):
    assert df["id"].is_unique
    assert not any(c.startswith("in_") for c in df.columns), "in_<X> is reserved for selections"


def test_selection_is_and_of_steps(df):
    sel = {"id": "A", "steps": [
        {"id": "filter", "rule": {"type": "filter", "platforms": ["TLS"], "location": "verified", "methods": "any"}},
        {"id": "s1", "rule": {"type": "range", "descriptor": "acquisition_year", "ranges": [[2021, 2025]]}},
    ]}
    out = kit.apply_selections(df, [sel])
    expected = (df["platform"] == "TLS") & (df["location_tier"] == "crs_verified_core") & df["acquisition_year"].between(2021, 2025)
    assert out["in_A"].sum() == expected.sum() > 0


def test_paused_step_is_skipped(df):
    sel = {"id": "B", "steps": [{"id": "s", "rule": {"type": "ids", "ids": [1]}, "paused": True}]}
    assert kit.apply_selections(df, [sel])["in_B"].all()


def test_bins_partition_the_values(df):
    col = kit.dim_column(df, "bin:point_density_m2")
    assert col.notna().sum() == df["point_density_m2"].notna().sum()
    for key in col.dropna().unique():
        assert (kit.in_category(df, "bin:point_density_m2", key) == (col == key)).all()


def test_list_categories(df):
    m = kit.in_category(df, "tag", "noisy")
    assert m.sum() == df["tags"].apply(lambda t: "noisy" in t).sum()
