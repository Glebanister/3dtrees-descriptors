"""explore-notebook <link>: write notebooks/<title>.py from a link copied on the explore site."""

from __future__ import annotations

import argparse
from pathlib import Path

from .links import from_link
from .notebook import render, slug


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("link", help="a link from the site's notebook dialog or Copy link (…/v/<id>), or the id")
    ap.add_argument("--out", type=Path, default=Path("notebooks"), help="folder for the notebook (default: notebooks)")
    ap.add_argument("--name", help="file name without .py (default: from the View's title)")
    args = ap.parse_args()

    view = from_link(args.link)
    args.out.mkdir(parents=True, exist_ok=True)
    path = args.out / f"{args.name or slug(view.title or f'view-{view.id}')}.py"
    if path.exists():
        path = path.with_name(f"{path.stem}-{view.id}.py")
    path.write_text(render(view, args.link if args.link.startswith("http") else None))
    print(path)
    print(f"Open it:  uv run marimo edit --watch {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
