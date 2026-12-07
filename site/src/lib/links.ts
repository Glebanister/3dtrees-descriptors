import type { Dataset } from './types';

export const WEBSITE = 'https://3dtrees.earth';

/** The Dataset's page on 3dtrees.earth, with its viewer. */
export function datasetUrl(id: number): string {
  return `${WEBSITE}/datasets/${id}`;
}

const WEBSITE_PLATFORMS = new Set(['TLS', 'ULS', 'MLS']);

/**
 * The 3dtrees.earth catalog filtered as closely as its URL allows: by the platform, collection and
 * acquisition years these Datasets share. 3dtrees.earth cannot filter by a list of ids, so the
 * result can hold more Datasets than the block. Null when nothing is shared.
 */
export function catalogUrl(datasets: Dataset[]): { url: string; filters: string[] } | null {
  if (!datasets.length) return null;
  const params = new URLSearchParams({ view: 'table' });
  const filters: string[] = [];

  const platforms = new Set(datasets.map((d) => d.platform));
  if (platforms.size === 1) {
    const [p] = platforms;
    if (WEBSITE_PLATFORMS.has(p)) {
      params.set('platform', p);
      filters.push(p);
    }
  }
  const collections = new Set(datasets.map((d) => d.collection_id));
  if (collections.size === 1) {
    const [c] = collections;
    if (c != null) {
      params.set('collection', String(c));
      filters.push('its collection');
    }
  }
  const years = datasets.map((d) => d.values.acquisition_year).filter((y): y is number => y != null);
  if (years.length === datasets.length) {
    const lo = Math.min(...years);
    const hi = Math.max(...years);
    if (hi - lo <= 2) {
      params.set('acquired_from', `${lo}-01-01`);
      params.set('acquired_to', `${hi}-12-31`);
      filters.push(lo === hi ? `acquired ${lo}` : `acquired ${lo}–${hi}`);
    }
  }
  if (!filters.length) return null;
  return { url: `${WEBSITE}/map?${params.toString()}`, filters };
}
