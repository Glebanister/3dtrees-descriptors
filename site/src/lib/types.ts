export type Basis = 'acquisition' | 'geometric' | 'method' | 'external' | 'reference';

export interface DescriptorDef {
  id: string;
  label: string;
  unit: string;
  basis: Basis;
  category: string;
  skewed: boolean;
  /** Reference descriptors: the maps they are read from (keys of source_records). */
  sources?: string[];
  source_records?: Record<string, SourceRecord>;
}

/** Where a reference map comes from. */
export interface SourceRecord {
  name: string;
  citation: string;
  doi?: string;
  url: string;
  licence: string;
  /** The Earth Engine asset the snapshot's run read. */
  asset?: string;
}

export type LocationTier = 'crs_verified_core' | 'location_only' | 'no_location';

export interface Dataset {
  id: number;
  uuid: string;
  title: string | null;
  collection: string | null;
  collection_id: number | null;
  description: string;
  authors: string | null;
  license: string | null;
  acquisition_date: string | null;
  platform: string;
  sensor: string | null;
  scan_pattern: string | null;
  lon: number | null;
  lat: number | null;
  location_tier: LocationTier;
  location_quality: string | null;
  coordinate_accuracy: string | null;
  crs_validation: string | null;
  methods: string[];
  research_grade: boolean;
  audit_grade: string | null;
  tags: string[];
  preprocessing: string[];
  copc_size_bytes: number | null;
  package: string;
  /** From the live 3Dtrees catalogue (snapshots built with enrich_catalog.py). */
  biome?: string | null;
  ecoregion?: string | null;
  country?: string | null;
  admin_1?: string | null;
  admin_2?: string | null;
  location_source?: string | null;
  product_types?: string[];
  deliveries?: string[];
  funders?: string[];
  in_live_catalogue?: boolean;
  values: Record<string, number | null>;
  status: Record<string, string>;
  /** World reference maps read at the footprint (snapshots built with references/compare.py). */
  reference?: DatasetReference;
}

export interface DatasetReference {
  approximate: boolean | null;
  /** LiDAR vs ETH canopy height p95: "suspect" when they disagree a lot. */
  location_check?: 'ok' | 'suspect' | null;
  /** Variable id -> bin label, the same labels as the world table's `order`. */
  bins?: Record<string, string>;
}

export interface WorldVariable {
  id: string;
  label: string;
  /** The map it is read from. */
  reference: string;
  /** Key into WorldTable.sources. */
  source?: string;
  unit: string;
  numeric: boolean;
  /** Bin labels; world codes index into it. */
  order: string[];
}

/** The world forest sample: one bin code per point and variable (-1 = no value). */
export interface WorldTable {
  points: number;
  forest_definition: string;
  /** What the world sample itself rests on (keys into `sources`). */
  forest_sources?: string[];
  sources?: Record<string, SourceRecord>;
  variables: WorldVariable[];
  codes: Record<string, number[]>;
  /** AlphaEarth, per world point in the same order; absent in snapshots built without it. */
  alphaearth?: AlphaEarthWorld;
}

/** The coverage raster: 8-bit grey + alpha PNG in plate carrée, grey / 255 × max_distance = distance. */
export interface CoverageRaster {
  file: string;
  year: number;
  deg: number;
  west: number;
  north: number;
  width: number;
  height: number;
  max_distance: number;
}

export interface AlphaEarthWorld {
  k: number;
  /** UMAP position per world point (null when it had no embedding). */
  xy: ([number, number] | null)[];
  /** Cosine distance from each world point to our nearest Dataset. */
  coverage: (number | null)[];
  /** Closer than this counts as covered (95th percentile of our own nearest-neighbour distances). */
  coverage_threshold: number;
  world_covered_share: number;
  raster?: CoverageRaster;
  /** Reach thresholds (cosine distance) by name. */
  reach?: Record<'close' | 'medium' | 'far', number>;
  /** k-means types: readable label and what the reference maps say about their world forest. */
  types?: AlphaEarthType[];
  /** The neighbour pairs file; see lib/coverage.ts. */
  neighbours?: { file: string; points: number; pairs: number; max_distance: number; datasets: number[] };
}

export interface AlphaEarthType {
  /** e.g. "03 · Boreal · −2 °C · 480 mm · 14 m"; the same string as the type's bin in world.json. */
  label: string;
  world_share: number;
  /** Top entries with their share of the type's world points. */
  biomes: [string, number][];
  regions: [string, number][];
  countries: [string, number][];
  medians: Record<'temp_mean_c' | 'precip_mm' | 'canopy_height' | 'tree_cover' | 'elevation_m', number | null>;
  /** Median position in AlphaEarth space. */
  center: [number, number] | null;
}

export interface SnapshotData {
  descriptors: DescriptorDef[];
  datasets: Dataset[];
}

export interface SnapshotInfo {
  id: string;
  created_at: string;
  dataset_count: number;
  builder: string;
}

export interface SnapshotList {
  current: string | null;
  snapshots: SnapshotInfo[];
}
