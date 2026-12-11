// Selections: up to three, each a chain of steps combined with AND. A step is a
// rule, not a list of ids, so it means the same on a newer snapshot; only
// hand-picked Datasets are stored as ids.

import { gapOf, partOf, GAP_PARTS, type GapPart } from './agreement';
import { getDim, inCategory, labelOf, type DimKey } from './dims';
import { fmtValue } from './format';
import { methodCombo, PLATFORM_LABEL } from './meaning';
import type { Dataset, DescriptorDef } from './types';

export type LocationFilter = 'all' | 'located' | 'verified';
export type MethodFilter = 'any' | 'has_segmentanytree' | 'has_forestmamba' | 'has_raycloudtools' | 'both' | 'none';

export type Rule =
  | { type: 'filter'; platforms: string[]; location: LocationFilter; methods: MethodFilter }
  | { type: 'cats'; dim: DimKey; values: string[] }
  | { type: 'cells'; rows: DimKey; cols: DimKey; cells: [string, string][] }
  /**
   * Value ranges of a descriptor. A range with a third item keeps only Datasets in that
   * category of `dim`: a coloured part of a histogram column.
   */
  | { type: 'range'; descriptor: string; ranges: Range[]; dim?: DimKey }
  /** lon/lat boxes: [west, south, east, north]. */
  | { type: 'box'; boxes: [number, number, number, number][] }
  | { type: 'ids'; ids: number[] }
  /**
   * Parts of an Agreement chart: Datasets whose A ÷ B (`ratio`) or A − B falls below, inside or
   * above [lo, hi], the 95% range of all Datasets frozen when picked (so a selection never moves
   * its own bounds).
   */
  | { type: 'gap'; a: string; b: string; ratio: boolean; lo: number; hi: number; parts: GapPart[] };

export type Range = [number, number] | [number, number, string];

export interface Step {
  id: string;
  rule: Rule;
  /** The View the step was made in (its key), so a later click there replaces or widens it. */
  view?: string;
  /** The View's title, shown with the step. */
  source?: string;
  paused?: boolean;
}

export type SelectionId = 'A' | 'B' | 'C';
export const SELECTION_IDS: SelectionId[] = ['A', 'B', 'C'];
/** Kept apart from the platform colours. */
export const SELECTION_COLOR: Record<SelectionId, string> = { A: '#D7191C', B: '#3A0CA3', C: '#8C510A' };

export interface Selection {
  id: SelectionId;
  /** The first step is always the filters. */
  steps: Step[];
  paused?: boolean;
}

export const EMPTY_FILTER: Rule = { type: 'filter', platforms: [], location: 'all', methods: 'any' };

export function newSelection(id: SelectionId): Selection {
  return { id, steps: [{ id: 'filter', rule: EMPTY_FILTER }] };
}

export function matches(rule: Rule, d: Dataset): boolean {
  switch (rule.type) {
    case 'filter': {
      if (rule.platforms.length && !rule.platforms.includes(d.platform)) return false;
      if (rule.location === 'verified' && d.location_tier !== 'crs_verified_core') return false;
      if (rule.location === 'located' && d.location_tier === 'no_location') return false;
      const combo = methodCombo(d.methods);
      if (rule.methods === 'both' && combo !== 'both') return false;
      if (rule.methods === 'none' && combo !== 'none') return false;
      if (rule.methods === 'has_segmentanytree' && !d.methods.includes('segmentanytree')) return false;
      if (rule.methods === 'has_forestmamba' && !d.methods.includes('forestmamba')) return false;
      if (rule.methods === 'has_raycloudtools' && !d.methods.includes('raycloudtools')) return false;
      return true;
    }
    case 'cats': {
      return rule.values.some((v) => inCategory(rule.dim, v, d));
    }
    case 'cells': {
      return rule.cells.some(([r, c]) => inCategory(rule.rows, r, d) && inCategory(rule.cols, c, d));
    }
    case 'range': {
      const v = d.values[rule.descriptor];
      return v != null && rule.ranges.some(([lo, hi, cat]) => v >= lo && v <= hi && (cat === undefined || (!!rule.dim && inCategory(rule.dim, cat, d))));
    }
    case 'box': {
      if (d.lon == null || d.lat == null) return false;
      return rule.boxes.some(([w, s, e, n]) => d.lon! >= w && d.lon! <= e && d.lat! >= s && d.lat! <= n);
    }
    case 'ids':
      return rule.ids.includes(d.id);
    case 'gap': {
      const g = gapOf(d, rule.a, rule.b, rule.ratio);
      return g !== null && rule.parts.includes(partOf(g, rule.lo, rule.hi));
    }
  }
}

