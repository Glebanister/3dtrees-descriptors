// Getting a View out of the site: its Datasets as CSV, or a marimo notebook that
// reads the same snapshot from this server and redraws the View in Altair.

import type { DimKey } from './dims';
import type { Evaluated, Rule, Selection } from './selection';
import type { ChartSpec } from './spec';
import type { Dataset, DescriptorDef } from './types';

export function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const BASE_COLS = ['id', 'title', 'collection', 'platform', 'location_tier', 'lon', 'lat', 'acquisition_date', 'audit_grade'] as const;

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = Array.isArray(v) ? v.join(';') : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** Every Dataset with its descriptor values and one in_<selection> column per selection. */
export function toCsv(datasets: Dataset[], descriptors: DescriptorDef[], sets: Evaluated[]): string {
  const head = [...BASE_COLS, 'methods', 'tags', ...descriptors.map((d) => d.id), ...sets.map((s) => `in_${s.selection.id}`)];
  const rows = datasets.map((d) =>
    [
      ...BASE_COLS.map((c) => cell(d[c])),
      cell(d.methods),
      cell(d.tags),
      ...descriptors.map((x) => cell(d.values[x.id])),
      ...sets.map((s) => (s.members.has(d.id) ? '1' : '0')),
    ].join(','),
  );
  return [head.join(','), ...rows].join('\n');
}

// ---- marimo ----

/** The pandas column a category lives in. */
const COL: Record<DimKey, string> = {
  platform: 'platform',
  location_tier: 'location_tier',
  methods: 'method_combo',
  audit_grade: 'audit',
  collection: 'collection',
  year: 'year',
  tag: 'tags',
};

const py = (v: unknown) => JSON.stringify(v).replaceAll('null', 'None').replaceAll('true', 'True').replaceAll('false', 'False');

function catTest(dim: DimKey, values: string[]): string {
  return dim === 'tag'
    ? `df["tags"].apply(lambda ts: any(t in ${py(values)} for t in ts))`
    : `df[${py(COL[dim])}].isin(${py(values)})`;
}

function ruleMask(rule: Rule): string {
  switch (rule.type) {
    case 'filter': {
      const parts: string[] = [];
      if (rule.platforms.length) parts.push(`df["platform"].isin(${py(rule.platforms)})`);
      if (rule.location === 'verified') parts.push(`(df["location_tier"] == "crs_verified_core")`);
      if (rule.location === 'located') parts.push(`(df["location_tier"] != "no_location")`);
      if (rule.methods === 'both' || rule.methods === 'none') parts.push(`(df["method_combo"] == ${py(rule.methods)})`);
      if (rule.methods === 'has_segmentanytree') parts.push(`df["methods"].apply(lambda m: "segmentanytree" in m)`);
      if (rule.methods === 'has_forestmamba') parts.push(`df["methods"].apply(lambda m: "forestmamba" in m)`);
      return parts.length ? parts.join(' & ') : 'True';
    }
    case 'cats':
      return catTest(rule.dim, rule.values);
    case 'cells':
      return rule.cells.map(([r, c]) => `(${catTest(rule.rows, [r])} & ${catTest(rule.cols, [c])})`).join(' | ');
    case 'range':
      return rule.ranges.map(([lo, hi]) => `df[${py(rule.descriptor)}].between(${lo}, ${hi})`).join(' | ');
    case 'box':
      return rule.boxes.map(([w, s, e, n]) => `(df["lon"].between(${w}, ${e}) & df["lat"].between(${s}, ${n}))`).join(' | ');
    case 'ids':
      return `df["id"].isin(${py(rule.ids)})`;
  }
}

function selectionCode(sel: Selection): string {
  const steps = sel.steps.filter((s) => !s.paused);
  const lines = steps.map((s) => `    m &= (${ruleMask(s.rule)})  # ${s.source ?? 'Filters'}`);
  return [`def in_${sel.id}(df):`, '    m = pd.Series(True, index=df.index)', ...lines, '    return m'].join('\n');
}

