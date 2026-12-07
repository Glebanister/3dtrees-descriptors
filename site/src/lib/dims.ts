// Categories a chart can split Datasets by. One place, so every chart, control
// and marimo notebook names and orders them the same way.

import type { Dataset } from './types';
import {
  LOCATION_LABEL,
  METHOD_COMBO_COLOR,
  METHOD_COMBO_LABEL,
  methodCombo,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
} from './meaning';

export type DimKey = 'platform' | 'location_tier' | 'methods' | 'audit_grade' | 'collection' | 'year' | 'tag';

export interface Dim {
  key: DimKey;
  label: string;
  /** Categories of one Dataset: usually one, several for tags, none when unknown. */
  of: (d: Dataset) => string[];
  /** What a missing value means, for the coverage line. */
  missing: string;
  order?: string[];
  labels?: Record<string, string>;
  colors?: Record<string, string>;
  /** Many categories: charts keep the largest. */
  many?: boolean;
}

const AUDIT_COLOR: Record<string, string> = { A: '#009E73', C: '#E69F00', none: '#cbd5e1' };
const LOCATION_COLOR: Record<string, string> = {
  crs_verified_core: '#0072B2',
  location_only: '#56B4E9',
  no_location: '#cbd5e1',
};

export const DIMS: Record<DimKey, Dim> = {
  platform: {
    key: 'platform',
    label: 'Platform',
    of: (d) => [d.platform],
    missing: 'without a platform',
    order: ['TLS', 'ULS', 'MLS', 'unknown'],
    labels: PLATFORM_LABEL,
    colors: PLATFORM_COLOR,
  },
  location_tier: {
    key: 'location_tier',
    label: 'Location',
    of: (d) => [d.location_tier],
    missing: 'without a location tier',
    order: ['crs_verified_core', 'location_only', 'no_location'],
    labels: LOCATION_LABEL,
    colors: LOCATION_COLOR,
  },
  methods: {
    key: 'methods',
    label: 'Method outputs',
    of: (d) => [methodCombo(d.methods)],
    missing: 'unknown',
    order: ['both', 'segmentanytree', 'forestmamba', 'none'],
    labels: METHOD_COMBO_LABEL,
    colors: METHOD_COMBO_COLOR,
  },
  audit_grade: {
    key: 'audit_grade',
    label: 'Audit grade',
    of: (d) => [d.audit_grade ?? 'none'],
    missing: 'unknown',
    order: ['A', 'C', 'none'],
    labels: { A: 'Grade A', C: 'Grade C', none: 'Not audited' },
    colors: AUDIT_COLOR,
  },
  collection: {
    key: 'collection',
    label: 'Collection',
    of: (d) => (d.collection ? [d.collection] : []),
    missing: 'in no collection',
    many: true,
  },
  year: {
    key: 'year',
    label: 'Acquisition year',
    of: (d) => (d.values.acquisition_year != null ? [String(d.values.acquisition_year)] : []),
    missing: 'without an acquisition date',
  },
  tag: {
    key: 'tag',
    label: 'Audit tag',
    of: (d) => d.tags.filter((t) => !t.startsWith('isq_')),
    missing: 'without audit tags',
    many: true,
  },
};

export const DIM_KEYS = Object.keys(DIMS) as DimKey[];

/** Categories in display order: the declared order, else largest first. */
export function categories(dim: Dim, datasets: Dataset[], limit?: number): string[] {
  const counts = new Map<string, number>();
  for (const d of datasets) for (const c of dim.of(d)) counts.set(c, (counts.get(c) ?? 0) + 1);
  let keys: string[];
  if (dim.order) keys = dim.order.filter((k) => counts.has(k)).concat([...counts.keys()].filter((k) => !dim.order!.includes(k)));
  else if (dim.key === 'year') keys = [...counts.keys()].sort();
  else keys = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!);
  return limit ? keys.slice(0, limit) : keys;
}

const FALLBACK = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#999999'];

export function colorOf(dim: Dim, key: string, index: number): string {
  return dim.colors?.[key] ?? FALLBACK[index % FALLBACK.length];
}

export function labelOf(dim: Dim, key: string): string {
  return dim.labels?.[key] ?? key.replaceAll('_', ' ');
}
