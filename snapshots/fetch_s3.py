"""Download production files from the 3Dtrees S3 products bucket (read-only).

Input: a TSV with one file per line: dataset id, file name, size, STAC
`file:checksum` (multihash: 1220 + SHA-256) and S3 key. Each file goes to
OUT/<id>/<name>. It is streamed through `aws s3 cp - ` into `<name>.part`,
hashed on the way in, and renamed only when size and SHA-256 match. Finished
files are skipped, so rerunning resumes.

    python3 snapshots/fetch_s3.py list.tsv OUT --workers 4 --aws ~/.venvs/aws/bin/aws
"""

import argparse
import hashlib
import logging
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

BUCKET = "s3://frct-3dtrees-products"
CHUNK = 8 << 20


def fetch(aws: str, profile: str, out: Path, row: list[str]) -> tuple[str, int]:
    ident, name, size, checksum, key = row
    size = int(size)
    target = out / ident / name
    if target.exists() and target.stat().st_size == size:
        return "skip", 0
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    digest = hashlib.sha256()
    proc = subprocess.Popen(
        [aws, "--profile", profile, "s3", "cp", "--only-show-errors", f"{BUCKET}/{key}", "-"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    written = 0
    with part.open("wb") as f:
        while chunk := proc.stdout.read(CHUNK):
            digest.update(chunk)
            f.write(chunk)
            written += len(chunk)
    err = proc.stderr.read().decode().strip()
    if proc.wait() != 0:
        raise RuntimeError(f"aws exit {proc.returncode}: {err[-300:]}")
    if written != size:
        raise RuntimeError(f"size {written} != {size}")
    if checksum and checksum.startswith("1220") and digest.hexdigest() != checksum[4:]:
        raise RuntimeError("SHA-256 mismatch")
    part.rename(target)
    return "ok", written


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tsv", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--aws", default="aws")
    ap.add_argument("--profile", default="3dtrees-read")
    args = ap.parse_args()
    logging.basicConfig(format="%(asctime)s %(message)s", level=logging.INFO)

    rows = [line.rstrip("\n").split("\t") for line in args.tsv.open() if line.strip()]
    total = sum(int(r[2]) for r in rows)
    logging.info("%d files, %.1f GB, %d workers -> %s", len(rows), total / 1e9, args.workers, args.out)
    done_bytes, failed, start = 0, 0, time.time()
    with ThreadPoolExecutor(args.workers) as pool:
        futures = {pool.submit(fetch, args.aws, args.profile, args.out, r): r for r in rows}
        for n, fut in enumerate(as_completed(futures), 1):
            row = futures[fut]
            try:
                status, nbytes = fut.result()
            except Exception as e:  # keep going; a rerun retries
                failed += 1
                logging.info("%d/%d %s/%s FAILED %s", n, len(rows), row[0], row[1], e)
                continue
            done_bytes += nbytes
            rate = done_bytes / max(time.time() - start, 1) / 1e6
            logging.info("%d/%d %s/%s %s (%.0f MB/s)", n, len(rows), row[0], row[1], status, rate)
    logging.info("finished: %d failed, %.1f GB new in %.1f h", failed, done_bytes / 1e9, (time.time() - start) / 3600)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
