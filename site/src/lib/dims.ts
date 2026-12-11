// Categories a chart can split Datasets by: every metadata field, the live-catalogue
// fields (biome, country, ...), and every descriptor cut into value bins. One place, so
// every chart, control, selection rule and notebook names and orders them the same way.

import type { Dataset, DescriptorDef, WorldTable } from './types';
import {
  LOCATION_LABEL,
  METHOD_COMBO_COLOR,
  METHOD_COMBO_LABEL,
  METHOD_COMBO_SHORT,
  METHOD_SHORT,
  METHOD_COMBOS,
  METHOD_COLOR,
  METHOD_LABEL,
  METHODS,
  legacyComboMatches,
  methodCombo,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
} from './meaning';
import { fmtValue } from './format';

/** A category key: a fixed name, or `bin:<descriptor>` for value bins. */
export type DimKey = string;

export interface Dim {
  key: DimKey;
  label: string;
  /** Group in the pickers. */
  group: string;
  /** Categories of one Dataset: usually one, several for lists, none when unknown. */
  of: (d: Dataset) => string[];
  /** What a missing value means, for the coverage line. */
  missing: string;
  order?: string[];
  labels?: Record<string, string>;
  /** Short labels for narrow places (table column headers), the full label in the tooltip. */
  short?: Record<string, string>;
  colors?: Record<string, string>;
  /** Ordered values (bins): colour with a sequential palette. */
  sequential?: boolean;
  /** Many categories: charts keep the largest. */
  many?: boolean;
  /** One line on what it is. */
  help?: string;
  /** Other words the pickers' search should match, e.g. "cluster" for k-means types. */
  keywords?: string;
}

const AUDIT_COLOR: Record<string, string> = { A: '#009E73', C: '#E69F00', none: '#cbd5e1' };
const LOCATION_COLOR: Record<string, string> = {
  crs_verified_core: '#0072B2',
  location_only: '#56B4E9',
  no_location: '#cbd5e1',
};
const regionName = (() => {
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    return (c: string) => dn.of(c) ?? c;
  } catch {
    return (c: string) => c;
  }
})();

const one = (v: string | null | undefined): string[] => (v === null || v === undefined || v === '' ? [] : [v]);
const many = (v: string[] | undefined | null): string[] => v ?? [];

type Base = Omit<Dim, 'key'>;

/** Distance within which two Datasets count as the same place for `revisit`. */
export const REVISIT_M = 100;
/** Dataset id -> revisit category; filled when a snapshot loads. */
const REVISIT = new Map<number, string>();


