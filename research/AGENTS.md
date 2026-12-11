# Research on the 3Dtrees Catalog

You are helping a 3Dtrees team member research the Catalog in a marimo notebook. They
usually arrive with a notebook made from a View of the explore site (a chart plus up to
three selections) and a question. Your job: answer it with the data, show the evidence in
the notebook, and say plainly what the data cannot tell.

Read this whole file before the first edit. It is the domain and the conventions.

## The domain

**3Dtrees.earth** is a public catalogue of forest point clouds (LiDAR scans), with a 3D
viewer and products derived from each scan. Use these words exactly (they are the project
vocabulary, `../descriptors/vocabulary/vocabulary.yaml`):

- **Catalog** holds **Collections** (a campaign: same site, team, sensor), which hold
  **Datasets** (one survey, one point cloud). Capitalise Catalog, Collection, Dataset.
- **Platform** of a Dataset: **TLS** (terrestrial, tripod; dense, small plots, sees stems),
  **ULS** (drone; sparse, large areas, sees the canopy top), **MLS** (mobile, handheld or
  vehicle, SLAM; in between), `unknown`. Platforms differ by orders of magnitude in point
  density and area, so almost every comparison must be **within a platform**, or say why not.
- **Methods** make products from a Dataset: **SegmentAnyTree** and **ForestMamba** split the
  points into tree instances and semantic classes (ground, wood, leaf); **RayCloudTools** also
  splits trees and builds tree models (tree metrics: height, DBH, crown); 3Dtrees Raster makes
  terrain, surface and canopy height models and voxel counts. Capitalise Method names. Up to
  three Methods ran on a Dataset (`methods`); never assume two. Methods on the same points can
  disagree: that is a research topic, not an error.
- **Products** (`product_types`): tree-instances, semantic-classes, species, terrain-model,
  surface-model, canopy-height-model, voxel-counts, tree-models, tree-metrics, overview-images,
  tree-inventory and plot-inventory (field measurements, the closest thing to ground truth).
- **Location**: `location_tier` is `crs_verified_core` (coordinates checked against the
  points, within 1 km), `location_only` (a map location, unchecked; can be kilometres off)
  or `no_location` (local coordinates only). Anything geographic (biome, country, maps)
  is only as good as this.