function chartCode(spec: ChartSpec, descriptors: DescriptorDef[]): string {
  const color = (dim: DimKey | null) =>
    `alt.Color("selection:N", scale=alt.Scale(domain=SEL_DOMAIN, range=SEL_RANGE)) if SEL_DOMAIN else ${
      dim ? `alt.Color("${COL[dim]}:N")` : 'alt.value("#4c78a8")'
    }`;
  switch (spec.kind) {
    case 'matrix':
      return `_d = df${spec.rows === 'tag' || spec.cols === 'tag' ? '.explode("tags")' : ''}
_m = "bbox_area_ha" if ${py(spec.measure === 'area')} else "id"
_t = _d.groupby([${py(COL[spec.rows])}, ${py(COL[spec.cols])}]).agg(value=(_m, "sum" if _m != "id" else "count")).reset_index()
_base = alt.Chart(_t).encode(y="${COL[spec.rows]}:N", x="${COL[spec.cols]}:N")
chart = _base.mark_rect().encode(color="value:Q") + _base.mark_text().encode(text=alt.Text("value:Q", format=",.0f"))`;
    case 'bars': {
      const rows = COL[spec.rows];
      return `_d = df${spec.rows === 'tag' || spec.color === 'tag' ? '.explode("tags")' : ''}
_top = _d["${rows}"].value_counts().head(${spec.top}).index
_d = _d[_d["${rows}"].isin(_top)]
chart = alt.Chart(_d).mark_bar().encode(
    y=alt.Y("${rows}:N", sort="-x"),
    x=alt.X(${spec.measure === 'area' ? '"sum(bbox_area_ha):Q"' : '"count():Q"'}${spec.normalize ? ', stack="normalize"' : ''}),
    color=${color(spec.color)},
)`;
    }
    case 'histogram': {
      const desc = descriptors.find((d) => d.id === spec.descriptor);
      const col = spec.log ? `log10_${spec.descriptor}` : spec.descriptor;
      return `_d = df[df[${py(spec.descriptor)}].notna()${spec.log ? ` & (df[${py(spec.descriptor)}] > 0)` : ''}].copy()
${spec.log ? `_d[${py(col)}] = np.log10(_d[${py(spec.descriptor)}])\n` : ''}chart = alt.Chart(_d).mark_bar(opacity=0.85).encode(
    x=alt.X("${col}:Q", bin=alt.Bin(maxbins=${spec.bins || 40}), title=${py(`${spec.log ? 'log10 ' : ''}${desc?.label ?? spec.descriptor}${desc?.unit ? ` (${desc.unit})` : ''}`)}),
    y="count():Q",
    color=${color(spec.color)},
)${spec.facet ? `.facet(row="${COL[spec.facet]}:N")` : ''}`;
    }
    case 'map':
      return `_d = df[df["lon"].notna()]
_world = alt.topo_feature("https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json", "land")
chart = (
    alt.Chart(_world).mark_geoshape(fill="#e5e7eb", stroke="white")
    + alt.Chart(_d).mark_circle(size=18, opacity=0.8).encode(
        longitude="lon:Q", latitude="lat:Q", color=${color(spec.color)}, tooltip=["id", "title", "platform"]
    )
).project("equalEarth").properties(width=800, height=420)`;
    case 'outliers':
      return `def robust_outliers(df, descriptor, baseline, threshold, skewed):
    rows = []
    groups = df.groupby(baseline) if baseline else [("all", df)]
    for g, part in groups:
        v = part[descriptor].dropna()
        if skewed:
            v = np.log10(v[v > 0])
        if len(v) < 20:
            continue
        med = v.median()
        mad = 1.4826 * (v - med).abs().median()
        if not mad:
            continue
        z = (v - med) / mad
        for i in z[z.abs() > threshold].index:
            rows.append({"id": df.at[i, "id"], "group": g, "descriptor": descriptor, "value": df.at[i, descriptor], "z": z[i]})
    return pd.DataFrame(rows)

_skewed = set(descriptors.loc[descriptors["skewed"], "id"]) | {"height_range_m"}
_ids = ${spec.descriptor ? py([spec.descriptor]) : `[d for d in descriptors.loc[descriptors["basis"] != "method", "id"] if d not in ("canopy_occlusion_percent", "understory_occlusion_percent", "acquisition_year")]`}
chart = pd.concat([robust_outliers(df, d, ${spec.baseline ? py(COL[spec.baseline]) : 'None'}, ${spec.threshold}, d in _skewed) for d in _ids], ignore_index=True)
if len(chart):
    chart = chart.reindex(chart["z"].abs().sort_values(ascending=False).index).merge(df[["id", "title"] + [f"in_{s}" for s in SELECTIONS]], on="id")`;
  }
}

