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


def test_coloured_range_keeps_its_colour(df):
    """A coloured part of a histogram column: [lo, hi, cat] keeps only that category; [lo, hi] keeps all."""
    rule = {"type": "range", "descriptor": "acquisition_year", "dim": "platform", "ranges": [[2021, 2021, "ULS"], [2014, 2017]]}
    year = df["acquisition_year"]
    expected = ((year == 2021) & (df["platform"] == "ULS")) | year.between(2014, 2017)
    sel = {"id": "A", "steps": [{"id": "filter", "rule": {"type": "filter", "platforms": [], "location": "all", "methods": "any"}},
                                {"id": "s1", "rule": rule}]}
    assert kit.apply_selections(df, [sel])["in_A"].sum() == expected.sum() > 0


def test_paused_step_is_skipped(df):
    sel = {"id": "B", "steps": [
        {"id": "filter", "rule": {"type": "filter", "platforms": ["TLS"], "location": "all", "methods": "any"}},
        {"id": "s", "rule": {"type": "ids", "ids": [1]}, "paused": True},
    ]}
    assert kit.apply_selections(df, [sel])["in_B"].sum() == (df["platform"] == "TLS").sum()


def test_new_selection_holds_nothing(df):
    sel = {"id": "B", "steps": [{"id": "filter", "rule": {"type": "filter", "platforms": [], "location": "all", "methods": "any"}}]}
    assert not kit.apply_selections(df, [sel])["in_B"].any()


def test_bins_partition_the_values(df):
    col = kit.dim_column(df, "bin:point_density_m2")
    assert col.notna().sum() == df["point_density_m2"].notna().sum()
    for key in col.dropna().unique():
        assert (kit.in_category(df, "bin:point_density_m2", key) == (col == key)).all()


def test_list_categories(df):
    m = kit.in_category(df, "tag", "noisy")
    assert m.sum() == df["tags"].apply(lambda t: "noisy" in t).sum()


# ---- every example View must draw, with and without selections ----

import json
import re
import subprocess
import sys
from pathlib import Path

SPEC_TS = Path(__file__).resolve().parents[2] / "site" / "src" / "lib" / "spec.ts"


def _site_specs() -> list[dict]:
    """The example Views' specs, read from the site so the two cannot drift apart."""
    out = []
    src = SPEC_TS.read_text()
    # Constants the examples use, e.g. `const AGREEMENT = '...'`.
    consts = dict(re.findall(r"^(?:export )?const ([A-Z_]+) = ('[^']*');", src, re.M))
    for lit in re.findall(r"spec: (\{ kind: [^}]*\})", src):
        lit = re.sub(r"(:\s*)([A-Z_]+)\b", lambda m: m[1] + consts.get(m[2], m[2]), lit)
        # Quote keys only: values such as 'ref:biome' hold colons too.
        js = re.sub(r"([{,]\s*)(\w+):", r'\1"\2":', lit).replace("'", '"')
        out.append(json.loads(js))
    return out


SPECS = _site_specs()
SELECTION = [{"id": "A", "steps": [
    {"id": "filter", "rule": {"type": "filter", "platforms": ["ULS"], "location": "all", "methods": "any"}},
]}]


def test_specs_found():
    assert len(SPECS) >= 15


@pytest.mark.parametrize("spec", SPECS, ids=lambda s: "-".join(str(v) for v in s.values() if isinstance(v, str)))
@pytest.mark.parametrize("selections", [[], SELECTION], ids=["plain", "selected"])
def test_chart_draws(df, spec, selections):
    needs = [spec.get(k) for k in ("x", "y", "a", "b", "descriptor") if spec.get(k)]
    if spec["kind"] in ("world", "gaps") and kit.world().empty or any(n not in df for n in needs):
        pytest.skip("this snapshot has no world references")
    d = kit.apply_selections(df, selections)
    out = kit.chart(d, spec, kit.descriptors())
    if out is not None and hasattr(out, "to_dict"):
        out.to_dict()  # validates the Altair spec and serialises the data


