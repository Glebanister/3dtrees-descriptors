# 3dtrees-descriptors: agent contract

Descriptor exploration for 3Dtrees.earth: the extractor package, snapshots built on geos,
the internal explore site and the marimo research kit. Read this file first, then
[`README.md`](README.md) for commands.

## Where things are decided

- Linear project **Dataset descriptors** (`P-3DT-257`), team 3Dtrees (`3DT`), workspace
  `geosense-ufr`. Exploration issues are 3DT-3416 to 3DT-3428; MVP issues 3DT-3429 to 3DT-3432.
- [Design: Descriptor exploration on geos](https://linear.app/geosense-ufr/document/design-descriptor-exploration-on-geos-85a402ba4411)
  is the source of truth for scope. Read it before starting an Exploration issue.
- Tracker conventions for the planning skills: [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md).

## Layout

- `descriptors/`: extractor package (registry, extractors, runners). Tests: `descriptors/tests`.
- `snapshots/`: snapshot builder and catalogue enrichment (stdlib only, runs on geos).
- `explore/server.py`: API for the site (stdlib only).
- `site/`: the explore website (React, Vite, Tailwind; 3dtrees.earth tokens).
- `research/`: marimo kit; its own [`AGENTS.md`](research/AGENTS.md) briefs research agents.
- `data/`: local snapshots, values and downloads. Never committed.

## Data rules

- Real data only: geos snapshots and the 3Dtrees STAC catalogue, never synthetic data.
- Use the project vocabulary (`descriptors/vocabulary/vocabulary.yaml`): Catalog, Collection,
  Dataset, Method, Product are capitalised.
- Bulk compute runs on geos (`ssh geos`; logins take ~40 s, so use long timeouts or run in the
  background). `/mnt/data` is nearly full: snapshots hold tables, never raw clouds.
- geos is shared. Never use its GPUs without notifying the group first. Keep CPU jobs polite:
  `package_runner` runs at nice 19 with one thread per worker; check `uptime` before raising `--workers`.
- Ayushi's packages are read-only; every output goes under `/mnt/data/3dtrees/explore/`.
- The NAS (`/mnt/gsdata`) needs `setup-nas` with the user's university password. Only the user
  runs it; if NAS reads fail with "Host is down", ask them.
- Missing production files (segment diagnostics, rasters, overviews) come from the `3dtrees`
  CLI (skill `3dtrees-cli`), into `data/` locally, then `rsync` to geos.

## Working

- Work on branches; the user reviews before merge.
- Before committing: `.venv/bin/python -m pytest -q descriptors/tests` and, for site changes,
  `cd site && npx tsc --noEmit -p .`.
- Site and API run from `.claude/launch.json` (`explore-api` on :23310, `explore-site` on :23311).
  Check site changes in the browser before reporting them done.
- Changing a View's settings must never move its chart up or down: wrap anything above a chart
  whose height follows the settings in `Steady` (`site/src/charts/common.tsx`), and check the
  chart's top stays put in the browser.
- Never delete a snapshot, even one just built: open pages and links are pinned to snapshot ids.
- Keep replies and docs short. For new designs, brainstorm ideas one at a time with the user
  before writing a full plan (skills `grilling`, `grill-with-docs`).

## Skills

In `.agents/skills/` (linked from `.claude/skills/`): `grilling`, `grill-me`, `grill-with-docs`,
`domain-modeling`, `to-spec`, `to-tickets`, `wayfinder` (from mattpocock/skills, pinned in
`skills-lock.json`) and `3dtrees-cli` (copied from the 3dtrees repo; it loads the CLI's own
guide with `3dtrees skill`).
