"""Write a marimo notebook that starts from a View of the explore site."""

from __future__ import annotations

import json
import re

from .links import View, server_of

REPO = "git+ssh://git@github.com/Glebanister/3dtrees-descriptors.git@explore-site-stage-1#subdirectory=research"


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:50] or "view"


def _py(v) -> str:
    """A Python literal for JSON data."""
    return json.dumps(v, indent=4, ensure_ascii=False).replace("null", "None").replace("true", "True").replace("false", "False")


def render(view: View, link: str | None = None) -> str:
    title = view.title or "A View from the explore site"
    sels = [s for s in view.selections if not s.get("paused")]
    server = server_of(link)
    sel_text = ", ".join(s["id"] for s in sels) if sels else "none yet"
    return f'''# /// script
# requires-python = ">=3.11"
# dependencies = ["explore-kit @ {REPO}"]
# ///
"""{title}

From the 3Dtrees explore site{f": {link}" if link else ""}. Snapshot {view.snapshot}.
Open it with `uv run marimo edit --watch notebooks/<this file>` from research/, and ask your
coding agent to continue: it knows the data from research/AGENTS.md.
"""

import marimo

__generated_with = "0.26.1"
app = marimo.App(width="medium")


@app.cell(hide_code=True)
def _():
    import marimo as mo

    import explore_kit as kit

    return kit, mo


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    # {title}

    Started from the explore site{f" ([link]({link}))" if link else ""}. Snapshot `{view.snapshot}`.
    Selections: **{sel_text}**, as columns `in_A`, `in_B`, … (and `selection`, the first one a Dataset is in).

    Next: change the chart below, compare the selections (`kit.compare`), or ask your coding agent,
    e.g. *“what separates selection A from the rest of its platform?”*
    """)
    return


@app.cell(hide_code=True)
def _(kit):
    # The View and the selections, exactly as on the site. Rules, not ids: they still
    # hold on a newer snapshot. The snapshot is read from the server the link came from,
    # unless the repo has it in data/ (or $EXPLORE_SERVER points elsewhere).
    kit.use_server({_py(server)})
    SNAPSHOT = {_py(view.snapshot)}
    SPEC = {_py(view.spec).replace(chr(10), chr(10) + "    ")}
    SELECTIONS = {_py(view.selections).replace(chr(10), chr(10) + "    ")}

    descriptors = kit.descriptors(SNAPSHOT)
    df = kit.apply_selections(kit.load(SNAPSHOT), SELECTIONS)
    return SPEC, descriptors, df


@app.cell
def _(SPEC, descriptors, df, kit):
    view_chart = kit.chart(df, SPEC, descriptors) if SPEC else None
    view_chart
    return (view_chart,)


@app.cell
def _(descriptors, df, kit):
    # Every descriptor, per selection and for the whole Catalog.
    kit.compare(df, descriptors)
    return


if __name__ == "__main__":
    app.run()
'''