export interface Evaluated {
  selection: Selection;
  color: string;
  members: Set<number>;
  /** Datasets left after each step, in order (paused steps keep the count). */
  funnel: number[];
}

export function evaluate(sel: Selection, all: Dataset[]): Evaluated {
  // Neither filtered nor picked yet: it holds nothing, rather than the whole Catalog.
  if (sel.steps.every((st) => st.paused || isEmptyFilter(st.rule)))
    return { selection: sel, color: SELECTION_COLOR[sel.id], members: new Set(), funnel: sel.steps.map(() => 0) };
  let current = all;
  const funnel: number[] = [];
  for (const step of sel.steps) {
    if (!step.paused) {
      const rule = step.rule;
      const idSet = rule.type === 'ids' ? new Set(rule.ids) : null;
      current = current.filter((d) => (idSet ? idSet.has(d.id) : matches(rule, d)));
    }
    funnel.push(current.length);
  }
  return { selection: sel, color: SELECTION_COLOR[sel.id], members: new Set(current.map((d) => d.id)), funnel };
}

/** Is the filter step doing anything? */
export function isEmptyFilter(rule: Rule): boolean {
  return rule.type === 'filter' && !rule.platforms.length && rule.location === 'all' && rule.methods === 'any';
}

const LOCATION_TEXT: Record<LocationFilter, string> = {
  all: '',
  located: 'located',
  verified: 'verified location',
};
const METHOD_TEXT: Record<MethodFilter, string> = {
  any: '',
  has_segmentanytree: 'has SegmentAnyTree',
  has_forestmamba: 'has ForestMamba',
  has_raycloudtools: 'has RayCloudTools',
  both: 'both Methods',
  none: 'no Method output',
};

/** One line saying what a step keeps. */
export function describe(rule: Rule, descriptors: DescriptorDef[]): string {
  switch (rule.type) {
    case 'filter': {
      const parts = [
        rule.platforms.length ? rule.platforms.map((p) => p).join(' or ') : '',
        LOCATION_TEXT[rule.location],
        METHOD_TEXT[rule.methods],
      ].filter(Boolean);
      return parts.length ? parts.join(' · ') : 'All Datasets';
    }
    case 'cats': {
      const dim = getDim(rule.dim);
      return `${dim.label}: ${list(rule.values.map((v) => labelOf(dim, v)))}`;
    }
    case 'cells': {
      const r = getDim(rule.rows);
      const c = getDim(rule.cols);
      return list(rule.cells.map(([a, b]) => `${shortLabel(r.key, a)} · ${shortLabel(c.key, b)}`));
    }
    case 'range': {
      const desc = descriptors.find((x) => x.id === rule.descriptor);
      const label = desc?.label ?? rule.descriptor;
      const of = (cat?: string) => (cat !== undefined && rule.dim ? ` · ${shortLabel(rule.dim, cat)}` : '');
      return `${label}: ${list(rule.ranges.map(([lo, hi, cat]) => `${lo === hi ? fmtValue(hi, desc?.unit) : `${fmtValue(lo)}–${fmtValue(hi, desc?.unit)}`}${of(cat)}`))}`;
    }
    case 'box':
      return rule.boxes.length === 1 ? `Map area ${boxText(rule.boxes[0])}` : `${rule.boxes.length} map areas`;
    case 'ids':
      return rule.ids.length <= 3 ? `Picked: ${rule.ids.map((i) => `#${i}`).join(', ')}` : `${rule.ids.length} picked Datasets`;
    case 'gap': {
      const da = descriptors.find((x) => x.id === rule.a);
      const db = descriptors.find((x) => x.id === rule.b);
      return `${da?.label ?? rule.a} ${rule.ratio ? '÷' : '−'} ${db?.label ?? rule.b}: ${gapText(rule.parts, rule.lo, rule.hi, rule.ratio, da?.unit ?? '')}`;
    }
  }
}

