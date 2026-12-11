// A chart is a spec: what to draw from the Datasets in scope. Catalog charts are
// presets; "Dig deeper" opens the same spec with its controls, and marimo
// notebooks are generated from it.

import { lowerFirst } from './format';
import type { DimKey } from './dims';

export type Measure = 'count' | 'area';

export type ChartSpec =
  | { kind: 'matrix'; rows: DimKey; cols: DimKey; measure: Measure }
  | { kind: 'bars'; rows: DimKey; color: DimKey | null; measure: Measure; normalize: boolean; top: number }
  | { kind: 'histogram'; descriptor: string; color: DimKey | null; facet: DimKey | null; log: boolean; bins: number }
  | { kind: 'map'; color: DimKey }
  | { kind: 'outliers'; descriptor: string | null; baseline: DimKey | null; threshold: number; limit: number; scope?: 'sets' | 'all' }
  /** A world reference variable (`ref:<id>`): world forest share vs ours per bin. */
  | { kind: 'world'; variable: DimKey; measure: Measure; top: number }
  /** Bins (one variable, or a pair) where the world forest holds more than we do. `against`: 'catalog' or a selection id. */
  | { kind: 'gaps'; rows: DimKey; cols: DimKey | null; measure: Measure; limit: number; against?: string }
  | { kind: 'scatter'; x: string; y: string; color: DimKey | null; logX: boolean; logY: boolean; diagonal: boolean }
  /** Two measures of the same thing: their mean against A ÷ B (`ratio`) or A − B. */
  | { kind: 'agreement'; a: string; b: string; ratio: boolean; color: DimKey | null }
  /**
   * World forest with no Dataset like it (AlphaEarth): on the map (`space: 'map'`, cells of world
   * forest) or in AlphaEarth space (a 2D UMAP). `reach`: how similar counts as an analogue.
   * `against`: whose gaps to draw, 'catalog' or a selection id (a view choice, like Gaps').
   */
  | { kind: 'coverage'; space: 'map' | 'alphaearth'; reach: 'close' | 'medium' | 'far'; color: DimKey | null; against?: string };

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
  /** Featured on Home, in this order (1 first). */
  hot?: number;
  /** Off the examples list (superseded); kept so links to it still open. */
  retired?: boolean;
  spec: ChartSpec;
}

/** Tree-matching F1 between SegmentAnyTree and ForestMamba: the pair most Datasets have. */
export const AGREEMENT = 'tree_match_f1[segmentanytree-forestmamba]';

