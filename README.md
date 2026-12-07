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

## Build a snapshot on geos

```bash
python3 snapshots/build_metadata.py --out /mnt/data/3dtrees/explore/snapshots \
  /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc
```

## Add live-catalogue fields

```bash
3dtrees search --max-items 10000 --json > data/stac/items.jsonl
python3 snapshots/enrich_catalog.py --snapshots data/snapshots --base current --stac data/stac/items.jsonl
```

## Research in marimo with a coding agent

See `research/README.md`. In short: `cd research && uv sync`, `uv run explore-notebook <link>`,
`uv run marimo edit --watch notebooks/<name>.py`, then `claude` in `research/`.