/** A marimo notebook redrawing one View from the live snapshot, with the selections as columns. */
export function toMarimo(opts: {
  title: string;
  spec: ChartSpec;
  snapshot: string;
  origin: string;
  selections: Selection[];
  descriptors: DescriptorDef[];
}): string {
  const sels = opts.selections.filter((s) => !s.paused);
  const colors: Record<string, string> = { A: '#D55E00', B: '#7B3FA0', C: '#1B9E77' };
  return `# /// script
# dependencies = ["marimo", "pandas", "numpy", "altair"]
# ///
# ${opts.title}
# Generated by the 3Dtrees explore site. Run: marimo edit ${slug(opts.title)}.py

import marimo

app = marimo.App(width="medium")


@app.cell
def _():
    import json
    import urllib.request

    import altair as alt
    import marimo as mo
    import numpy as np
    import pandas as pd
    return alt, json, mo, np, pd, urllib


@app.cell
def _(json, pd, urllib):
    SERVER = ${py(opts.origin)}
    SNAPSHOT = ${py(opts.snapshot)}
    with urllib.request.urlopen(f"{SERVER}/api/snapshots/{SNAPSHOT}/datasets.json") as r:
        raw = json.load(r)
    descriptors = pd.DataFrame(raw["descriptors"])
    df = pd.DataFrame([{**{k: v for k, v in d.items() if k not in ("values", "status")}, **d["values"]} for d in raw["datasets"]])

    def _combo(m):
        sat, fm = "segmentanytree" in m, "forestmamba" in m
        return "both" if sat and fm else "segmentanytree" if sat else "forestmamba" if fm else "none"

    df["method_combo"] = df["methods"].apply(_combo)
    df["audit"] = df["audit_grade"].fillna("none")
    df["year"] = df["acquisition_year"].astype("Int64").astype(str)
    df["tags"] = df["tags"].apply(lambda ts: [t for t in ts if not t.startswith("isq_")])
    return descriptors, df


@app.cell
def _(df, pd):
    # Selections from the site, as rules: they hold on newer snapshots too.
${indent(sels.map(selectionCode).join('\n\n'), 4) || '    pass'}

    SELECTIONS = ${py(sels.map((s) => s.id))}
${sels.map((s) => `    df[${py(`in_${s.id}`)}] = in_${s.id}(df)`).join('\n')}
    # First matching selection, for colour.
    df["selection"] = "rest"
    for _s in reversed(SELECTIONS):
        df.loc[df[f"in_{_s}"], "selection"] = _s
    SEL_DOMAIN = SELECTIONS + ["rest"] if SELECTIONS else []
    SEL_RANGE = [${sels.map((s) => py(colors[s.id])).join(', ')}${sels.length ? ', ' : ''}"#cbd5e1"]
    return SELECTIONS, SEL_DOMAIN, SEL_RANGE


@app.cell
def _(SELECTIONS, SEL_DOMAIN, SEL_RANGE, alt, descriptors, df, np, pd):
${indent(chartCode(opts.spec, opts.descriptors), 4)}
    chart
    return (chart,)


if __name__ == "__main__":
    app.run()
`;
}

function indent(s: string, n: number): string {
  const pad = ' '.repeat(n);
  return s
    .split('\n')
    .map((l) => (l ? pad + l : l))
    .join('\n');
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'view';
}
