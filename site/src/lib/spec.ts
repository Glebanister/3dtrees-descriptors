// A chart is a spec: what to draw from the Datasets in scope. Catalog charts are
// presets; "Dig deeper" opens the same spec with its controls, and marimo
// notebooks are generated from it.

import type { DimKey } from './dims';

export type Measure = 'count' | 'area';

export type ChartSpec =
  | { kind: 'matrix'; rows: DimKey; cols: DimKey; measure: Measure }
  | { kind: 'bars'; rows: DimKey; color: DimKey | null; measure: Measure; normalize: boolean; top: number }
  | { kind: 'histogram'; descriptor: string; color: DimKey | null; facet: DimKey | null; log: boolean; bins: number }
  | { kind: 'map'; color: DimKey }
  | { kind: 'outliers'; descriptor: string | null; baseline: DimKey | null; threshold: number; limit: number; scope?: 'sets' | 'all' };

export type ChartKind = ChartSpec['kind'];

export interface Preset {
  id: string;
  /** Short name for the examples list. */
  short: string;
  /** The question it answers. */
  title: string;
  /** Hand-written how-to-read; only shown while the settings are the example's own. */
  howToRead: string;
  example: string;
  /** Things to try with it. */
  try?: string[];
  /** Featured on Home. */
  hot?: boolean;
  spec: ChartSpec;
}