export const PRESETS: Preset[] = [
  {
    id: 'platform-location',
    short: 'Platform × location quality',
    title: 'Which platforms, and how well located?',
    howToRead: 'Each cell counts Datasets of one platform with one kind of location. Darker = more.',
    example:
      'Read the TLS row: if “Verified” says 700 and “Approximate” 380, most TLS Datasets can be placed on a map reliably, but a third may be kilometres off. Count by area to weigh each Dataset by its footprint: drone (ULS) scans usually cover far more ground per Dataset than TLS.',
    try: ['Does the picture change if you count area instead of Datasets?', 'Select approximate ULS: when were they scanned?'],
    spec: { kind: 'matrix', rows: 'platform', cols: 'location_tier', measure: 'count' },
  },
  {
    id: 'platform-methods',
    retired: true,
    short: 'Platform × Method outputs',
    title: 'Which platforms have Method outputs?',
    howToRead: 'Each cell counts Datasets of one platform with one combination of Method outputs.',
    example: 'Only Datasets with two or more Methods can be compared tree by tree. A near-empty MLS column for a combination means that Method comparison says nothing about mobile scans.',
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
      'If TLS peaks near 60,000 pts/m² and ULS near 800, a model trained on TLS sees about 70× more detail per square metre than it will on drone data. Density is per square metre of footprint, the ground the points actually cover.',
    try: ['Select the densest TLS Datasets: are they single trees or plots?'],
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
    id: 'method-agreement',
    short: 'Method agreement',
    title: 'Do the Methods find the same trees?',
    howToRead: 'Tree-matching F1 between SegmentAnyTree and ForestMamba on the same points, stacked by platform. 1 = the same trees; 0 = none in common.',
    example:
      'If the Methods count about as many trees per hectare but the F1 sits near 0.5, they agree on how many trees there are, not on which points belong to which tree. Tree-level descriptors then depend on the Method you pick.',
    try: ['Select F1 below 0.3: which platforms and campaigns are they?', 'Compare with Tree counts: do the low-F1 Datasets also disagree on counts?'],
    spec: { kind: 'histogram', descriptor: AGREEMENT, color: 'platform', facet: null, log: false, bins: 20 },
  },
  {
    id: 'agreement-platform',
    retired: true,
    short: 'Method agreement per platform',
    title: 'Is Method agreement a platform effect?',
    howToRead: 'Tree-matching F1 between SegmentAnyTree and ForestMamba, one histogram per platform. Compare where each platform peaks.',
    example:
      'If TLS sits around 0.7 and ULS around 0.3, the Methods mostly agree on dense terrestrial scans and mostly disagree on drone data: tree descriptors from ULS depend more on the Method you choose.',
    try: ['Select the low-F1 part of one platform: where on the map are they?', 'Switch the descriptor to stem density: do the platforms differ there too?'],
    spec: { kind: 'histogram', descriptor: AGREEMENT, color: null, facet: 'platform', log: false, bins: 20 },
  },
  {
    id: 'agreement-density',
    short: 'Agreement vs point density',
    title: 'Do the Methods agree more on denser scans?',
    howToRead: 'Each dot is a Dataset: point density per square metre of footprint (log axis) against tree-matching F1 between SegmentAnyTree and ForestMamba.',
    example:
      'Across the Catalog, denser scans agree a little more. Within one campaign they do not: the slope comes from which campaigns are dense, not from density itself. Pick one Collection in a selection and the trend goes flat.',
    try: ['Make a selection of one large Collection: is there any slope left?', 'Set X to stem density: the one descriptor whose link survives within campaigns.'],
    spec: { kind: 'scatter', x: 'point_density_m2', y: AGREEMENT, color: 'platform', logX: true, logY: false, diagonal: false },
  },
  {
    id: 'methods-stems',
    retired: true,
    short: 'Stem density: SegmentAnyTree vs ForestMamba',
    title: 'Do the Methods count the same number of trees?',
    howToRead: 'Trees per hectare of footprint from each Method, on log axes. Points on the dashed line agree.',
    example: 'A tight band along the line with a few points far off means the Methods mostly agree on counts; the far points are where one Method merges or splits trees.',
    try: ['Colour by platform: does one platform drift off the line?'],
    spec: { kind: 'scatter', x: 'stem_density_per_ha[forestmamba]', y: 'stem_density_per_ha[segmentanytree]', color: 'platform', logX: true, logY: true, diagonal: true },
  },
  {
    id: 'count-agreement',
    short: 'Tree counts: do the Methods agree?',
    title: 'Does one Method find more trees, and does it depend on plot size?',
    howToRead:
      'Each dot is a Dataset: trees found (mean of the two Methods, log axis) against SegmentAnyTree’s count divided by ForestMamba’s. Dashed: the same count. Solid: the typical ratio. Dotted: the range 95% of Datasets fall in.',
    example:
      'A solid line on the dashed one means neither Method finds more trees overall. Dotted lines that close in towards the right mean small plots disagree by a tree or two and large ones agree closely.',
    try: ['Select the Datasets outside the dotted lines: which platforms and Collections are they?', 'Make a selection per platform: does one sit below 1×?'],
    spec: { kind: 'agreement', a: 'tree_count[segmentanytree]', b: 'tree_count[forestmamba]', ratio: true, color: 'platform' },
  },
  {
    id: 'rct-agreement',
    short: 'Agreement: is RayCloudTools as close as ForestMamba?',
    title: 'Does RayCloudTools find SegmentAnyTree’s trees as well as ForestMamba does?',
    howToRead:
      'Each dot is a Dataset with all three Methods: tree-matching F1 of SegmentAnyTree against RayCloudTools (x) and against ForestMamba (y). Points on the dashed line: both match SegmentAnyTree equally well.',
    example:
      'Dots above the line are Datasets where the two learned Methods agree with each other but RayCloudTools cuts the trees its own way. Colour by platform: on TLS the dots reach the line, on drone and mobile scans they pile up near 0 on x. A geometric tree model needs stems seen from below.',
    try: ['Use the pair arrows to see ForestMamba vs RayCloudTools too', 'Select the dots near 0 on x: what do the Datasets look like?'],
    hot: 7,
    spec: { kind: 'scatter', x: 'tree_match_f1[segmentanytree-raycloudtools]', y: AGREEMENT, color: 'platform', logX: false, logY: false, diagonal: true },
  },
  {
    id: 'rct-density',
    short: 'Tree density: RayCloudTools vs SegmentAnyTree',
    title: 'Do the tree models count as many trees as the segmentation?',
    howToRead:
      'Trees per hectare of footprint, on log axes: RayCloudTools’ tree models (trees of at least 2 m) against SegmentAnyTree’s stem density. Points on the dashed line agree.',
    example:
      'A cloud well right of the line means RayCloudTools models many small stems that SegmentAnyTree merges or drops; the tree-model count has no tree checks, so understory counts too.',
    try: ['Colour by platform: does one platform drift off the line?'],
    spec: { kind: 'scatter', x: 'tree_model_density_per_ha[raycloudtools]', y: 'stem_density_per_ha[segmentanytree]', color: 'platform', logX: true, logY: true, diagonal: true },
  },
  {
    id: 'rct-height',
    short: 'Tree height vs canopy height',
    title: 'Are RayCloudTools’ tallest trees as tall as the canopy?',
    howToRead:
      'Each dot is a Dataset: height (mean of the two measures) against RayCloudTools’ tree height p95 minus the canopy height model’s p95, in metres. Dashed: the same height. Solid: the typical gap. Dotted: the range 95% of Datasets fall in.',
    example:
      'A typical gap a few metres below 0 is expected: the canopy model takes the highest point of any tree, the tree models measure each tree. Gaps of tens of metres point to broken tree models or stray points.',
    try: ['Select the Datasets below the lower dotted line: which platforms are they?'],
    spec: { kind: 'agreement', a: 'tree_height_p95_m[raycloudtools]', b: 'canopy_height_p95', ratio: false, color: 'platform' },
  },
  {
    id: 'rct-dbh',
    short: 'DBH per platform',
    title: 'How thick are the trees in the tree models?',
    howToRead: 'Median diameter at breast height of RayCloudTools’ trees (at least 2 m tall), log axis, one histogram per platform.',
    example:
      'If TLS peaks around 25 cm and ULS much lower or wider, stems are only modelled well where the scanner sees them from below; ULS DBH should be read with care.',
    try: ['Switch to DBH p95: where are the big trees?', 'Select DBH above 60 cm: where on the map are they?'],
    spec: { kind: 'histogram', descriptor: 'tree_dbh_median_cm[raycloudtools]', color: null, facet: 'platform', log: true, bins: 28 },
  },
  {
    id: 'canopy-agreement',
    short: 'Canopy height: LiDAR vs ETH map',
    title: 'Is our canopy height higher or lower than the world map’s?',
    howToRead:
      'Each dot is a Dataset: canopy height p95 (mean of LiDAR and the ETH map) against LiDAR minus the map, in metres. Dashed: the same height. Solid: the typical gap. Dotted: the range 95% of Datasets fall in.',
    example:
      'The gap falls with height: the map reads short forest several metres too tall and the tallest forest several metres too short, as a 10 m satellite model trained towards the average does. Datasets tens of metres above the map are stray points, a missing ground or a wrong location, not giant trees.',
    try: ['Select LiDAR above 40 m: how far below does the map read?', 'Select ULS and TLS: does the gap depend on the platform?'],
    hot: 6,
    spec: { kind: 'agreement', a: 'lidar_canopy_height_p95', b: 'map_canopy_height_p95', ratio: false, color: 'location_check' },
  },
  {
    id: 'count-ratio-f1',
    short: 'Tree count ratio vs F1',
    title: 'Do the Methods agree on how many trees, or on which trees?',
    howToRead:
      'Each dot is a Dataset: tree-matching F1 between SegmentAnyTree and ForestMamba against the ratio of their tree counts (log axis). The dashed line is 1×, the same count.',
    example:
      'Dots near 1× with a low F1 count the same number of trees but cut them differently: merges and splits cancel out. Dots far from 1× with a low F1 are where one Method merges or splits trees outright.',
    try: ['Select near 1× with F1 below 0.5: are they one platform?', 'Set X to point density: do the hidden disagreements happen on sparse scans?'],
    spec: { kind: 'scatter', x: AGREEMENT, y: 'tree_count_ratio', color: 'platform', logX: false, logY: true, diagonal: false },
  },
  {
    id: 'data-holes',
    short: 'Data holes per platform',
    title: 'How much of each scan is empty inside?',
    howToRead: 'Share of one-metre cells inside the scanned area that hold no points, one histogram per platform.',
    example: 'Most scans are near 0. A Dataset with 40% holes is patchy: canopy, terrain and tree descriptors there describe part of the plot only.',
    try: ['Select Datasets with many holes: are they cropped tiles of one campaign?'],
    spec: { kind: 'histogram', descriptor: 'data_hole_share', color: null, facet: 'platform', log: false, bins: 20 },
  },
  {
    id: 'occlusion',
    short: 'Understory occlusion (audit)',
    title: 'How much of the understory did the scanner miss?',
    howToRead: 'Understory occlusion estimated in the 3Dtrees audit, stacked by platform. Only audited Datasets have it.',
    example: 'Drone scans see the crowns but little below them: if ULS piles up at high occlusion, stems and understory descriptors from ULS are guesses.',
    spec: { kind: 'histogram', descriptor: 'understory_occlusion_percent', color: 'platform', facet: null, log: false, bins: 20 },
  },
  {
    id: 'campaigns',
    short: 'Largest campaigns',
    title: 'Which campaigns dominate?',
    howToRead: 'The largest Collections by Dataset count, coloured by platform. Collections without a name show their id and first author.',
    example:
      'If one Collection holds 200 Datasets, those Datasets are not independent: same site, sensor and team. Counting them as 200 forests overstates how varied the Catalog is. Split train and test by Collection, not by Dataset.',
    try: ['Which campaigns would dominate a training set picked at random?', 'Count by area: do the big drone campaigns take over?'],
    hot: 3,
    spec: { kind: 'bars', rows: 'collection', color: 'platform', measure: 'count', normalize: false, top: 15 },
  },
  {
    id: 'location-check-campaigns',
    short: 'Location check per Collection',
    title: 'Which campaigns fail the location check?',
    howToRead: 'The largest Collections by Dataset count, coloured by whether LiDAR and map canopy heights agree at the recorded location.',
    example:
      'A Collection that is almost all orange is one problem repeated, not many: a shared CRS mistake or a height step that failed for the whole campaign. Fix it once at the source. Scattered orange in a mostly green Collection is the honest kind: gaps, edges, young stands.',
    try: ['Pick the orange part of the top Collection: what canopy heights does the LiDAR give, and what forest is it?', 'Switch the colour to location quality: are approximate locations to blame?'],
    hot: 4,
    spec: { kind: 'bars', rows: 'collection', color: 'location_check', measure: 'count', normalize: false, top: 15 },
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
    id: 'agreement-biome',
    short: 'Method agreement per biome',
    title: 'In which forest kinds do the Methods disagree?',
    howToRead: 'Datasets with SegmentAnyTree and ForestMamba, per biome, split into five equal-sized bins of tree-matching F1 (SegmentAnyTree vs ForestMamba). Each bar sums to 100%.',
    example:
      'If boreal bars are mostly the top F1 bins while tropical ones are mostly the bottom bin, disagreement is a forest-kind problem, not just noise: tree descriptors there depend on the Method.',
    try: [
      '⌘-click the yellow parts (lowest F1) to pick them for selection A, then open Biome × canopy height gaps and rank against A.',
      'Switch the rows to platform: is it the forest or the scanner?',
    ],
    spec: { kind: 'bars', rows: 'ref:biome', color: 'bin:tree_match_f1[segmentanytree-forestmamba]', measure: 'count', normalize: true, top: 15 },
  },
  {
    id: 'agreement-campaigns',
    short: 'Method agreement per Collection',
    title: 'Is Method agreement a property of the campaign?',
    howToRead: 'Datasets with SegmentAnyTree and ForestMamba, per Collection, split into five equal-sized bins of tree-matching F1. Each bar sums to 100%.',
    example:
      'Bars that are almost one colour mean every plot of that campaign gets about the same F1: the sensor, the scan pattern and the forest of the campaign decide agreement, more than any single plot. A Method benchmark that leaves out one campaign tests a different Catalog.',
    try: ['Switch the rows to platform: is the platform split as sharp as the campaign split?', 'Pick the lowest-F1 Collections for A: what do they share on the map and in point density?'],
    hot: 5,
    spec: { kind: 'bars', rows: 'collection', color: 'bin:tree_match_f1[segmentanytree-forestmamba]', measure: 'count', normalize: true, top: 20 },
  },
  {
    id: 'methods',
    short: 'Method outputs per platform',
    title: 'Which Datasets have Method outputs?',
    howToRead: 'Per platform: which combination of Methods each Dataset has, from all of them to none. Bars are shares of the platform.',
    example:
      'Only Datasets with two or more Methods can be compared tree by tree. If MLS has almost none, any claim about how the Methods differ says nothing about mobile scans.',
    spec: { kind: 'bars', rows: 'platform', color: 'methods', measure: 'count', normalize: true, top: 20 },
  },
  {
    id: 'audit',
    retired: true,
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
      'A dense cluster in Central Europe with few points in the tropics says the Catalog mostly describes temperate forest. Pick a region with ⌘-drag, then see its platforms and years in other Views.',
    try: ['Select ULS: where in the world are they?', 'Which continents have no TLS at all?'],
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
    example: 'If the points with all three Methods sit only in Europe, a three-way comparison tells you nothing about tropical forest.',
    spec: { kind: 'map', color: 'methods' },
  },
  {
    id: 'outliers',
    short: 'All outlier values',
    title: 'Which Datasets have outlier values?',
    howToRead: "Values far from the typical range of the same platform. Click a row for the Dataset's card.",
    example:
      'A Dataset with a height range of thousands of metres is not a giant forest: it has points far from the rest, often a wrong height datum or a stray echo. “Typical” is the middle range of the baseline group.',
    try: ['Pick one descriptor and look at its outliers alone.'],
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
  {
    id: 'world-biome',
    short: 'Biomes vs world forest',
    title: 'Which forest biomes does the Catalog miss?',
    howToRead: 'Per RESOLVE biome: how much rarer (bar to the left) or more common (to the right) it is among our Datasets than in the world’s forest. The right column gives the ratio and its share of the world’s forest.',
    example:
      'If tropical moist broadleaf forest is 40% of the world’s forest but 3% of our Datasets (×0.08), a model trained on the Catalog has barely seen the forest type that holds most of the world’s trees. World forest = Hansen tree cover 2000 ≥ 30%, sampled by area.',
    try: ['Count by area: do the big drone scans fill the gaps?', 'Select verified locations only: does the picture hold?'],
    spec: { kind: 'world', variable: 'ref:biome', measure: 'count', top: 16 },
  },
  {
    id: 'world-height',
    short: 'Canopy height vs world',
    title: 'Are tall forests as common in the Catalog as in the world?',
    howToRead: 'ETH canopy height map (p95 over the footprint): world forest share per height bin against ours.',
    example: 'If 30–40 m canopies are 10% of the world’s forest but 2% of the Catalog, tall forest is rare in our data: tree models will rarely see big crowns.',
    spec: { kind: 'world', variable: 'ref:canopy_height', measure: 'count', top: 16 },
  },
  {
    id: 'world-climate',
    short: 'Climate vs world',
    title: 'Which climates does the Catalog cover?',
    howToRead: 'WorldClim mean annual temperature: world forest share per bin against ours.',
    example: 'A Catalog piled up at 5–10 °C with the warm bins near empty describes temperate Europe, not the world’s forests.',
    try: ['Switch the variable to annual precipitation.'],
    spec: { kind: 'world', variable: 'ref:temp_mean_c', measure: 'count', top: 16 },
  },
  {
    id: 'world-region',
    short: 'World regions vs world',
    title: 'Which parts of the world are missing?',
    howToRead: 'World regions (LSIB): their share of the world’s forest against ours.',
    example: 'Regions with a long bar to the left, or “none” in the ratio column, are forests we have barely or never scanned.',
    spec: { kind: 'world', variable: 'ref:region', measure: 'count', top: 16 },
  },
  {
    id: 'gaps-biome-height',
    short: 'Biome × canopy height gaps',
    title: 'Which kinds of forest are most missing?',
    howToRead: 'Biome and canopy-height pairs ranked by how much more of the world’s forest they hold than of our Datasets.',
    example: 'The top row is the largest piece of the world’s forest we under-sample. “0%” in red means we have no Dataset there at all.',
    try: ['Rank against a selection, e.g. ULS only.', 'Pair the biome with temperature or elevation instead.'],
    spec: { kind: 'gaps', rows: 'ref:biome', cols: 'ref:canopy_height', measure: 'count', limit: 25 },
  },
  {
    id: 'location-check',
    short: 'LiDAR vs map canopy height',
    title: 'Is each Dataset where it says it is?',
    howToRead: 'LiDAR canopy height p95 against the ETH map at the recorded location. Points far from the dashed line disagree.',
    example:
      'A plot whose LiDAR says 35 m while the map says 2 m at its coordinates is probably not there: a wrong CRS, swapped coordinates or an approximate location. LiDAR far above the map in open woodland is more often a broken height (no ground, stray points). The flag needs both 10 m and a factor 2 of difference. Young plantations and tree-diversity experiments disagree honestly: the map sees the older forest around them.',
    try: ['Colour by Collection: is it one campaign?', 'Colour by location quality: are the disagreeing ones mostly approximate?'],
    spec: { kind: 'scatter', x: 'map_canopy_height_p95', y: 'lidar_canopy_height_p95', color: 'location_check', logX: false, logY: false, diagonal: true },
  },
  {
    id: 'coverage-map',
    short: 'Where we have no analogue',
    title: 'Where on Earth does the Catalog have no analogue?',
    howToRead:
      'Each cell is 2° of the world’s forest. The darker, the larger the share of its forest that no Dataset of ours resembles from space (AlphaEarth). Dots are our Datasets.',
    example:
      'AlphaEarth sums up a year of satellite imagery per 10 m pixel. A dark Andes means no Dataset of ours sits in forest that looks like it, so what we learn from the Catalog may not carry over there. A Dataset can cover forest on another continent: likeness, not distance, decides.',
    try: ['Click a dark cell: which Datasets come closest to it?', 'Select one platform: how much of the world does ULS alone cover?', 'Set reach to Far: which gaps stay?'],
    hot: 1,
    spec: { kind: 'coverage', space: 'map', reach: 'close', color: 'platform' },
  },
  {
    id: 'coverage-space',
    short: 'AlphaEarth space',
    title: 'Which kinds of forest, seen from space, have we never scanned?',
    howToRead:
      'Every world forest point placed by how it looks from space (a 2D map of AlphaEarth embeddings): pale is all world forest, dark the part with no analogue in the Catalog. Dots are our Datasets.',
    example:
      'Near points look alike from space across a year: canopy, phenology, terrain. A dense dark patch is a common kind of forest we have never scanned; our dots crowded into one corner mean we scan one kind of forest many times.',
    try: [`Lasso the dots near a dark patch: where are they, and what platform?`, 'Make a selection of one country: which part of the cloud does it cover?'],
    spec: { kind: 'coverage', space: 'alphaearth', reach: 'close', color: 'platform' },
  },
  {
    id: 'world-alphaearth-type',
    short: 'AlphaEarth forest types',
    title: 'Which kinds of forest, as seen from space, do we miss?',
    howToRead: 'Per AlphaEarth forest type (k-means on world forest embeddings): how much rarer (bar to the left) or more common (to the right) it is among our Datasets than in the world’s forest.',
    example: 'Types with a world share but no Datasets are forest the Catalog has never scanned, whatever their biome label says.',
    hot: 2,
    spec: { kind: 'world', variable: 'ref:alphaearth_type', measure: 'count', top: 40 },
  },
  {
    id: 'map-location-check',
    short: 'Where, by location check',
    title: 'Where do LiDAR and map heights disagree?',
    howToRead: 'Located Datasets coloured by the LiDAR vs map canopy height check.',
    example: 'A cluster of disagreeing Datasets in one campaign usually means one wrong CRS for the whole campaign; scattered ones are more often noisy scans.',
    spec: { kind: 'map', color: 'location_check' },
  },
  {
    id: 'revisits',
    short: 'Where, by repeat scans',
    title: 'Which places were scanned more than once?',
    howToRead: 'Located Datasets coloured by whether another Dataset lies within 100 m: scanned in another year, from another platform, or both. Verified locations only.',
    example:
      'Blue points are time series: the same trees in different years, for growth, mortality or change detection. Orange points are pairs of platforms over the same trees: drone against terrestrial, the cleanest test of how much a Method depends on the scanner.',
    try: ['Select the orange points: which Methods do they have, and how well do the Methods agree there?', 'Colour the year histogram by this: how far apart are the repeats?'],
    hot: 8,
    spec: { kind: 'map', color: 'revisit' },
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
  coverage: 'Coverage',
  outliers: 'Outliers',
  world: 'vs world',
  gaps: 'Gaps',
  scatter: 'Scatter',
  agreement: 'Agreement',
};

export const KINDS: ChartKind[] = ['histogram', 'bars', 'matrix', 'map', 'outliers', 'world', 'gaps', 'coverage', 'scatter', 'agreement'];

/** What each kind is for, when choosing one. */
export const KIND_HELP: Record<ChartKind, string> = {
  matrix: 'Count Datasets by two categories at once, e.g. platform × location quality.',
  bars: 'Compare categories, e.g. campaigns or audit tags, optionally split by another.',
  histogram: 'See how one descriptor is spread, and pick value ranges.',
  map: 'Where the Datasets are; pick areas.',
  outliers: 'List values far from what is typical for their group.',
  world: 'Compare the Catalog with the world’s forests on one reference map, e.g. biome or canopy height.',
  gaps: 'Rank the kinds of forest the Catalog under-samples most, by one or two reference maps.',
  scatter: 'Plot one descriptor against another, e.g. LiDAR vs map canopy height.',
  agreement: 'Check whether two measures of the same thing agree, e.g. the two Methods’ tree counts: by how much, and does it depend on size?',
  coverage: 'See where the world’s forest has no Dataset like it from space (AlphaEarth), on the map or among all kinds of forest.',
};

/** How to read any chart of a kind, when an example's own text no longer fits. */
export const KIND_EXAMPLE: Record<ChartKind, string> = {
  matrix: 'Compare a row’s cells to see how one category splits by the other; compare the totals on the right to see which rows dominate. Click a cell to select or list its Datasets.',
  bars: 'Long bars are large categories; with “Shares” on, every bar is 100% and you compare how each splits. Click a bar to select or list its Datasets.',
  histogram: 'Each bar counts Datasets with a value in that range. A long tail on a log axis means a few Datasets are orders of magnitude off the rest. Drag across bars to select or list a range.',
  map: 'Each point is one Dataset at its recorded location; hollow points are approximate and can be kilometres off. Shift-drag to pick an area.',
  outliers: '“Typical” is the median ± 2 robust deviations of the group. A threshold of 5 lists only values far outside it; lower it to see more. Skewed descriptors are compared on a log scale.',
  world:
    'Grey is the share of the world’s forest in each bin (Hansen tree cover 2000 ≥ 30%, sampled by area); below it, the share of our Datasets read from the same map. ×0.2 means the bin holds 5 times less of the Catalog than of the world. JSD sums it up: 0 = same spread as the world, 1 = no overlap.',
  gaps: 'Each row is a bin (or a pair of bins) of the world’s forest. Rows are ranked by world share minus our share, so the top rows are the largest pieces of the world’s forest we under-sample. A click lists our Datasets in the bin.',
  scatter: 'Each point is one Dataset with both values. With the dashed line on, points on it agree; far from it they disagree. ⌘-drag to pick a box of points.',
  agreement:
    'Each point is one Dataset: how big the value is against how far A and B are apart (A ÷ B for counts and densities, A − B otherwise). On the dashed line they agree. The solid line is the typical gap, the dotted ones the range 95% of Datasets fall in, worked out again for every selection.',
  coverage:
    'A world forest point has an analogue when a Dataset’s AlphaEarth embedding (a year of satellite imagery, summed up) is within reach of its own. Dark is forest without one. With selections, switch whose gaps to draw; the line above gives each selection’s share of world forest covered.',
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
    case 'world':
      return { kind, variable: 'ref:biome', measure: 'count', top: 16 };
    case 'gaps':
      return { kind, rows: 'ref:biome', cols: 'ref:canopy_height', measure: 'count', limit: 25 };
    case 'scatter':
      return { kind, x: 'map_canopy_height_p95', y: 'lidar_canopy_height_p95', color: 'location_check', logX: false, logY: false, diagonal: true };
    case 'coverage':
      return { kind, space: 'map', reach: 'close', color: 'platform' };
    case 'agreement':
      return { kind, a: 'tree_count[segmentanytree]', b: 'tree_count[forestmamba]', ratio: true, color: 'platform' };
  }
}

/** Same settings; which rows an outlier table lists (`scope`) is a view choice, not a setting. */
export function sameSpec(a: ChartSpec, b: ChartSpec): boolean {
  const plain = (s: ChartSpec) =>
    JSON.stringify(s.kind === 'outliers' ? { ...s, scope: undefined } : s.kind === 'gaps' || s.kind === 'coverage' ? { ...s, against: undefined } : s);
  return plain(a) === plain(b);
}

interface Named {
  id: string;
  label: string;
}
const lower = lowerFirst;

/** A title that says what the chart shows, from its settings. */
export function autoTitle(spec: ChartSpec, descriptors: (Named & { unit: string; skewed: boolean })[], dimLabel: (k: DimKey) => string): string {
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
    case 'world':
      return `${dimLabel(spec.variable).replace(/ \(map\)$/, '')}: Catalog vs world forest${spec.measure === 'area' ? ', by area' : ''}`;
    case 'gaps':
      return `Under-sampled ${lower(dimLabel(spec.rows).replace(/ \(map\)$/, ''))}${spec.cols ? ` × ${lower(dimLabel(spec.cols).replace(/ \(map\)$/, ''))}` : ''}${spec.measure === 'area' ? ', by area' : ''}`;
    case 'scatter':
      return `${descLabel(spec.y)} vs ${lower(descLabel(spec.x))}`;
    case 'agreement': {
      // The pair's short label, A first; long descriptor labels would make the header jump between pairs.
      const p = agreementPairs(descriptors).find((q) => (q.y === spec.a && q.x === spec.b) || (q.y === spec.b && q.x === spec.a));
      if (!p) return `Agreement: ${lower(descLabel(spec.a))} vs ${lower(descLabel(spec.b))}`;
      if (p.y === spec.a) return `Agreement: ${p.label}`;
      const m = /^(.*: )?(.+) vs (.+)$/.exec(p.label);
      return `Agreement: ${m ? `${m[1] ?? ''}${m[3]} vs ${m[2]}` : p.label}`;
    }
    case 'coverage':
      return `World forest without an analogue${spec.space === 'alphaearth' ? ', in AlphaEarth space' : ', on the map'}${spec.reach !== 'close' ? ` (${spec.reach} reach)` : ''}`;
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
    case 'coverage':
      return `${spec.space === 'alphaearth' ? 'World forest placed by how it looks from space: pale all of it, dark the part' : 'Cells of world forest, darker by the share'} with no Dataset within ${spec.reach} reach in AlphaEarth; dots are our Datasets${spec.color ? `, coloured by ${d(spec.color)}` : ''}.`;
    case 'outliers':
      return `Values more than ${spec.threshold} robust deviations from the median of ${spec.baseline ? `their ${d(spec.baseline)}` : 'all Datasets'}.`;
    case 'world':
      return `Per bin of ${d(spec.variable)}: how much rarer (bar to the left) or more common (to the right) it is in our ${spec.measure === 'area' ? 'scanned area' : 'Datasets'} than in the world’s forest. The right column gives the ratio and the bin’s share of the world’s forest.`;
    case 'gaps':
      return `${spec.cols ? 'Bin pairs' : 'Bins'} ranked by world forest share minus our ${spec.measure === 'area' ? 'area' : 'Dataset'} share; the ${spec.limit} largest gaps.`;
    case 'scatter': {
      const lx = descriptors.find((x) => x.id === spec.x);
      const ly = descriptors.find((x) => x.id === spec.y);
      return `One point per Dataset: ${lower(ly?.label ?? spec.y)} against ${lower(lx?.label ?? spec.x)}${spec.color ? `, coloured by ${d(spec.color)}` : ''}${spec.diagonal ? '; dashed line: equal' : ''}.`;
    }
    case 'agreement':
      return `One point per Dataset: the mean of A and B against ${spec.ratio ? 'A ÷ B (log axes)' : 'A − B'}${spec.color ? `, coloured by ${d(spec.color)}` : ''}. Dashed: they agree; solid: the typical ${spec.ratio ? 'ratio' : 'gap'}; dotted: 95% of Datasets.`;
  }
}

