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
/** For narrow places (table column headers); the full name goes in the tooltip. */
export const METHOD_SHORT: Record<string, string> = {
  segmentanytree: 'SAT',
  forestmamba: 'FM',
  raycloudtools: 'RCT',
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

/**
 * Which Methods a Dataset has, as one category: the Methods in METHODS order joined by `+`
 * (`segmentanytree+forestmamba`), or `none`. Works for any number of Methods.
 */
export function methodCombo(methods: string[]): string {
  const known = METHODS.filter((m) => methods.includes(m));
  return known.length ? known.join('+') : 'none';
}

/** Every combination of the Methods, most Methods first, then in METHODS order. */
export const METHOD_COMBOS: string[] = (() => {
  const out: string[][] = [];
  for (let mask = 1; mask < 1 << METHODS.length; mask++) out.push(METHODS.filter((_, i) => mask & (1 << i)));
  const rank = (c: string[]) => c.map((m) => METHODS.indexOf(m as never));
  const byOrder = (a: string[], b: string[]) => {
    const [ra, rb] = [rank(a), rank(b)];
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return 0;
  };
  out.sort((a, b) => b.length - a.length || byOrder(a, b));
  return [...out.map((c) => c.join('+')), 'none'];
})();

export const METHOD_COMBO_LABEL: Record<string, string> = Object.fromEntries(
  METHOD_COMBOS.map((k) => {
    const ms = k === 'none' ? [] : k.split('+');
    const label = ms.length === 0 ? 'No Method output' : ms.length === 1 ? `${METHOD_LABEL[ms[0]]} only` : ms.map((m) => METHOD_LABEL[m]).join(' + ');
    return [k, label];
  }),
);

export const METHOD_COMBO_SHORT: Record<string, string> = Object.fromEntries(
  METHOD_COMBOS.map((k) => {
    const ms = k === 'none' ? [] : k.split('+');
    return [k, ms.length === 0 ? 'None' : ms.length === 1 ? `${METHOD_SHORT[ms[0]]} only` : ms.map((m) => METHOD_SHORT[m]).join(' + ')];
  }),
);

// One Method: its own colour. Several: purples, the darkest for every Method; the pairs get
// their own shades in METHOD_COMBOS order.
const PAIR_SHADES = ['#6a4c93', '#9b7fc4', '#b8a1d9', '#5b3f8c', '#c7b3e3', '#7d61a8'];
export const METHOD_COMBO_COLOR: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  let pair = 0;
  for (const k of METHOD_COMBOS) {
    const ms = k === 'none' ? [] : k.split('+');
    out[k] =
      ms.length === 0 ? '#cbd5e1' : ms.length === 1 ? METHOD_COLOR[ms[0]] : ms.length === METHODS.length ? '#3f2a5c' : PAIR_SHADES[pair++ % PAIR_SHADES.length];
  }
  return out;
})();

/** Old links (two-Method site) name `both`: SegmentAnyTree and ForestMamba, whatever else ran. */
export function legacyComboMatches(value: string, methods: string[]): boolean | null {
  if (value === 'both') return methods.includes('segmentanytree') && methods.includes('forestmamba');
  return null;
}