export const PRESETS: Preset[] = [
  {
    id: 'platform-location',
    short: 'Platform × location quality',
    title: 'Which platforms, and how well located?',
    howToRead: 'Each cell counts Datasets of one platform with one kind of location. Darker = more.',
    example:
      'Read the TLS row: if “Verified” says 700 and “Approximate” 380, most TLS Datasets can be placed on a map reliably, but a third may be kilometres off. Count by area to weigh each Dataset by its footprint: drone (ULS) scans usually cover far more ground per Dataset than TLS.',
    try: ['Does the picture change if you count area instead of Datasets?', 'Select approximate ULS: when were they scanned?'],
    hot: true,
    spec: { kind: 'matrix', rows: 'platform', cols: 'location_tier', measure: 'count' },
  },
  {
    id: 'platform-methods',
    short: 'Platform × Method outputs',
    title: 'Which platforms have Method outputs?',
    howToRead: 'Each cell counts Datasets of one platform with both, one or no Method outputs.',
    example: 'Only Datasets with both Methods can be compared tree by tree. A near-empty MLS “Both” cell means any Method comparison says nothing about mobile scans.',
    spec: { kind: 'matrix', rows: 'platform', cols: 'methods', measure: 'count' },
  },
  {
    id: 'biome-platform',
    short: 'Biome × platform',
    title: 'Which kinds of forest, scanned how?',
    howToRead: 'Each cell counts Datasets of one WWF biome scanned from one platform. Darker = more.',
    example:
      'If “Tropical & Subtropical Moist Broadleaf Forests” has a handful of TLS Datasets and no ULS, the Catalog barely sees rainforest, and never from above. Biomes come from the 3Dtrees catalogue, from each Dataset’s location.',
    try: ['Which biome has the most drone data?', 'Select boreal forest: which countries and years is it?'],
    hot: true,
    spec: { kind: 'matrix', rows: 'biome', cols: 'platform', measure: 'count' },
  },
  {
    id: 'years',
    short: 'Acquisition year',
    title: 'When were they scanned?',
    howToRead: 'Datasets per acquisition year, stacked by platform.',
    example:
      'A tall ULS block in recent years and none before means drone data is new to the Catalog: older forests are seen only from the ground.',
    spec: { kind: 'histogram', descriptor: 'acquisition_year', color: 'platform', facet: null, log: false, bins: 0 },
  },
  {
    id: 'density',
    short: 'Point density per platform',
    title: 'How densely was each platform scanned?',
    howToRead: 'One histogram per platform, on one shared log axis.',
    example:
      'If TLS peaks near 10,000 pts/m² and ULS near 300, a model trained on TLS sees about 30× more detail per square metre than it will on drone data.',
    try: ['Select the densest TLS Datasets: are they single trees or plots?'],
    hot: true,
    spec: { kind: 'histogram', descriptor: 'point_density_m2', color: null, facet: 'platform', log: true, bins: 28 },
  },
  {
    id: 'area',
    short: 'Footprint per platform',
    title: 'How much ground does each Dataset cover?',
    howToRead: 'Bounding-box area per platform, on one shared log axis.',
    example: 'A ULS peak at 10 ha and a TLS peak at 0.3 ha means one drone Dataset covers about as much ground as 30 TLS plots.',
    spec: { kind: 'histogram', descriptor: 'bbox_area_ha', color: null, facet: 'platform', log: true, bins: 28 },
  },
  {
    id: 'height',
    short: 'Height range',
    title: 'How tall is what was scanned?',
    howToRead: 'Height range of the points (top minus bottom), log axis, stacked by platform.',
    example: 'Most forests span 10–60 m. Values in the hundreds or thousands are stray points or a wrong height datum, not giant trees.',
    spec: { kind: 'histogram', descriptor: 'height_range_m', color: 'platform', facet: null, log: true, bins: 36 },
  },
  {
    id: 'campaigns',
    short: 'Largest campaigns',
    title: 'Which campaigns dominate?',
    howToRead: 'The largest collections by Dataset count, coloured by platform.',
    example:
      'If one collection holds 200 Datasets, those Datasets are not independent: same site, sensor and team. Counting them as 200 forests overstates how varied the Catalog is.',
    try: ['Which campaigns would dominate a training set picked at random?'],
    hot: true,
    spec: { kind: 'bars', rows: 'collection', color: 'platform', measure: 'count', normalize: false, top: 15 },
  },
  {
    id: 'countries',
    short: 'Countries',
    title: 'Which countries are the Datasets from?',
    howToRead: 'Datasets per country, coloured by platform.',
    example: 'If three countries hold half the Datasets, a model trained on the Catalog has mostly seen their forest management, species and terrain.',
    spec: { kind: 'bars', rows: 'country', color: 'platform', measure: 'count', normalize: false, top: 20 },
  },
  {
    id: 'methods',
    short: 'Method outputs per platform',
    title: 'Which Datasets have Method outputs?',
    howToRead: 'Per platform: Datasets with both Methods, one of them, or none. Bars are shares of the platform.',
    example:
      'Only Datasets with both Methods can be compared tree by tree. If MLS has almost none, any claim about how the Methods differ says nothing about mobile scans.',
    spec: { kind: 'bars', rows: 'platform', color: 'methods', measure: 'count', normalize: true, top: 20 },
  },
  {
    id: 'audit',
    short: 'Audit grade per platform',
    title: 'Which Datasets were audited?',
    howToRead: 'Per platform: the audit grade, as shares of the platform.',
    example:
      'Grades come from the 3Dtrees audit of each Dataset. If a platform is mostly “not audited”, its audit tags are thin evidence. “Not audited” is not a judgement.',
    spec: { kind: 'bars', rows: 'platform', color: 'audit_grade', measure: 'count', normalize: true, top: 20 },
  },
  {
    id: 'tags',
    short: 'Audit tags',
    title: 'What did the audit flag?',
    howToRead: 'Datasets per audit tag, coloured by platform. Only audited Datasets can carry tags.',
    example: '“Noisy” Datasets have stray points in the air or below ground; they inflate height range and can mislead tree descriptors.',
    spec: { kind: 'bars', rows: 'tag', color: 'platform', measure: 'count', normalize: false, top: 12 },
  },
  {
    id: 'map',
    short: 'Where, by platform',
    title: 'Where are the Datasets?',
    howToRead: 'One point per located Dataset, coloured by platform. Hollow points have approximate locations.',
    example:
      'A dense cluster in Central Europe with few points in the tropics says the Catalog mostly describes temperate forest. Pick a region with shift-drag, then see its platforms and years in other Views.',
    try: ['Select ULS: where in the world are they?', 'Which continents have no TLS at all?'],
    hot: true,
    spec: { kind: 'map', color: 'platform' },
  },
  {
    id: 'map-biome',
    short: 'Where, by biome',
    title: 'Which biomes do the Datasets sample?',
    howToRead: 'Located Datasets coloured by WWF biome.',
    example: 'Clusters of one colour are single campaigns; a biome with one cluster is sampled at one site only, however many Datasets it has.',
    spec: { kind: 'map', color: 'biome' },
  },
  {
    id: 'map-methods',
    short: 'Where, by Method outputs',
    title: 'Where can the Methods be compared?',
    howToRead: 'Located Datasets coloured by which Method outputs they have.',
    example: 'If “Both Methods” points sit only in Europe, a Method comparison tells you nothing about tropical forest.',
    spec: { kind: 'map', color: 'methods' },
  },
  {
    id: 'outliers',
    short: 'All outlier values',
    title: 'Which Datasets have outlier values?',
    howToRead: 'Values far from the typical range of the same platform. Click a row to pick its Dataset, its name for the card.',
    example:
      'A Dataset with a height range of thousands of metres is not a giant forest: it has points far from the rest, often a wrong height datum or a stray echo. “Typical” is the middle range of the baseline group.',
    try: ['Pick one descriptor and look at its outliers alone.'],
    hot: true,
    spec: { kind: 'outliers', descriptor: null, baseline: 'platform', threshold: 5, limit: 40 },
  },
  {
    id: 'outliers-density',
    short: 'Density outliers per collection',
    title: 'Which Datasets are unusually sparse or dense for their campaign?',
    howToRead: 'Point density far from the typical value of the same collection.',
    example: 'A plot 50× sparser than the rest of its campaign was likely thinned or cropped differently: check it before comparing it with its siblings.',
    spec: { kind: 'outliers', descriptor: 'point_density_m2', baseline: 'collection', threshold: 4, limit: 40 },
  },
];