/** A ready-made Scatter pair: what it compares and how to draw it. */
export interface ScatterPair {
  x: string;
  y: string;
  label: string;
  group: string;
  logX: boolean;
  logY: boolean;
  diagonal: boolean;
  /** Two measures of one quantity, in one unit: what an Agreement chart can compare. */
  same: boolean;
}

// Our descriptor (y) against the world map read at the same place (x).
const WORLD_PAIRS: [x: string, y: string, label: string][] = [
  ['map_canopy_height_p95', 'lidar_canopy_height_p95', 'Canopy height: LiDAR vs ETH map'],
  ['map_canopy_height_p95', 'canopy_height_p95', 'Canopy height: canopy model vs ETH map'],
  ['map_slope_deg', 'slope_mean_deg', 'Slope: ours vs Copernicus DEM'],
  ['map_tree_cover', 'canopy_cover', 'Canopy cover: ours vs Hansen tree cover'],
];
// Two of our own descriptors that should tell the same story.
const OWN_PAIRS: [x: string, y: string, label: string, same: boolean][] = [
  ['canopy_height_p95', 'lidar_canopy_height_p95', 'Canopy height: LiDAR vs canopy model', true],
  ['canopy_height_p95', 'tree_height_p95_m[raycloudtools]', 'Height p95: RayCloudTools tree models vs canopy model', true],
  ['lidar_canopy_height_p95', 'tree_height_p95_m[raycloudtools]', 'Height p95: RayCloudTools tree models vs LiDAR', true],
  ['canopy_occlusion_percent', 'understory_occlusion_percent', 'Occlusion: understory vs canopy', false],
];
// One quantity from Methods whose descriptors carry different names.
const CROSS_METHOD_PAIRS: [x: string, y: string, label: string][] = [
  ['stem_density_per_ha[segmentanytree]', 'tree_model_density_per_ha[raycloudtools]', 'Stem density: RayCloudTools vs SegmentAnyTree'],
  ['stem_density_per_ha[forestmamba]', 'tree_model_density_per_ha[raycloudtools]', 'Stem density: RayCloudTools vs ForestMamba'],
];