const BASE: Record<string, Base> = {
  // Acquisition
  platform: {
    label: 'Platform',
    group: 'Acquisition',
    of: (d) => [d.platform],
    missing: 'without a platform',
    order: ['TLS', 'ULS', 'MLS', 'unknown'],
    labels: PLATFORM_LABEL,
    colors: PLATFORM_COLOR,
  },
  year: {
    label: 'Acquisition year',
    group: 'Acquisition',
    of: (d) => (d.values.acquisition_year != null ? [String(d.values.acquisition_year)] : []),
    missing: 'without an acquisition date',
    sequential: true,
  },
  sensor: { label: 'Sensor', group: 'Acquisition', of: (d) => one(d.sensor), missing: 'without a sensor', many: true },
  scan_pattern: { label: 'Scan pattern', group: 'Acquisition', of: (d) => one(d.scan_pattern), missing: 'without a scan pattern', many: true },
  preprocessing: {
    label: 'Preprocessing',
    group: 'Acquisition',
    of: (d) => many(d.preprocessing),
    missing: 'without recorded preprocessing',
  },

  // Place
  biome: { label: 'Biome', group: 'Place', of: (d) => one(d.biome), missing: 'without a biome (no location, or not in the live catalogue)', help: 'WWF biome of the location, from the 3Dtrees catalogue.' },
  ecoregion: { label: 'Ecoregion', group: 'Place', of: (d) => one(d.ecoregion), missing: 'without an ecoregion', many: true, help: 'WWF/RESOLVE ecoregion of the location.' },
  country: {
    label: 'Country',
    group: 'Place',
    of: (d) => one(d.country),
    missing: 'without a country',
    many: true,
    labels: new Proxy({}, { get: (_t, k: string) => regionName(k) }) as Record<string, string>,
  },
  admin_1: { label: 'Region (state, province)', group: 'Place', of: (d) => one(d.admin_1), missing: 'without a region', many: true },
  location_tier: {
    label: 'Location quality',
    group: 'Place',
    of: (d) => [d.location_tier],
    missing: 'without a location tier',
    order: ['crs_verified_core', 'location_only', 'no_location'],
    labels: LOCATION_LABEL,
    colors: LOCATION_COLOR,
  },
  location_source: { label: 'Location source', group: 'Place', of: (d) => one(d.location_source), missing: 'without a location source' },
  coordinate_accuracy: {
    label: 'Coordinate accuracy',
    group: 'Place',
    of: (d) => one(d.coordinate_accuracy),
    missing: 'without a stated accuracy',
    order: ['<1m', '<10m', '>10m', 'local'],
  },
  crs_validation: { label: 'CRS check', group: 'Place', of: (d) => one(d.crs_validation), missing: 'without a CRS check' },

  // Catalogue
  collection: { label: 'Collection', group: 'Catalogue', of: (d) => one(d.collection), missing: 'in no collection', many: true },
  authors: { label: 'Authors', group: 'Catalogue', of: (d) => one(d.authors), missing: 'without authors', many: true },
  funders: { label: 'Funder', group: 'Catalogue', of: (d) => many(d.funders), missing: 'without a recorded funder', many: true },
  license: { label: 'Licence', group: 'Catalogue', of: (d) => one(d.license), missing: 'without a licence' },
  research_grade: {
    label: 'Research grade',
    group: 'Catalogue',
    of: (d) => [d.research_grade ? 'yes' : 'no'],
    missing: 'unknown',
    order: ['yes', 'no'],
    labels: { yes: 'Research grade', no: 'Not research grade' },
    colors: { yes: '#009E73', no: '#cbd5e1' },
  },
  product_types: { label: 'Products', group: 'Catalogue', of: (d) => many(d.product_types), missing: 'without products' },
  deliveries: { label: 'Deliveries', group: 'Catalogue', of: (d) => many(d.deliveries), missing: 'without deliveries' },
  package: { label: 'geos package', group: 'Catalogue', of: (d) => [d.package], missing: 'unknown' },

  // Methods and quality
  methods: {
    label: 'Method outputs',
    group: 'Methods and audit',
    of: (d) => [methodCombo(d.methods)],
    missing: 'unknown',
    order: METHOD_COMBOS,
    labels: METHOD_COMBO_LABEL,
    short: METHOD_COMBO_SHORT,
    colors: METHOD_COMBO_COLOR,
    help: 'Which combination of Methods made tree instances for the Dataset.',
  },
  method: {
    label: 'Method',
    group: 'Methods and audit',
    of: (d) => METHODS.filter((m) => d.methods.includes(m)),
    missing: 'without Method output',
    order: [...METHODS],
    labels: METHOD_LABEL,
    short: METHOD_SHORT,
    colors: METHOD_COLOR,
    help: 'Each Method that made tree instances; a Dataset with several Methods counts once for each.',
  },
  audit_grade: {
    label: 'Audit grade',
    group: 'Methods and audit',
    of: (d) => [d.audit_grade ?? 'none'],
    missing: 'unknown',
    order: ['A', 'C', 'none'],
    labels: { A: 'Grade A', C: 'Grade C', none: 'Not audited' },
    colors: AUDIT_COLOR,
  },
  location_check: {
    label: 'Location check (LiDAR vs map height)',
    group: 'World references',
    of: (d) => one(d.reference?.location_check),
    missing: 'not checked (no location, or no canopy height)',
    order: ['ok', 'suspect'],
    labels: { ok: 'Heights agree', suspect: 'Heights disagree' },
    colors: { ok: '#009E73', suspect: '#D55E00' },
    help: 'LiDAR canopy height p95 vs the ETH canopy height map at the same place. They disagree when they differ by more than 10 m and a factor 2: the location may be wrong, or the scan has stray points.',
  },
  revisit: {
    label: 'Scanned again',
    group: 'Place',
    of: (d) => one(REVISIT.get(d.id)),
    missing: 'without a verified location',
    order: ['both', 'years', 'platforms', 'neighbours', 'alone'],
    labels: {
      both: 'Other years and platforms',
      years: 'Other years',
      platforms: 'Other platforms',
      neighbours: 'Only same year and platform',
      alone: 'No other Dataset there',
    },
    colors: { both: '#CC79A7', years: '#0072B2', platforms: '#E69F00', neighbours: '#94a3b8', alone: '#e2e8f0' },
    help: `Other Datasets within ${REVISIT_M} m (verified locations only): scanned in another year (a time series), from another platform (a paired scan), or neither.`,
    keywords: 'repeat revisit time series change paired same plot',
  },
  tag: {
    label: 'Audit tag',
    group: 'Methods and audit',
    of: (d) => d.tags.filter((t) => !t.startsWith('isq_')),
    missing: 'without audit tags',
    many: true,
  },
};