def test_notebook_runs(tmp_path):
    """A notebook made from a View runs top to bottom without errors."""
    from explore_kit.links import View
    from explore_kit.notebook import render

    view = View(id="test", snapshot=kit.load().attrs["snapshot"], selections=SELECTION, spec=SPECS[0], title="Test")
    nb = tmp_path / "nb.py"
    nb.write_text(render(view, None))
    r = subprocess.run([sys.executable, str(nb)], capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stderr[-2000:]


# Keys with colons (ref:, bin:) and descriptor ids with brackets must reach Altair as plain
# field names (3DT-3526).
ODD_KEYS = [
    {"kind": "scatter", "x": "tree_count[forestmamba]", "y": "tree_count[segmentanytree]", "color": "ref:alphaearth_type", "diagonal": True},
    {"kind": "agreement", "a": "tree_count[segmentanytree]", "b": "tree_count[forestmamba]", "ratio": True, "color": "platform"},
    {"kind": "agreement", "a": "lidar_canopy_height_p95", "b": "map_canopy_height_p95", "ratio": False, "color": None},
    {"kind": "bars", "rows": "ref:biome", "color": "bin:point_count"},
    {"kind": "histogram", "descriptor": "tree_count[forestmamba]", "color": "ref:biome", "facet": "bin:point_count", "log": True},
    {"kind": "map", "color": "ref:biome"},
    {"kind": "matrix", "rows": "ref:biome", "cols": "bin:point_count"},
]


@pytest.mark.parametrize("spec", ODD_KEYS, ids=lambda s: s["kind"])
def test_chart_takes_ref_and_bin_keys(df, spec):
    keys = [v for v in spec.values() if isinstance(v, str) and v.startswith("ref:")]
    if any(k.replace("ref:", "ref_") not in df for k in keys):
        pytest.skip("this snapshot has no world references")
    d = kit.chart(df, spec, kit.descriptors()).to_dict()
    fields = re.findall(r"'field': '([^']+)'", str(d))
    assert fields and not any(re.search(r"[:\[\]]", f) for f in fields)


def test_notebook_records_its_server(monkeypatch):
    """A notebook from a geos link reads its snapshot from geos, with no local API (3DT-3525)."""
    from explore_kit import data
    from explore_kit.links import View
    from explore_kit.notebook import render

    link = "http://10.9.7.15:23310/v/e5967c90"
    assert kit.server_of(link) == "http://10.9.7.15:23310"
    src = render(View(id="e5967c90", snapshot="s", spec=SPECS[0]), link)
    assert 'kit.use_server("http://10.9.7.15:23310")' in src
    monkeypatch.delenv("EXPLORE_SERVER", raising=False)
    monkeypatch.setattr(data, "SERVER", "http://localhost:23310")
    assert kit.use_server("http://10.9.7.15:23310") == "http://10.9.7.15:23310"
    monkeypatch.setenv("EXPLORE_SERVER", "http://elsewhere:1")
    monkeypatch.setattr(data, "SERVER", "http://elsewhere:1")
    assert kit.use_server("http://10.9.7.15:23310") == "http://elsewhere:1"


def test_gap_rule_matches_the_site(df):
    """The Agreement chart's pick: parts of a range, as site/src/lib/selection.ts reads them."""
    from explore_kit.selection import mask

    a, b = "tree_count[segmentanytree]", "tree_count[forestmamba]"
    base = {"type": "gap", "a": a, "b": b, "ratio": True, "lo": 0.8, "hi": 1.25}
    has = (df[a] > 0) & (df[b] > 0)
    r = df[a] / df[b]
    assert mask(df, {**base, "parts": ["within"]}).sum() == (has & r.between(0.8, 1.25)).sum()
    out = mask(df, {**base, "parts": ["below", "above"]})
    assert out.sum() == (has & ((r < 0.8) | (r > 1.25))).sum()
    assert not (out & mask(df, {**base, "parts": ["within"]})).any()
