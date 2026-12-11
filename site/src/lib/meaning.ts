// Fixed meanings: one colour per platform, Method and the selection, the same on every page.
// Okabe–Ito palette: distinguishable with the common colour-vision deficiencies.

export const PLATFORMS = ['TLS', 'ULS', 'MLS', 'unknown'] as const;

export const PLATFORM_COLOR: Record<string, string> = {
  TLS: '#0072B2',
  ULS: '#E69F00',
  MLS: '#009E73',
  unknown: '#999999',
};

export const PLATFORM_LABEL: Record<string, string> = {
  TLS: 'TLS (terrestrial)',
  ULS: 'ULS (drone)',
  MLS: 'MLS (mobile)',
  unknown: 'Unknown platform',
};

export const METHODS = ['segmentanytree', 'forestmamba', 'raycloudtools'] as const;
export const METHOD_LABEL: Record<string, string> = {
  segmentanytree: 'SegmentAnyTree',
  forestmamba: 'ForestMamba',
  raycloudtools: 'RayCloudTools',
};
export const METHOD_COLOR: Record<string, string> = {
  segmentanytree: '#CC79A7',
  forestmamba: '#56B4E9',
  raycloudtools: '#D55E00',
};


export const LOCATION_LABEL: Record<string, string> = {
  crs_verified_core: 'Verified',
  location_only: 'Approximate',
  no_location: 'No location',
};

export const LOCATION_HELP: Record<string, string> = {
  crs_verified_core: 'The point coordinates were checked against the recorded location (within 1 km).',
  location_only: 'A map location exists but was not checked against the points; it can be kilometres off.',
  no_location: 'No location: the points are in local coordinates.',
};

/** Which Methods a Dataset has, as one category. */
export function methodCombo(methods: string[]): 'both' | 'segmentanytree' | 'forestmamba' | 'none' {
  const sat = methods.includes('segmentanytree');
  const fm = methods.includes('forestmamba');
  if (sat && fm) return 'both';
  if (sat) return 'segmentanytree';
  if (fm) return 'forestmamba';
  return 'none';
}

export const METHOD_COMBO_LABEL: Record<string, string> = {
  both: 'Both Methods',
  segmentanytree: 'SegmentAnyTree only',
  forestmamba: 'ForestMamba only',
  none: 'No Method output',
};

export const METHOD_COMBO_COLOR: Record<string, string> = {
  both: '#6a4c93',
  segmentanytree: METHOD_COLOR.segmentanytree,
  forestmamba: METHOD_COLOR.forestmamba,
  none: '#cbd5e1',
};
