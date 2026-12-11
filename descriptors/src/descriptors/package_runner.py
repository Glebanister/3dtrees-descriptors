"""Compute every descriptor for the Datasets of the COPC packages on geos.

    descriptors-packages --out /mnt/data/3dtrees/explore/values --workers 24 \
        --products /mnt/data/3dtrees/explore/products \
        /mnt/gsdata/projects/3dtrees/ayushi_3dtrees /mnt/data/3dtrees/031126_ayushi_copc

Writes one `<out>/<dataset id>.json` per Dataset. A Dataset is skipped when
its file was computed from the same point cloud with the same extractor
versions, so a rerun computes only what is new or changed (a descriptor
depends only on its own Dataset). Smallest clouds go first.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import os
import sys
import time
import traceback
from multiprocessing import get_context
from pathlib import Path

from descriptors.copc_package import downloaded_predictions, downloaded_tables, from_copc_package
from descriptors.grids import GRIDS_VERSION
from descriptors.registry import definitions
from descriptors.runner import compute


def code_version() -> str:
    """Changes when any extractor version or the grid algorithm changes."""
    parts = sorted(f"{d.name}:{d.version}" for d in definitions()) + [f"grids:{GRIDS_VERSION}"]
    return hashlib.sha1(",".join(parts).encode()).hexdigest()[:12]


def _cloud_sha(directory: Path) -> str:
    meta = json.loads((directory / "metadata.json").read_text())
    return (meta.get("copc") or {}).get("sha256") or ""


def _tables(products: Path | None, directory: Path, predictions: Path | None = None) -> list[str]:
    """Generations of the downloaded tables and production clouds: new ones make
    a Dataset stale."""
    found = downloaded_tables(products / directory.name if products else None)
    found.update(downloaded_predictions(predictions / directory.name if predictions else None))
    return sorted(f"{k}:{a.generation_id}" for k, (a, _) in found.items())


def _up_to_date(
    out: Path, directory: Path, version: str, products: Path | None = None, predictions: Path | None = None
) -> bool:
    if not out.exists():
        return False
    try:
        done = json.loads(out.read_text())
    except json.JSONDecodeError:
        return False
    return (
        done.get("code_version") == version
        and done.get("cloud_sha256") == _cloud_sha(directory)
        and done.get("tables", []) == _tables(products, directory, predictions)
    )


def compute_one(job: tuple[str, str, str, str, str]) -> tuple[str, str, float]:
    directory, out_dir, version = Path(job[0]), Path(job[1]), job[2]
    products = Path(job[3]) if job[3] else None
    predictions = Path(job[4]) if job[4] else None
    started = time.monotonic()
    out = out_dir / f"{directory.name}.json"
    try:
        inputs = from_copc_package(directory, products, predictions)
        values = compute(definitions(), inputs, force=True)
        g = inputs.cache.get("grids")
        info = {"cell_m": g.cell, "ground_classified": g.ground_classified, "points": g.points} if g else {}
        body = {
            "dataset_id": inputs.dataset_id,
            "code_version": version,
            "cloud_sha256": _cloud_sha(directory),
            "tables": _tables(products, directory, predictions),
            "seconds": round(time.monotonic() - started, 1),
            "grids": info,
            "values": [
                {
                    "key": v.key,
                    "descriptor": v.descriptor,
                    "variant": v.variant,
                    "version": v.version,
                    "status": v.status,
                    "value": v.value,
                    "message": v.message,
                }
                for v in values
            ],
        }
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(body, default=float))
        tmp.replace(out)
        return directory.name, "ok", time.monotonic() - started
    except Exception:  # one Dataset's failure must not stop the run
        (out_dir / f"{directory.name}.error.txt").write_text(traceback.format_exc())
        return directory.name, "error", time.monotonic() - started


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("packages", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) // 4))
    ap.add_argument("--products", type=Path, help="tables the 3dtrees CLI downloaded, <products>/<id>/")
    ap.add_argument(
        "--predictions", type=Path, help="production clouds and RayCloudTools tree metrics, <predictions>/<id>/"
    )
    ap.add_argument("--ids", help="comma-separated Dataset ids (default: all)")
    ap.add_argument("--limit", type=int, help="at most this many Datasets")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")

    args.out.mkdir(parents=True, exist_ok=True)
    # geos is shared: one core per worker (numpy would start a thread per core in
    # every worker), lowest CPU priority, and no GPUs (they need notice to the group).
    for var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ.setdefault(var, "1")
    os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")
    os.nice(19 - os.nice(0))
    version = code_version()
    wanted = set(args.ids.split(",")) if args.ids else None
    seen: set[str] = set()
    dirs: list[Path] = []
    for pkg in args.packages:
        for d in pkg.iterdir():
            if d.is_dir() and d.name.isdigit() and (d / "metadata.json").exists() and d.name not in seen:
                if wanted is None or d.name in wanted:
                    seen.add(d.name)
                    dirs.append(d)

    def size(d: Path) -> int:
        try:
            return next(d.glob("*.copc.laz")).stat().st_size
        except (StopIteration, OSError):
            return 0

    todo = sorted(
        (d for d in dirs if not _up_to_date(args.out / f"{d.name}.json", d, version, args.products, args.predictions)),
        key=size,
    )
    if args.limit:
        todo = todo[: args.limit]
    logging.info("%d Datasets, %d to compute, code %s, %d workers", len(dirs), len(todo), version, args.workers)

    done = errors = 0
    with get_context("spawn").Pool(args.workers, maxtasksperchild=1) as pool:
        for name, status, seconds in pool.imap_unordered(compute_one, [(str(d), str(args.out), version, str(args.products or ""), str(args.predictions or "")) for d in todo]):
            done += 1
            errors += status == "error"
            logging.info("%d/%d %s %s in %.0fs", done, len(todo), name, status, seconds)
    logging.info("finished: %d computed, %d errors", done - errors, errors)
    return 0


if __name__ == "__main__":
    sys.exit(main())