/** "below 0.48×", "0.48×–1.50×", "below 0.48× or above 1.50×": parts of a 95% range in words. */
export function gapText(parts: GapPart[], lo: number, hi: number, ratio: boolean, unit: string): string {
  const f = (v: number) => (ratio ? `${fmtValue(v)}×` : `${v > 0 ? '+' : ''}${fmtValue(v, unit)}`);
  const words: Record<GapPart, string> = { below: `below ${f(lo)}`, within: `${f(lo)} to ${f(hi)}`, above: `above ${f(hi)}` };
  if (GAP_PARTS.every((p) => parts.includes(p))) return 'any';
  return GAP_PARTS.filter((p) => parts.includes(p)).map((p) => words[p]).join(' or ');
}

const sameGap = (a: Rule & { type: 'gap' }, b: Rule & { type: 'gap' }) => a.a === b.a && a.b === b.b && a.ratio === b.ratio && a.lo === b.lo && a.hi === b.hi;

function shortLabel(dim: DimKey, v: string): string {
  if (dim === 'platform') return PLATFORM_LABEL[v]?.split(' ')[0] ?? v;
  return labelOf(getDim(dim), v);
}

function list(items: string[]): string {
  return items.length <= 3 ? items.join(' or ') : `${items.slice(0, 2).join(', ')} and ${items.length - 2} more`;
}

function boxText([w, s, e, n]: [number, number, number, number]): string {
  const ns = (v: number) => `${Math.abs(v).toFixed(0)}°${v >= 0 ? 'N' : 'S'}`;
  const ew = (v: number) => `${Math.abs(v).toFixed(0)}°${v >= 0 ? 'E' : 'W'}`;
  return `${ns(s)}–${ns(n)}, ${ew(w)}–${ew(e)}`;
}

/**
 * Combine a new pick with a step made in the same View: `widen` (shift-click) joins
 * them with OR; otherwise the new pick replaces the old.
 */
export function widen(old: Rule, pick: Rule): Rule {
  if (old.type !== pick.type) return pick;
  switch (pick.type) {
    case 'cats':
      return old.type === 'cats' && old.dim === pick.dim ? { ...pick, values: union(old.values, pick.values) } : pick;
    case 'cells':
      return old.type === 'cells' && old.rows === pick.rows && old.cols === pick.cols
        ? { ...pick, cells: uniqueCells([...old.cells, ...pick.cells]) }
        : pick;
    case 'range':
      return old.type === 'range' && old.descriptor === pick.descriptor && sameDim(old, pick)
        ? { ...pick, dim: pick.dim ?? old.dim, ranges: [...old.ranges, ...pick.ranges] }
        : pick;
    case 'box':
      return old.type === 'box' ? { ...pick, boxes: [...old.boxes, ...pick.boxes] } : pick;
    case 'ids':
      return old.type === 'ids' ? { ...pick, ids: union(old.ids, pick.ids) } : pick;
    case 'gap':
      return old.type === 'gap' && sameGap(old, pick) ? { ...pick, parts: GAP_PARTS.filter((p) => old.parts.includes(p) || pick.parts.includes(p)) } : pick;
    default:
      return pick;
  }
}