export const DIMS: Record<string, Dim> = Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, { key: k, ...v }]));

// ---- descriptor bins ----

const SEQUENTIAL = ['#fde725', '#7ad151', '#22a884', '#2a788e', '#414487', '#440154'];
const BIN_COUNT = 5;

/** Round to two significant digits, for readable bin edges. */
function nice(v: number): number {
  return v ? Number(v.toPrecision(2)) : 0;
}

export function binKey(lo: number, hi: number): string {
  return `${lo}|${hi}`;
}

export function parseBin(key: string): [number, number] | null {
  const [a, b] = key.split('|').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
}

function makeBinDim(desc: DescriptorDef, all: Dataset[]): Dim | null {
  const vals = all.map((d) => d.values[desc.id]).filter((v): v is number => v != null && Number.isFinite(v)).sort((a, b) => a - b);
  if (vals.length < 10) return null;
  const q = (f: number) => vals[Math.min(vals.length - 1, Math.floor(f * (vals.length - 1)))];
  const edges = [...new Set([vals[0], ...Array.from({ length: BIN_COUNT - 1 }, (_, i) => nice(q((i + 1) / BIN_COUNT))), vals[vals.length - 1]])].sort((a, b) => a - b);
  if (edges.length < 2) return null;
  const keys = edges.slice(0, -1).map((lo, i) => binKey(lo, edges[i + 1]));
  const unit = desc.unit;
  return {
    key: `bin:${desc.id}`,
    label: `${desc.label} (bins)`,
    group: 'Descriptor bins',
    of: (d) => {
      const v = d.values[desc.id];
      if (v == null || !Number.isFinite(v)) return [];
      for (let i = 0; i < keys.length; i++) if (v < edges[i + 1] || i === keys.length - 1) return [keys[i]];
      return [];
    },
    missing: `without ${desc.label.toLowerCase()}`,
    order: keys,
    labels: Object.fromEntries(keys.map((k, i) => [k, `${fmtValue(edges[i])}–${fmtValue(edges[i + 1], unit)}`])),
    colors: Object.fromEntries(keys.map((k, i) => [k, SEQUENTIAL[Math.round((i * (SEQUENTIAL.length - 1)) / Math.max(1, keys.length - 1))]])),
    sequential: true,
    help: `${desc.label} in ${keys.length} bins of about equal size.`,
  };
}

let BINS: Record<string, Dim> = {};
let BIN_ORDER: string[] = [];

/** Prefix of dims read from world reference maps: `ref:<variable>`. */
export const REF = 'ref:';

function makeRefDims(world: WorldTable | null | undefined) {
  if (!world) return;
  for (const v of world.variables) {
    const key = `${REF}${v.id}`;
    const n = v.order.length;
    BINS[key] = {
      key,
      label: `${v.label} (map)`,
      group: 'World references',
      of: (d) => one(d.reference?.bins?.[v.id]),
      missing: 'without map values (no location, or not sampled)',
      order: v.order,
      labels: v.unit ? Object.fromEntries(v.order.map((k) => [k, `${k} ${v.unit}`])) : undefined,
      colors: v.numeric ? Object.fromEntries(v.order.map((k, i) => [k, SEQUENTIAL[Math.round((i * (SEQUENTIAL.length - 1)) / Math.max(1, n - 1))]])) : undefined,
      sequential: v.numeric,
      many: !v.numeric && n > 12,
      // AlphaEarth forest types are k-means clusters, and people look for them by that name.
      keywords: v.id.startsWith('alphaearth') ? 'cluster clusters k-means' : undefined,
      help: `${v.label} from ${v.reference}, read at each Dataset's footprint.${(() => {
        const src = v.source ? world.sources?.[v.source] : undefined;
        return src ? ` Source: ${src.citation}${src.doi ? ` doi:${src.doi}` : ''} (${src.licence}).` : '';
      })()}`,
    };
    BIN_ORDER.push(key);
  }
}

