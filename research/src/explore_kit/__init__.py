"""Research on the 3Dtrees Catalog: the explore site's data, categories, selections and
charts, in Python. Everything here mirrors the site (site/src/lib), so a notebook made
from a View shows the same Datasets the site does.

    import explore_kit as kit
    df = kit.load()                          # the current snapshot, one row per Dataset
    view = kit.from_link("http://localhost:23311/v/8e754b5d")
    df = kit.apply_selections(df, view.selections)   # adds in_A, in_B, ... and `selection`
    kit.chart(df, view.spec)                 # the View, in Altair
    kit.compare(df)                          # every descriptor, per selection
    kit.world_shares(df, ["ref:biome"])      # world forest vs Catalog (and selections) per bin
    kit.coverage(df, "close")                # share of world forest with an AlphaEarth analogue
"""

from .data import descriptors, load, use_server, neighbours, snapshots, sources, world, world_meta, world_points
from .dims import DIMS, categories, dim_column, in_category
from .selection import apply_selections, mask, selection_mask
from .quality import outliers
from .charts import chart, coverage, world_shares
from .compare import compare
from .links import catalog_url, dataset_url, from_link, server_of, View

__all__ = [
    "DIMS",
    "View",
    "apply_selections",
    "catalog_url",
    "categories",
    "chart",
    "coverage",
    "compare",
    "dataset_url",
    "descriptors",
    "dim_column",
    "from_link",
    "in_category",
    "load",
    "neighbours",
    "mask",
    "outliers",
    "selection_mask",
    "server_of",
    "snapshots",
    "sources",
    "world",
    "world_meta",
    "world_points",
    "use_server",
    "world_shares",
]
