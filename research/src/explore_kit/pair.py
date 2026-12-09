"""explore-pair <link>: one command from a View on the site to a marimo notebook with a coding agent.

It finds or clones the repo, writes the notebook, opens it in marimo, and starts Claude Code
in research/ (where AGENTS.md makes it a 3Dtrees data expert) pairing on the open notebook
through the marimo-pair skill. Closing Claude Code stops marimo; the notebook stays on disk.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

from .links import from_link, server_of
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


def notebook_id(base: str, token: str, path: Path, wait: float = 60) -> str | None:
    """The marimo notebook id of `path`, once the browser has opened it. marimo has no
    session before a browser connects, so `marimo pair list` run too early finds nothing."""
    req = urllib.request.Request(f"{base}/api/sessions", headers={"Authorization": f"Bearer {token}"})
    end = time.time() + wait
    while time.time() < end:
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                for s in json.load(r).values():
                    if Path(s.get("path") or s.get("filename") or "").resolve() == path.resolve():
                        return s.get("notebook_id")
        except (OSError, ValueError):
            pass
        time.sleep(1)
    return None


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
    elif repo == args.dir:
        # Our own clone: keep it current. A copy you run it from is yours to update.
        r = subprocess.run(["git", "-C", str(repo), "pull", "--ff-only", "--quiet"], capture_output=True, text=True)
        if r.returncode:
            say(f"Could not update {repo} (local changes?); going on with it as it is")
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
    logfile = notebooks / ".marimo.log"
    log = open(logfile, "w")
    # The repo's own environment, not a sandbox built from the notebook's header: the kit
    # is installed from src/ there, so a fix to it reaches the notebook.
    # The notebook reads its snapshot from the server the link came from, so a link from
    # the geos site works without local data or a local API.
    env = dict(os.environ)
    if server_of(args.link):
        env.setdefault("EXPLORE_SERVER", server_of(args.link))
    marimo = subprocess.Popen(
        ["uv", "run", "marimo", "edit", "--no-sandbox", "--headless", "--watch",
         "--port", str(port), str(rel)],
        cwd=research, stdout=log, stderr=subprocess.STDOUT, env=env,
    )
    # marimo makes its own access token (which `marimo pair` also finds) and logs the address.
    url = None
    for _ in range(240):
        m = re.search(r"https?://\S+access_token=\S+", logfile.read_text())
        if m:
            url = m.group(0)
            break
        if marimo.poll() is not None:
            sys.exit(f"marimo did not start; see {notebooks / '.marimo.log'}")
        time.sleep(0.5)
    if url is None:
        sys.exit(f"marimo did not report its address; see {logfile}")
    webbrowser.open(url)
    print(f"\n  The notebook is open in your browser: \033[1m{url}\033[0m\n", flush=True)
    base, token = url.split("?")[0].rstrip("/"), url.split("access_token=")[1].split("&")[0]
    tokenfile = notebooks / ".marimo.token"
    tokenfile.write_text(token)
    tokenfile.chmod(0o600)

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

    nid = notebook_id(base, token, nb)
    if nid is None:
        say("The browser has not opened the notebook yet; the agent will look it up with `marimo pair list`")
    target = (
        f"Its notebook id is {nid}: pass `--notebook {nid} --url {base} --token-file {tokenfile.relative_to(research)}` "
        "to every `uv run marimo pair` command (no need for `marimo pair list`)."
        if nid else
        f"Find it with `uv run marimo pair list --url {base} --token-file {tokenfile.relative_to(research)}`; "
        "it is listed only once the browser tab has connected, so retry if the list is empty."
    )
    prompt = (
        f"/marimo-pair Pair with me on the notebook {rel}, open in my browser at {url} "
        f"(run marimo commands with `uv run`). {target} It continues the explore View \"{view.title or view.id}\". "
        "Read AGENTS.md. Run the cells if they are stale, then tell me in a few lines what the notebook shows "
        "and suggest two or three questions to ask next. Do not add or edit cells or files until I ask a question."
    )
    try:
        subprocess.run(["claude", prompt], cwd=research)
    finally:
        marimo.terminate()
        say(f"Stopped marimo. The notebook is {nb}; reopen it with: cd {research} && uv run marimo edit --no-sandbox {rel}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
