// Comparisons with the world forest sample. The world side comes from world.json (one bin
// code per point and variable); our side from each Dataset's reference bins, so every
// number follows the selections and the measure.

import { REF, type DimKey } from './dims';
import type { ChartSpec } from './spec';
import type { Dataset, DescriptorDef, SourceRecord, WorldTable } from './types';

export type Shares = Map<string, number>;

/** Variable id of a reference dim (`ref:biome` -> `biome`), or null for other dims. */
export function refVar(key: DimKey | null | undefined): string | null {
  return key?.startsWith(REF) ? key.slice(REF.length) : null;
}

/** Joint key of one bin per variable. */
export const joinKey = (parts: string[]) => parts.join(' | ');

const cache = new WeakMap<WorldTable, Map<string, Shares>>();

/** World share of each bin (or bin pair) among points that have all the variables. */
export function worldShares(world: WorldTable, vars: string[]): Shares {
  let byKey = cache.get(world);
  if (!byKey) cache.set(world, (byKey = new Map()));
  const ck = vars.join('×');
  const hit = byKey.get(ck);
  if (hit) return hit;
  const defs = vars.map((v) => world.variables.find((x) => x.id === v));
  const codes = vars.map((v) => world.codes[v]);
  const out: Shares = new Map();
  if (defs.some((d) => !d) || codes.some((c) => !c)) return out;
  let total = 0;
  for (let i = 0; i < world.points; i++) {
    let ok = true;
    const parts: string[] = [];
    for (let j = 0; j < vars.length; j++) {
      const c = codes[j][i];
      if (c < 0) {
        ok = false;
        break;
      }
      parts.push(defs[j]!.order[c]);
    }
    if (!ok) continue;
    const k = joinKey(parts);
    out.set(k, (out.get(k) ?? 0) + 1);
    total++;
  }
  for (const [k, v] of out) out.set(k, v / total);
  byKey.set(ck, out);
  return out;
}

/** Number of world points that have all the variables. */
export function worldCount(world: WorldTable, vars: string[]): number {
  let n = 0;
  for (let i = 0; i < world.points; i++) if (vars.every((v) => (world.codes[v]?.[i] ?? -1) >= 0)) n++;
  return n;
}

/** Our share of each bin (or bin pair), weighted; Datasets without all the variables are left out. */
export function ourShares(datasets: Iterable<Dataset>, vars: string[], weight: (d: Dataset) => number): { shares: Shares; n: number } {
  const out: Shares = new Map();
  let total = 0;
  let n = 0;
  for (const d of datasets) {
    const bins = d.reference?.bins;
    if (!bins) continue;
    const parts = vars.map((v) => bins[v]);
    if (parts.some((p) => p === undefined)) continue;
    const w = weight(d);
    const k = joinKey(parts);
    out.set(k, (out.get(k) ?? 0) + w);
    total += w;
    n++;
  }
  if (total > 0) for (const [k, v] of out) out.set(k, v / total);
  return { shares: out, n };
}

/** Jensen–Shannon divergence in bits: 0 = same distribution, 1 = no overlap. */
export function jsd(p: Shares, q: Shares): number | null {
  if (!p.size || !q.size) return null;
  const keys = new Set([...p.keys(), ...q.keys()]);
  let s = 0;
  for (const k of keys) {
    const a = p.get(k) ?? 0;
    const b = q.get(k) ?? 0;
    const m = (a + b) / 2;
    if (a > 0) s += (a * Math.log2(a / m)) / 2;
    if (b > 0) s += (b * Math.log2(b / m)) / 2;
  }
  return s;
}

/** "×0.25" style ratio of ours to world; "none" when we have nothing there. */
export function fmtRatio(ours: number, world: number): string {
  if (!world) return '–';
  if (!ours) return 'none';
  const r = ours / world;
  return `×${r >= 10 ? r.toFixed(0) : r >= 1 ? r.toFixed(1) : r.toPrecision(1)}`;
}

/**
 * The reference maps a View rests on, from its settings: reference dims (`ref:*`, and the
 * location check), reference descriptors, and for world comparisons what the world sample
 * itself rests on. Empty for Views that use none.
 */
export function viewSources(spec: ChartSpec, world: WorldTable | null, descriptors: DescriptorDef[]): SourceRecord[] {
  const out = new Map<string, SourceRecord>();
  const fromWorld = (key: string) => {
    const rec = world?.sources?.[key];
    if (rec) out.set(key, rec);
  };
  const dims = Object.entries(spec)
    .filter(([k, v]) => typeof v === 'string' && ['rows', 'cols', 'color', 'facet', 'baseline', 'variable'].includes(k))
    .map(([, v]) => v as string);
  for (const d of dims) {
    const v = refVar(d);
    if (v) {
      const src = world?.variables.find((x) => x.id === v)?.source;
      if (src) fromWorld(src);
    }
    if (d === 'location_check') fromWorld('eth');
  }
  for (const key of ['descriptor', 'x', 'y'] as const) {
    const id = (spec as Record<string, unknown>)[key];
    const desc = typeof id === 'string' ? descriptors.find((x) => x.id === id) : undefined;
    for (const [k, rec] of Object.entries(desc?.source_records ?? {})) out.set(k, rec);
  }
  if (spec.kind === 'coverage') fromWorld('alphaearth');
  if (spec.kind === 'world' || spec.kind === 'gaps' || spec.kind === 'coverage') for (const k of world?.forest_sources ?? []) fromWorld(k);
  if (out.size) fromWorld('earthengine');
  return [...out.values()];
}