export function preset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

export const KIND_LABEL: Record<ChartKind, string> = {
  matrix: 'Cross-table',
  bars: 'Bars',
  histogram: 'Histogram',
  map: 'Map',
  outliers: 'Outliers',
};

export const KINDS: ChartKind[] = ['histogram', 'bars', 'matrix', 'map', 'outliers'];

/** What each kind is for, when choosing one. */
export const KIND_HELP: Record<ChartKind, string> = {
  matrix: 'Count Datasets by two categories at once, e.g. platform × location quality.',
  bars: 'Compare categories, e.g. campaigns or audit tags, optionally split by another.',
  histogram: 'See how one descriptor is spread, and pick value ranges.',
  map: 'Where the Datasets are; pick areas.',
  outliers: 'List values far from what is typical for their group.',
};

/** How to read any chart of a kind, when an example's own text no longer fits. */
export const KIND_EXAMPLE: Record<ChartKind, string> = {
  matrix: 'Compare a row’s cells to see how one category splits by the other; compare the totals on the right to see which rows dominate. Click a cell to select or list its Datasets.',
  bars: 'Long bars are large categories; with “Shares” on, every bar is 100% and you compare how each splits. Click a bar to select or list its Datasets.',
  histogram: 'Each bar counts Datasets with a value in that range. A long tail on a log axis means a few Datasets are orders of magnitude off the rest. Drag across bars to select or list a range.',
  map: 'Each point is one Dataset at its recorded location; hollow points are approximate and can be kilometres off. Shift-drag to pick an area.',
  outliers: '“Typical” is the median ± 2 robust deviations of the group. A threshold of 5 lists only values far outside it; lower it to see more. Skewed descriptors are compared on a log scale.',
};