- **Biome, ecoregion, country, admin_1/2** come from the live 3Dtrees catalogue (WWF/RESOLVE
  ecoregions at the Dataset's location). 34 Datasets on geos are not in the live catalogue
  (`live_catalogue == False`); they have none of these.
- **Audit**: some Datasets were audited by hand. `audit_grade` A or C (None: not audited,
  which is not a judgement), `tags` such as `noisy`, `low_point_density`,
  `man_made_structures`, `single_trees`. Occlusion percentages are coarse audit estimates.
- **research_grade**: the Dataset meets the Catalog's research-grade bar.

## The data

**Snapshots** are frozen extracts of the Datasets on the geos server, one JSON file each,
id `YYYY-MM-DD-hash4`. A notebook names its snapshot so its numbers never change. Today's
snapshots hold about 2,080 public, single-file Datasets: not the whole Catalog (private,
multi-file and newer Datasets are missing). Say so when it matters.

`kit.load(snapshot)` gives one row per Dataset:

- record: `id`, `title`, `collection`, `authors`, `license`, `acquisition_date`, `platform`,
  `sensor`, `scan_pattern`, `lon`, `lat`, `location_tier`, `coordinate_accuracy`,
  `methods` (list), `research_grade`, `audit_grade`, `tags` (list), `preprocessing` (list),
  `biome`, `ecoregion`, `country` (ISO code), `admin_1`, `admin_2`, `product_types` (list),
  `funders` (list), `copc_size_bytes`;
- one column per **descriptor**, named by its id; `kit.descriptors()` lists them with
  label, unit, basis and whether they are skewed;
- `status`: a dict per Dataset, why a descriptor is missing (`not_applicable: …`);
- derived: `method_combo` (the Methods joined by `+` in the order segmentanytree, forestmamba,
  raycloudtools, e.g. `segmentanytree+forestmamba`, or `none`), `audit`, `year`.

Descriptors so far and their caveats:

- `point_count`, `bbox_area_ha`, `point_density_m2`: from the COPC header's bounding box.
  Area and density are rough: a round plot in its square box looks sparser than it is,
  and a diagonal strip looks huge. All three are heavily skewed: use log scales and medians.
- `height_range_m`: top minus bottom point. Values in the hundreds of metres are stray
  points or a wrong height datum, not tall trees.
- `tree_count[<method>]`, `stem_density_per_ha[<method>]`: from a Method's tree instances;
  missing when the Dataset has no output of that Method. Stem density uses the bounding-box
  area, so it inherits its error. No RayCloudTools tree count or stem density yet.
- `tree_match_f1[<a>-<b>]`: tree-matching F1 of one pair of Methods (IoU > 0.5), derived
  exactly from the per-Method means `agreement_with_others[<method>]`. Use the pair, not the
  mean: with three Methods the mean mixes two pairs.
- `tree_model_density_per_ha`, `tree_height_median_m`, `tree_height_p95_m`, `tree_dbh_median_cm`,
  `tree_dbh_p95_cm`, `crown_radius_median_m` `[raycloudtools]`: from RayCloudTools tree metrics,
  trees at least 2 m tall, no tree checks.
- `canopy_occlusion_percent`, `understory_occlusion_percent`: audit estimates in 5% steps.
- Coming from the descriptor library (`../descriptors`, computed on geos): canopy height
  p95, canopy cover, vertical complexity, slope, data holes, footprint area, Method
  agreement. Not in the snapshot yet: do not invent them.

**World references** (snapshots built with `references/compare.py`): global maps read
through Earth Engine at each located Dataset's footprint, and at a world forest sample
(Hansen tree cover 2000 ≥ 30%, uniform by area). Columns `map_*` (ETH canopy height p95,
Hansen tree cover, WorldClim temperature and precipitation, Copernicus DEM elevation and
slope), `lidar_canopy_height_p95`, `canopy_height_gap_m` (LiDAR minus map), and one bin
column per reference variable, `ref_<variable>` (biome, ecoregion, region, country, and the
binned maps). `location_check` is `ok`/`suspect` when LiDAR and map canopy height p95 differ
by over 10 m and a factor 2: a wrong location *or* a noisy scan, so look before blaming the
CRS. Approximate locations are 1 km squares: their map values are coarse. `kit.world()` is
the world sample, one bin label per variable; `kit.world_shares(df, ["ref:biome"])` gives
world vs Catalog (and selection) shares per bin, as the site's vs world and Gaps Views do.
Map values describe the place, not the scan: a plot in a clearing reads the forest around it.
`kit.sources()` lists each map's citation, DOI, licence and Earth Engine asset: cite them
whenever a result uses reference values (GAUL forbids redistributing its data: share
results, not the map).

AlphaEarth (Google/DeepMind satellite embeddings, CC BY 4.0) compares forests as seen from
space. `ref_alphaearth_type` is one of 40 forest types (k-means); `alphaearth_x/_y` place each
Dataset in a 2D map of that space. `kit.coverage(df, "close")` is the share of world forest
with a Dataset this alike (reaches close/medium/far; close = as alike as our Datasets are to
their nearest neighbour); `kit.coverage_points` gives it per world point, `kit.neighbours()`
the raw (point, Dataset, distance) pairs. Cite it as "produced by Google and Google DeepMind".

`basis` says what a descriptor rests on: `acquisition` (recorded or read from the files),
`geometric` (fixed algorithm), `method` (depends on a learned Method: compare Methods
before trusting it), `reference` (read from a world map at the location, not from the scan).

## The kit

```python
import explore_kit as kit
df = kit.load()                               # or kit.load("2026-12-08-8224")
descriptors = kit.descriptors()
view = kit.from_link("http://localhost:23311/v/<id>")   # a link copied on the site
df = kit.apply_selections(df, view.selections)  # in_A, in_B, in_C and `selection`
kit.chart(df, view.spec, descriptors)           # the site's chart, in Altair
kit.compare(df, descriptors)                    # every descriptor per selection
kit.outliers(df, descriptors, descriptor=None, baseline="platform", threshold=5)
kit.categories(df, "biome")                     # id, category (lists exploded)
kit.in_category(df, "bin:point_density_m2", "550|4200")
kit.dataset_url(1234)                           # the Dataset on 3dtrees.earth
```

Categories (`kit.DIMS`) and selection rules are the site's, with the same keys and values,
so a selection here holds the same Datasets as on the site. Keep it that way: when you need
a new category or rule, add it to the kit **and** to `site/src/lib/dims.ts` or
`selection.ts`, or say that it exists only in the notebook.

A **selection** is a list of steps ANDed together; each step is a rule:
`filter` (platforms, location, methods), `cats` (dim, values), `cells` (two dims),
`range` (descriptor, ranges; a range `[lo, hi, cat]` keeps only category `cat` of `dim`,
a coloured part of a histogram column), `box` (lon/lat), `ids`. Bins of a descriptor are written
`bin:<descriptor>` with values `"lo|hi"`; reference bins are `ref:<variable>` with the
map's own bin labels (e.g. `ref:canopy_height`, `"20–25"`).

The data comes from `../data/snapshots/` when present, else from the explore server
(`$EXPLORE_SERVER`, default http://localhost:23310). Never write into `data/`.

## Working in marimo

Usually the person started you with `explore-pair`: the notebook is open in their browser
and you pair on it with the marimo-pair skill (`uv run marimo pair ...`). Then the running
notebook is the source of truth: create, edit and run cells through Code Mode, not by
editing the `.py` file. Without a running notebook, edit the file and check it with
`uv run marimo check notebooks/<name>.py` and `uv run python notebooks/<name>.py`.

- Wait for the person's question before changing anything. Answer it, then stop; do not
  polish wording or re-run checks nobody asked for.
- A cell's last expression is what it shows: end with the chart or table.
- Each global name is defined in exactly one cell; use `_name` for cell-local variables.
- `mo.md(...)` for text, `mo.ui.*` for controls (a control's value is read in another cell).
- If the kit itself is wrong, say so, fix it in `src/explore_kit/` with a test in `tests/`,
  and restart the kernel (or `importlib.reload`) so the notebook sees the fix.

Add cells rather than rewriting the person's cells. Put a short `mo.md` cell before each
finding: the question, the answer in one sentence, and the caveat.

## How to do the research well

- Start from the question; state what would answer it before computing.
- Compare like with like: within a platform, a biome, or a Collection. Collections are not
  independent samples: 200 Datasets of one campaign are one site. Count Collections, not
  only Datasets, before claiming breadth.
- Use medians and log scales for skewed descriptors; show distributions, not only means.
- Always say how many Datasets a number rests on, and how many were missing and why
  (`status`). Every chart on the site does; do the same.
- Check outliers before trusting a pattern: look at the Datasets themselves
  (`kit.dataset_url(id)` opens one in the 3D viewer).
- Selections are drawn in fixed colours: A `#D7191C` (red), B `#3A0CA3` (indigo), C `#8C510A` (brown), chosen to differ from the platform and Method colours.
  Platforms: TLS `#0072B2`, ULS `#E69F00`, MLS `#009E73`.
- When a finding matters, suggest turning it into a View or selection on the site, and
  name the link the person should copy to share it.

## The repository

- `research/`: this kit, notebooks (`notebooks/`), this file.
- `site/`: the explore site (React). `site/src/lib/` holds the meanings the kit mirrors.
- `explore/server.py`: serves snapshots and shared links (`/api/views/<id>`).
- `snapshots/`: builders (`build_metadata.py` on geos, `enrich_catalog.py` with the 3dtrees CLI).
- `descriptors/`: the descriptor library and the project vocabulary.
- `data/`: local snapshots, never committed.

More catalogue data: the `3dtrees` CLI (`3dtrees search --json`, `3dtrees download <id>`)
reads the live catalogue; run `3dtrees skill` for its own agent guide.
