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
  | { kind: 'outliers'; descriptor: string | null; baseline: DimKey | null; threshold: number; limit: number };

export type ChartKind = ChartSpec['kind'];

export interface Preset {
  id: string;
  title: string;
  howToRead: string;
  example: string;
  spec: ChartSpec;
}

export const PRESETS: Preset[] = [
  {
    id: 'platform-location',
    title: 'Which platforms, and how well located?',
    howToRead: 'Each cell counts Datasets of one platform with one kind of location. Darker = more.',
    example:
      'Read the TLS row: if “Verified” says 700 and “Approximate” 380, most TLS Datasets can be placed on a map reliably, but a third may be kilometres off. Count by area to weigh each Dataset by its footprint: drone (ULS) scans usually cover far more ground per Dataset than TLS.',
    spec: { kind: 'matrix', rows: 'platform', cols: 'location_tier', measure: 'count' },
  },
  {
    id: 'years',
    title: 'When were they scanned?',
    howToRead: 'Datasets per acquisition year, stacked by platform.',
    example:
      'A tall ULS block in recent years and none before means drone data is new to the Catalog: older forests are seen only from the ground.',
    spec: { kind: 'histogram', descriptor: 'acquisition_year', color: 'platform', facet: null, log: false, bins: 0 },
  },
  {
    id: 'map',
    title: 'Where are they?',
    howToRead: 'One point per located Dataset, coloured by platform. Hollow points have approximate locations.',
    example:
      'A dense cluster in Central Europe with few points in the tropics says the Catalog mostly describes temperate forest. Select a region with the box tool, then see its platforms and years in the other charts.',
    spec: { kind: 'map', color: 'platform' },
  },
  {
    id: 'density',
    title: 'How densely and how widely was each platform scanned?',
    howToRead: 'One histogram per platform, on one shared axis; skewed values use a log axis.',
    example:
      'If TLS peaks near 10,000 pts/m² and ULS near 300, a model trained on TLS sees about 30× more detail per square metre than it will on drone data.',
    spec: { kind: 'histogram', descriptor: 'point_density_m2', color: null, facet: 'platform', log: true, bins: 28 },
  },
  {
    id: 'area',
    title: 'How much ground does each Dataset cover?',
    howToRead: 'Bounding-box area per platform, on one shared log axis.',
    example: 'A ULS peak at 10 ha and a TLS peak at 0.3 ha means one drone Dataset covers about as much ground as 30 TLS plots.',
    spec: { kind: 'histogram', descriptor: 'bbox_area_ha', color: null, facet: 'platform', log: true, bins: 28 },
  },
  {
    id: 'campaigns',
    title: 'Which campaigns dominate?',
    howToRead: 'The largest collections by Dataset count, coloured by platform.',
    example:
      'If one collection holds 200 Datasets, those Datasets are not independent: same site, sensor and team. Counting them as 200 forests overstates how varied the Catalog is.',
    spec: { kind: 'bars', rows: 'collection', color: 'platform', measure: 'count', normalize: false, top: 15 },
  },
  {
    id: 'methods',
    title: 'Which Datasets have Method outputs?',
    howToRead: 'Per platform: Datasets with both Methods, one of them, or none. Bars are shares of the platform.',
    example:
      'Only Datasets with both Methods can be compared tree by tree. If MLS has almost none, any claim about how the Methods differ says nothing about mobile scans.',
    spec: { kind: 'bars', rows: 'platform', color: 'methods', measure: 'count', normalize: true, top: 20 },
  },
  {
    id: 'audit',
    title: 'Which Datasets were audited?',
    howToRead: 'Per platform: the audit grade, as shares of the platform.',
    example:
      'Grades come from the 3Dtrees audit of each Dataset. If a platform is mostly “not audited”, its audit tags are thin evidence. “Not audited” is not a judgement.',
    spec: { kind: 'bars', rows: 'platform', color: 'audit_grade', measure: 'count', normalize: true, top: 20 },
  },
  {
    id: 'tags',
    title: 'What did the audit flag?',
    howToRead: 'Datasets per audit tag, coloured by platform. Only audited Datasets can carry tags.',
    example: '“Noisy” Datasets have stray points in the air or below ground; they inflate height range and can mislead tree descriptors.',
    spec: { kind: 'bars', rows: 'tag', color: 'platform', measure: 'count', normalize: false, top: 12 },
  },
  {
    id: 'outliers',
    title: 'Which Datasets have outlier values?',
    howToRead: 'Values far from the typical range of the same platform. Click a row for the card.',
    example:
      'A Dataset with a height range of thousands of metres is not a giant forest: it has points far from the rest, often a wrong height datum or a stray echo. “Typical” is the middle range of the baseline group.',
    spec: { kind: 'outliers', descriptor: null, baseline: 'platform', threshold: 5, limit: 40 },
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
