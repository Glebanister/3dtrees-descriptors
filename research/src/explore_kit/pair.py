"""explore-pair <link>: one command from a View on the site to a marimo notebook with a coding agent.

It finds or clones the repo, writes the notebook, opens it in marimo, and starts Claude Code
in research/ (where AGENTS.md makes it a 3Dtrees data expert) pairing on the open notebook
through the marimo-pair skill. Closing Claude Code stops marimo; the notebook stays on disk.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

from .links import from_link
from .notebook import render, slug

REPO = "git@github.com:Glebanister/3dtrees-descriptors.git"
BRANCH = "explore-site-stage-1"  # until it is merged into main
PLUGIN = "marimo-pair@marimo-pair"


def say(msg: str) -> None:
    print(f"\033[2m›\033[0m {msg}", flush=True)


def find_repo(start: Path) -> Path | None:
    for p in [start, *start.parents]:
        if (p / "research" / "AGENTS.md").exists() and (p / "site").is_dir():
            return p
    return None


def need(cmd: str, hint: str) -> None:
    if not shutil.which(cmd):
        sys.exit(f"`{cmd}` is not installed. {hint}")


def free_port(start: int = 2718) -> int:
    for port in range(start, start + 100):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)):
                return port
    raise RuntimeError("no free port")


def has_plugin() -> bool:
    f = Path.home() / ".claude" / "plugins" / "installed_plugins.json"
    try:
        return PLUGIN in json.loads(f.read_text()).get("plugins", {})
    except (OSError, ValueError):
        return False


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("link", help="the View's link from the site (…/v/<id>)")
    ap.add_argument("--dir", type=Path, default=Path.home() / "3dtrees-descriptors", help="where to clone the repo if you are not in it (default: ~/3dtrees-descriptors)")
    ap.add_argument("--no-agent", action="store_true", help="only open the notebook in marimo")
    args = ap.parse_args()

    need("git", "Install git first.")
    need("uv", "Install it: curl -LsSf https://astral.sh/uv/install.sh | sh")
    if not args.no_agent:
        need("claude", "Install Claude Code: https://claude.com/claude-code (or pass --no-agent).")

    repo = find_repo(Path.cwd()) or find_repo(args.dir)
    if repo is None:
        say(f"Cloning the repo into {args.dir}")
        subprocess.run(["git", "clone", "--quiet", "--branch", BRANCH, REPO, str(args.dir)], check=True)
        repo = args.dir
    research = repo / "research"
    say("Preparing the Python environment")
    subprocess.run(["uv", "sync", "--quiet"], cwd=research, check=True)

    view = from_link(args.link)
    notebooks = research / "notebooks"
    notebooks.mkdir(exist_ok=True)
    nb = notebooks / f"{slug(view.title or f'view-{view.id}')}.py"
    if nb.exists():
        nb = nb.with_name(f"{nb.stem}-{view.id}.py")
    nb.write_text(render(view, args.link if args.link.startswith("http") else None))
    rel = nb.relative_to(research)
    say(f"Wrote {rel}")

    port = free_port()
    log = open(notebooks / ".marimo.log", "w")
    marimo = subprocess.Popen(
        ["uv", "run", "marimo", "edit", "--watch", "--port", str(port), str(rel)],
        cwd=research, stdout=log, stderr=subprocess.STDOUT,
    )
    for _ in range(120):
        with socket.socket() as s:
            if not s.connect_ex(("127.0.0.1", port)):
                break
        if marimo.poll() is not None:
            sys.exit(f"marimo did not start; see {notebooks / '.marimo.log'}")
        time.sleep(0.5)
    say(f"marimo is open at http://localhost:{port}")

    if args.no_agent:
        say("Press Ctrl-C to stop marimo")
        try:
            marimo.wait()
        except KeyboardInterrupt:
            marimo.terminate()
        return 0

    if not has_plugin():
        say("Installing the marimo-pair skill for Claude Code")
        subprocess.run(["claude", "plugin", "marketplace", "add", "marimo-team/marimo-pair"], check=False)
        subprocess.run(["claude", "plugin", "install", PLUGIN], check=True)

    prompt = (
        f"/marimo-pair Pair with me on the notebook {rel}; it is open in marimo at http://localhost:{port} "
        f"(run marimo commands with `uv run`). It continues the explore View \"{view.title or view.id}\". "
        "Read AGENTS.md; if the cells are stale, run them; look at what the notebook shows, then tell me in a few lines what you see "
        "and suggest two or three next questions."
    )
    try:
        subprocess.run(["claude", prompt], cwd=research)
    finally:
        marimo.terminate()
        say(f"Stopped marimo. The notebook is {nb}; reopen it with: cd {research} && uv run marimo edit {rel}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
