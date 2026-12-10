# 3dtrees-descriptors

Descriptor exploration for 3Dtrees: extractor package, snapshot builder, explore site and marimo kit.
Design: https://linear.app/geosense-ufr/document/design-descriptor-exploration-on-geos-85a402ba4411

## Layout

- `snapshots/build_metadata.py`: builds a frozen metadata snapshot on geos (stdlib only).
- `explore/server.py`: serves snapshots, shared views (`/v/<id>`) and the built site (stdlib only).
- `snapshots/enrich_catalog.py`: adds live-catalogue fields (biome, ecoregion, country, products, funders) from the 3dtrees CLI.
- `site/`: the explore website (React, Vite, Tailwind; 3dtrees.earth's tokens and components).
- `research/`: the research kit for marimo and coding agents (`AGENTS.md` briefs the agent).
- `data/`: local snapshots and views, never committed.

## Run locally

```bash
scp -r geos:/mnt/data/3dtrees/explore/snapshots/<id> data/snapshots/ && ln -sfn <id> data/snapshots/current
python3 explore/server.py --data data --port 23310
cd site && npm install && npx vite        # http://localhost:23311, proxies /api to 23310
```

## Launch on geos

```bash
deploy/geos.sh             # build the site, copy code + site + new snapshots, restart the server
deploy/geos.sh --no-data   # code and site only
```

The server runs in the tmux session `explore` on geos, at http://10.9.7.15:23310 (university
network or VPN; or `ssh -L 23310:127.0.0.1:23310 geos` and http://localhost:23310). Logs go to
`/mnt/data/3dtrees/explore/server.log`, shared views to `/mnt/data/3dtrees/explore/views`.
Stop it with `ssh geos tmux kill-session -t explore`. `EXPLORE_PORT`, `EXPLORE_HOST` override the defaults.

## Build a snapshot on geos

```bash
python3 snapshots/build_metadata.py --out /mnt/data/3dtrees/explore/snapshots \
  /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc
```

## Compute descriptors on geos

Ayushi's packages are read-only: every output goes under `/mnt/data/3dtrees/explore/`.

```bash
.venv/bin/python -m descriptors.package_runner --out /mnt/data/3dtrees/explore/values --workers 16 \
  --products /mnt/data/3dtrees/explore/products \
  /mnt/data/3dtrees/explore/repaired /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc
```

- `--products`: segment diagnostics and tile metrics (for stem density), downloaded locally with
  `3dtrees download <ids> --asset 'segment-diagnostics-*' --asset 'tile-metrics-*' -o data/products`
  and copied with `rsync -a data/products/ geos:/mnt/data/3dtrees/explore/products/`.
- `repaired/` comes first, so it wins: Datasets whose COPC file on the NAS is corrupt (119, 1188),
  rebuilt from `3dtrees download <id> --asset 'point-cloud-with-predictions-*'` and
  `python3 snapshots/repair_package.py <original package> repaired/<id>`.

- Other Methods' segmentations: Ayushi's packages carry SegmentAnyTree (and ForestMamba in 756), never
  RayCloudTools. The point clouds with predictions (all Methods) plus RayCloudTools tree metrics and
  terrain model for the 583 Datasets that miss one are on the NAS under
  `/mnt/gsdata/projects/3dtrees/explore/predictions/<id>/`, fetched from the read-only S3 products
  bucket (profile `3dtrees-read`, keys matched to STAC assets by size) with
  `python3 snapshots/fetch_s3.py predictions-583.tsv <out> --aws ~/.venvs/aws/bin/aws`.
  The S3 credentials are removed from geos after the run; a rerun needs them again.

## Add derived descriptors

After merging values: the tree count ratio between the Methods.

```bash
python3 snapshots/derive.py --snapshots data/snapshots --base current
```

## Add live-catalogue fields

```bash
3dtrees search --max-items 10000 --json > data/stac/items.jsonl
python3 snapshots/enrich_catalog.py --snapshots data/snapshots --base current --stac data/stac/items.jsonl
```

## Compare with world reference maps (3DT-3421)

Earth Engine reads the maps; only small tables come back, nothing is stored on geos.

```bash
ssh geos python3 - --values /mnt/data/3dtrees/explore/values \
    /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc \
    < snapshots/footprints.py > data/references/footprints.jsonl
.venv/bin/python references/footprints.py --inputs data/references/footprints.jsonl \
    --snapshot data/snapshots/current --out data/references/footprints.geojson
.venv/bin/python references/sample.py --project <ee-project> --footprints data/references/footprints.geojson \
    --out data/references/run-2 --batch 1000 --workers 40          # resumable; ~100k world forest points
.venv/bin/python references/compare.py --run data/references/run-2 \
    --footprints data/references/footprints.geojson --snapshots data/snapshots --base current
```

`compare.py` writes a new snapshot with map values per Dataset, `world.json` (the world
sample as bin codes, which the site's vs world and Gaps Views compare against live) and
`references.json` (the precomputed comparison, for the record).

AlphaEarth (3DT-3422) adds forest types, coverage and neighbour pairs for the Coverage View:

```bash
.venv/bin/python references/alphaearth.py sample --project <ee-project> --run data/references/run-2 \
    --footprints data/references/footprints.geojson --snapshot data/snapshots/current \
    --out data/references/alphaearth-1
.venv/bin/python references/alphaearth.py analyse --project <ee-project> --out data/references/alphaearth-1
.venv/bin/python references/compare.py ... --alphaearth data/references/alphaearth-1
```

After a new snapshot file type, restart `explore-api`: it serves only the files it knows.

## Research in marimo with a coding agent

See `research/README.md`. In short: `cd research && uv sync`, `uv run explore-notebook <link>`,
`uv run marimo edit --watch notebooks/<name>.py`, then `claude` in `research/`.