export function defaultSpec(kind: ChartKind): ChartSpec {
  switch (kind) {
    case 'matrix':
      return { kind, rows: 'platform', cols: 'location_tier', measure: 'count' };
    case 'bars':
      return { kind, rows: 'collection', color: 'platform', measure: 'count', normalize: false, top: 15 };
    case 'histogram':
      return { kind, descriptor: 'point_density_m2', color: 'platform', facet: null, log: true, bins: 0 };
    case 'map':
      return { kind, color: 'platform' };
    case 'outliers':
      return { kind, descriptor: null, baseline: 'platform', threshold: 5, limit: 40 };
  }
}

/** Same settings; which rows an outlier table lists (`scope`) is a view choice, not a setting. */
export function sameSpec(a: ChartSpec, b: ChartSpec): boolean {
  const plain = (s: ChartSpec) => JSON.stringify(s.kind === 'outliers' ? { ...s, scope: undefined } : s);
  return plain(a) === plain(b);
}

interface Named {
  id: string;
  label: string;
}
// Method names are proper nouns in our vocabulary: keep them capitalised.
const lower = (s: string) => (s.startsWith('Method') ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** A title that says what the chart shows, from its settings. */
export function autoTitle(spec: ChartSpec, descriptors: Named[], dimLabel: (k: DimKey) => string): string {
  const descLabel = (id: string | null) => (id ? (descriptors.find((d) => d.id === id)?.label ?? id) : 'all descriptors');
  switch (spec.kind) {
    case 'matrix':
      return `${dimLabel(spec.rows)} × ${lower(dimLabel(spec.cols))}${spec.measure === 'area' ? ', by area' : ''}`;
    case 'bars':
      return `${dimLabel(spec.rows)}${spec.color ? ` by ${lower(dimLabel(spec.color))}` : ''}${spec.normalize ? ' (shares)' : ''}${spec.measure === 'area' ? ', by area' : ''}`;
    case 'histogram':
      return `${descLabel(spec.descriptor)}${spec.color ? ` by ${lower(dimLabel(spec.color))}` : ''}${spec.facet ? `, per ${lower(dimLabel(spec.facet))}` : ''}`;
    case 'map':
      return `Map by ${lower(dimLabel(spec.color))}`;
    case 'outliers':
      return `Outliers in ${lower(descLabel(spec.descriptor))}${spec.baseline ? ` within ${lower(dimLabel(spec.baseline))}` : ''}`;
  }
}

/** One line on how to read the chart, from its settings. */
export function autoHowToRead(spec: ChartSpec, descriptors: (Named & { unit: string })[], dimLabel: (k: DimKey) => string): string {
  const d = (k: DimKey) => lower(dimLabel(k));
  const what = spec.kind !== 'map' && 'measure' in spec && spec.measure === 'area' ? 'bounding-box area (ha)' : 'Datasets';
  switch (spec.kind) {
    case 'matrix':
      return `Each cell counts ${what} of one ${d(spec.rows)} and one ${d(spec.cols)}. Darker = more.`;
    case 'bars':
      return `${what === 'Datasets' ? 'Datasets' : 'Area'} per ${d(spec.rows)} (largest ${spec.top})${spec.color ? `, split by ${d(spec.color)}` : ''}${spec.normalize ? '; each bar is 100%' : ''}.`;
    case 'histogram': {
      const desc = descriptors.find((x) => x.id === spec.descriptor);
      return `Datasets per ${lower(desc?.label ?? spec.descriptor)}${desc?.unit ? ` (${desc.unit})` : ''}${spec.log ? ' on a log axis' : ''}${spec.color ? `, stacked by ${d(spec.color)}` : ''}${spec.facet ? `, one chart per ${d(spec.facet)} on a shared axis` : ''}.`;
    }
    case 'map':
      return `One point per located Dataset, coloured by ${d(spec.color)}. Hollow points have approximate locations.`;
    case 'outliers':
      return `Values more than ${spec.threshold} robust deviations from the median of ${spec.baseline ? `their ${d(spec.baseline)}` : 'all Datasets'}.`;
  }
}