/** Other Datasets at the same place (verified locations only): other years, other platforms. */
function computeRevisits(all: Dataset[]) {
  REVISIT.clear();
  const pts = all
    .filter((d) => d.location_tier === 'crs_verified_core' && d.lat != null && d.lon != null)
    .map((d) => ({ d, lat: (d.lat! * Math.PI) / 180, lon: (d.lon! * Math.PI) / 180 }))
    .sort((a, b) => a.lat - b.lat);
  const dLat = REVISIT_M / 6371000;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    let near = false;
    let years = false;
    let platforms = false;
    for (const step of [-1, 1]) {
      for (let j = i + step; j >= 0 && j < pts.length && Math.abs(pts[j].lat - a.lat) < dLat; j += step) {
        const b = pts[j];
        const dx = (b.lon - a.lon) * Math.cos((a.lat + b.lat) / 2);
        if (Math.hypot(dx, b.lat - a.lat) >= dLat) continue;
        near = true;
        const ya = a.d.values.acquisition_year;
        const yb = b.d.values.acquisition_year;
        if (ya != null && yb != null && ya !== yb) years = true;
        if (a.d.platform !== b.d.platform && a.d.platform !== 'unknown' && b.d.platform !== 'unknown') platforms = true;
      }
    }
    REVISIT.set(a.d.id, years && platforms ? 'both' : years ? 'years' : platforms ? 'platforms' : near ? 'neighbours' : 'alone');
  }
}

/**
 * Many Datasets carry a collection id but no collection name (the name is on some of the
 * collection's Datasets, or none). Without this they fall out of every per-collection chart.
 */
function fillCollections(all: Dataset[]) {
  const names = new Map<number, string>();
  for (const d of all) if (d.collection && d.collection_id != null) names.set(d.collection_id, d.collection);
  for (const d of all) {
    if (d.collection || d.collection_id == null) continue;
    let name = names.get(d.collection_id);
    if (!name) {
      const first = (d.authors ?? '').split(',')[0].trim().split(/\s+/).pop();
      const more = (d.authors ?? '').includes(',') ? ' et al.' : '';
      name = `Collection ${d.collection_id}${first ? ` (${first}${more})` : ''}`;
      names.set(d.collection_id, name);
    }
    d.collection = name;
  }
}

/** Build the descriptor bins and reference dims for a snapshot. Called when a snapshot loads. */
export function setupDims(all: Dataset[], descriptors: DescriptorDef[], world?: WorldTable | null) {
  fillCollections(all);
  computeRevisits(all);
  BINS = {};
  BIN_ORDER = [];
  makeRefDims(world);
  for (const desc of descriptors) {
    if (desc.id === 'acquisition_year') continue;
    const dim = makeBinDim(desc, all);
    if (dim) {
      BINS[dim.key] = dim;
      BIN_ORDER.push(dim.key);
    }
  }
}

/** A dim by key. Unknown keys (a bin of a descriptor this snapshot lacks) get an empty dim. */
export function getDim(key: DimKey): Dim {
  return DIMS[key] ?? BINS[key] ?? { key, label: key.replace(/^bin:/, '') + (key.startsWith('bin:') ? ' (bins)' : ''), group: 'Other', of: () => [], missing: 'not in this snapshot' };
}

export function dimKeys(): DimKey[] {
  return [...Object.keys(DIMS), ...BIN_ORDER];
}

/** Keys grouped for pickers. */
export function dimGroups(): { group: string; keys: DimKey[] }[] {
  const out: { group: string; keys: DimKey[] }[] = [];
  for (const k of dimKeys()) {
    const g = getDim(k).group;
    const slot = out.find((x) => x.group === g);
    if (slot) slot.keys.push(k);
    else out.push({ group: g, keys: [k] });
  }
  return out;
}

/** Does a Dataset fall in a category? Bins also hold on snapshots whose edges differ. */
export function inCategory(key: DimKey, value: string, d: Dataset): boolean {
  const dim = getDim(key);
  if (key.startsWith('bin:')) {
    if (dim.order?.includes(value)) return dim.of(d).includes(value);
    const r = parseBin(value);
    const v = d.values[key.slice(4)];
    return !!r && v != null && v >= r[0] && v <= r[1];
  }
  if (key === 'methods') {
    const legacy = legacyComboMatches(value, d.methods);
    if (legacy !== null) return legacy;
  }
  return dim.of(d).includes(value);
}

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

const FALLBACK = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#882255', '#44AA99', '#999933', '#AA4499', '#999999'];

export function colorOf(dim: Dim, key: string, index: number): string {
  return dim.colors?.[key] ?? FALLBACK[index % FALLBACK.length];
}

export function labelOf(dim: Dim, key: string): string {
  return dim.labels?.[key] ?? key.replaceAll('_', ' ');
}