// How well the Methods agree, against what might explain it.
const AGREEMENT_PAIRS: [x: string, y: string, label: string][] = [
  ['point_density_m2', AGREEMENT, 'Method agreement vs point density'],
  ['canopy_height_p95', AGREEMENT, 'Method agreement vs canopy height'],
  ['stem_density_per_ha[segmentanytree]', AGREEMENT, 'Method agreement vs stem density'],
  [AGREEMENT, 'tree_count_ratio', 'Tree count ratio vs tree-matching F1'],
];

const variant = (id: string) => /^(.*)\[(.+)\]$/.exec(id);

/**
 * The common pairs among the descriptors this snapshot has: ours vs world maps, Method vs
 * Method (any id with two variants) and bounding-box estimate vs computed value.
 */
export function scatterPairs(descriptors: (Named & { unit: string; skewed: boolean })[]): ScatterPair[] {
  const byId = new Map(descriptors.map((d) => [d.id, d]));
  const make = (x: string, y: string, label: string, group: string, same = true): ScatterPair | null => {
    const dx = byId.get(x);
    const dy = byId.get(y);
    if (!dx || !dy) return null;
    const diagonal = dx.unit === dy.unit;
    return { x, y, label, group, logX: dx.skewed, logY: dy.skewed, diagonal, same: same && diagonal };
  };
  const out: (ScatterPair | null)[] = [];
  for (const [x, y, l] of WORLD_PAIRS) out.push(make(x, y, l, 'Ours vs world maps'));
  const methods = new Map<string, string[]>();
  for (const d of descriptors) {
    const m = variant(d.id);
    if (m && !m[1].endsWith('_bbox')) methods.set(m[1], [...(methods.get(m[1]) ?? []), d.id]);
  }
  for (const ids of methods.values())
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const base = byId.get(ids[i])!.label.replace(/\s*\([^)]*\)$/, '');
        // A pair's own label names two Methods (`A vs B`): shown as `A–B`, so the chart label reads clearly.
        const name = (id: string) => (/\(([^)]*)\)$/.exec(byId.get(id)!.label)?.[1] ?? variant(id)![2]).replace(' vs ', '–');
        // F1 variants score different Method pairs: related, but not one quantity measured twice.
        out.push(make(ids[i], ids[j], `${base}: ${name(ids[j])} vs ${name(ids[i])}`, 'Method vs Method', byId.get(ids[i])!.unit !== 'F1'));
      }
  for (const [x, y, l] of CROSS_METHOD_PAIRS) out.push(make(x, y, l, 'Method vs Method'));
  for (const [x, y, l, same] of OWN_PAIRS) out.push(make(x, y, l, 'Ours vs ours', same));
  for (const [x, y, l] of AGREEMENT_PAIRS) out.push(make(x, y, l, 'Method agreement', false));
  for (const d of descriptors) {
    const m = variant(d.id);
    const bbox = m ? `${m[1]}_bbox[${m[2]}]` : `${d.id}_bbox`;
    if (byId.has(bbox)) out.push(make(bbox, d.id, `${d.label}: computed vs bounding-box estimate`, 'Ours vs ours'));
  }
  return out.filter((p): p is ScatterPair => p !== null);
}

/** The pairs an Agreement chart offers: two measures of the same quantity, in the same unit. */
export function agreementPairs(descriptors: (Named & { unit: string; skewed: boolean })[]): ScatterPair[] {
  return scatterPairs(descriptors).filter((p) => p.same);
}

/** The pair a Scatter shows, in either orientation. */
export function pairIndex(pairs: ScatterPair[], x: string, y: string): number {
  return pairs.findIndex((p) => (p.x === x && p.y === y) || (p.x === y && p.y === x));
}
