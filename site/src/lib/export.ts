// Taking a View to marimo. The notebook is the same one research/src/explore_kit/notebook.py
// writes from a link: it imports the research kit, which knows the data and the domain.

import type { Selection } from './selection';
import type { ChartSpec } from './spec';

export function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'view';
}

export const REPO = 'git+ssh://git@github.com/Glebanister/3dtrees-descriptors.git@explore-site-stage-1#subdirectory=research';

/** JSON as a Python literal, indented like json.dumps(indent=4). */
function py(v: unknown): string {
  return JSON.stringify(v, null, 4).replace(/\bnull\b/g, 'None').replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False');
}

/** Keep in step with render() in research/src/explore_kit/notebook.py. */
export function toMarimo(o: { title: string; spec: ChartSpec; snapshot: string; selections: Selection[]; link?: string }): string {
  const sels = o.selections.filter((s) => !s.paused);
  const selText = sels.length ? sels.map((s) => s.id).join(', ') : 'none yet';
  const link = o.link;
  return `# /// script
# requires-python = ">=3.11"
# dependencies = ["explore-kit @ ${REPO}"]
# ///
"""${o.title}

From the 3Dtrees explore site${link ? `: ${link}` : ''}. Snapshot ${o.snapshot}.
Open it with \`uv run marimo edit --watch notebooks/<this file>\` from research/, and ask your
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
    # ${o.title}

    Started from the explore site${link ? ` ([link](${link}))` : ''}. Snapshot \`${o.snapshot}\`.
    Selections: **${selText}**, as columns \`in_A\`, \`in_B\`, … (and \`selection\`, the first one a Dataset is in).

    Next: change the chart below, compare the selections (\`kit.compare\`), or ask your coding agent,
    e.g. *“what separates selection A from the rest of its platform?”*
    """)
    return


@app.cell(hide_code=True)
def _(kit):
    # The View and the selections, exactly as on the site. Rules, not ids: they still
    # hold on a newer snapshot.
    SNAPSHOT = ${py(o.snapshot)}
    SPEC = ${py(o.spec).replace(/\n/g, '\n    ')}
    SELECTIONS = ${py(o.selections).replace(/\n/g, '\n    ')}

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
`;
}
