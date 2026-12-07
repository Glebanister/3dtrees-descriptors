"""Compute descriptors for Dataset folders the 3dtrees CLI downloaded.

Reads only local files and writes no database, so it serves research over a
snapshot (Catalog analysis) and trying a candidate descriptor before it is
registered. Each folder is one Dataset (`item.json` plus its assets):

    3dtrees download 4061 -o snapshot/4061
    python -m descriptors.batch snapshot/* --out values.csv

The output is long: one row per Dataset, descriptor and variant. Keep
snapshots and outputs outside the repository; they can hold private data.
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import sys
from pathlib import Path

from descriptors.inputs import from_item_dir
from descriptors.registry import definitions
from descriptors.runner import compute

COLUMNS = (
    "dataset_id",
    "descriptor",
    "variant",
    "version",
    "status",
    "value",
    "unit",
    "basis",
    "message",
    "input_generations",
)


def run(directories: list[Path], only: set[str] | None = None) -> list[dict]:
    chosen = [d for d in definitions() if not only or d.name in only]
    by_name = {d.name: d for d in chosen}
    rows = []
    for directory in directories:
        if not (directory / "item.json").exists():
            logging.warning("Skipping %s: no item.json", directory)
            continue
        inputs = from_item_dir(directory)
        for value in compute(chosen, inputs, force=True):
            d = by_name[value.descriptor]
            rows.append(
                {
                    "dataset_id": inputs.dataset_id,
                    "descriptor": value.descriptor,
                    "variant": value.variant,
                    "version": value.version,
                    "status": value.status,
                    "value": value.value,
                    "unit": d.unit or "",
                    "basis": d.basis,
                    "message": value.message or "",
                    "input_generations": json.dumps(
                        value.input_generations, sort_keys=True
                    ),
                }
            )
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("directories", nargs="+", type=Path)
    parser.add_argument("--out", type=Path, help="CSV file (default: standard output)")
    parser.add_argument(
        "--only", action="append", help="Compute only these descriptors"
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    rows = run(args.directories, set(args.only or ()))
    out = args.out.open("w", newline="") if args.out else sys.stdout
    try:
        writer = csv.DictWriter(out, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    finally:
        if args.out:
            out.close()
    counts: dict[str, int] = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    logging.info("%d values: %s", len(rows), counts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
