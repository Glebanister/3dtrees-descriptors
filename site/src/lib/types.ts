export type Basis = 'acquisition' | 'geometric' | 'method' | 'external';

export interface DescriptorDef {
  id: string;
  label: string;
  unit: string;
  basis: Basis;
  category: string;
  skewed: boolean;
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