/** Coloured parts of two range picks must be of one colour dimension to be joined. */
function sameDim(a: { ranges: Range[]; dim?: DimKey }, b: { ranges: Range[]; dim?: DimKey }): boolean {
  const coloured = (r: { ranges: Range[] }) => r.ranges.some((x) => x[2] !== undefined);
  return !coloured(a) || !coloured(b) || a.dim === b.dim;
}

function union<T>(a: T[], b: T[]): T[] {
  return [...new Set([...a, ...b])];
}

function uniqueCells(cells: [string, string][]): [string, string][] {
  const seen = new Set<string>();
  return cells.filter(([a, b]) => {
    const k = `${a}|${b}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * A click on something already picked in this View takes it out again; otherwise the
 * click replaces the View's pick, or with shift (`widen`) adds to it. Null: nothing is
 * left, so the step goes.
 */
export function toggle(old: Rule | undefined, pick: Rule, widenIt: boolean): Rule | null {
  if (!old) return pick;
  const left = without(old, pick);
  if (left !== undefined) return left;
  return widenIt ? widen(old, pick) : pick;
}

/** Does a View's step already hold all of this pick, so a ⌘-click would take it out? */
export function holds(old: Rule | undefined, pick: Rule): boolean {
  return !!old && without(old, pick) !== undefined;
}

/** `old` minus `pick` when `old` already holds all of `pick`; undefined when it does not. */
function without(old: Rule, pick: Rule): Rule | null | undefined {
  const rest = <T,>(items: T[], gone: T[], key: (t: T) => string) => {
    const g = new Set(gone.map(key));
    if (![...g].every((k) => items.some((t) => key(t) === k))) return undefined;
    return items.filter((t) => !g.has(key(t)));
  };
  const done = <T,>(items: T[] | undefined, make: (items: T[]) => Rule) => (items === undefined ? undefined : items.length ? make(items) : null);
  if (old.type === 'cats' && pick.type === 'cats' && old.dim === pick.dim)
    return done(rest(old.values, pick.values, String), (values) => ({ ...old, values }));
  if (old.type === 'cells' && pick.type === 'cells' && old.rows === pick.rows && old.cols === pick.cols)
    return done(rest(old.cells, pick.cells, (c) => c.join('|')), (cells) => ({ ...old, cells }));
  if (old.type === 'ids' && pick.type === 'ids') return done(rest(old.ids, pick.ids, String), (ids) => ({ ...old, ids }));
  if (old.type === 'gap' && pick.type === 'gap' && sameGap(old, pick)) return done(rest(old.parts, pick.parts, String), (parts) => ({ ...old, parts }));
  if (old.type === 'range' && pick.type === 'range' && old.descriptor === pick.descriptor && sameDim(old, pick)) {
    // A click inside a picked range (of the same colour, for a coloured part) takes that whole range out.
    const inside = (r: Range) => pick.ranges.every(([lo, hi, cat]) => lo >= r[0] && hi <= r[1] && (r[2] === undefined || r[2] === cat));
    const hit = old.ranges.filter(inside);
    if (!hit.length) return undefined;
    return done(old.ranges.filter((r) => !hit.includes(r)), (ranges) => ({ ...old, ranges }));
  }
  if (old.type === 'box' && pick.type === 'box') {
    const inside = (b: [number, number, number, number]) => pick.boxes.every(([w, s, e, n]) => w >= b[0] && s >= b[1] && e <= b[2] && n <= b[3]);
    const hit = old.boxes.filter(inside);
    if (!hit.length) return undefined;
    return done(old.boxes.filter((b) => !hit.includes(b)), (boxes) => ({ ...old, boxes }));
  }
  return undefined;
}

/**
 * Dataset ids in pasted text: any separators (commas, spaces, lines, a spreadsheet column),
 * and 3dtrees.earth links such as …/datasets/123. Order kept, repeats dropped.
 */
export function parseIds(text: string): number[] {
  const ids = (text.replace(/3dtrees/gi, '').match(/\d+/g) ?? []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
  return [...new Set(ids)];
}
