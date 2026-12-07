import type { Dataset } from './types';

/**
 * Robust outlier rule: |value − platform median| > 5 × scaled MAD, on log values for skewed descriptors.
 * Strict on purpose: platforms mix plots, single trees and whole flights, so their spread is wide.
 */
export const OUTLIER_Z = 5;

/** Skewed descriptors the first snapshot did not mark as skewed. */
export const SKEWED_OVERRIDE = new Set(['height_range_m']);

/** Plain-language warnings for one Dataset. Facts, not judgements. */
export function datasetWarnings(d: Dataset): string[] {
  const w: string[] = [];
  if (d.location_tier === 'location_only') w.push('Approximate location: it can be kilometres off.');
  if (d.location_tier === 'no_location') w.push('No location: the points are in local coordinates.');
  if (d.platform === 'unknown') w.push('Platform unknown.');
  const h = d.values.height_range_m;
  if (h != null && h > 300) w.push(`Height range of ${Math.round(h)} m: probably stray points far above or below the rest.`);
  if (d.tags.includes('noisy')) w.push('Tagged as noisy in the audit.');
  if (d.tags.includes('low_point_density')) w.push('Tagged as low point density in the audit.');
  if (d.tags.includes('man_made_structures')) w.push('Contains man-made structures (audit tag).');
  for (const m of d.methods) {
    if (d.values[`tree_count[${m}]`] === 0) w.push(`${m === 'segmentanytree' ? 'SegmentAnyTree' : 'ForestMamba'} found no trees.`);
  }
  return w;
}

export interface Outlier {
  dataset: Dataset;
  descriptor: string;
  value: number;
  z: number;
  typicalLow: number;
  typicalHigh: number;
}

/** Descriptors that outlier detection skips: coarse audit estimates in 5% steps. */
const NOT_FOR_OUTLIERS = new Set(['canopy_occlusion_percent', 'understory_occlusion_percent', 'acquisition_year']);

/** Outliers per non-Method descriptor within each platform. */
export function findOutliers(
  datasets: Dataset[],
  all: { id: string; skewed: boolean; basis: string }[],
): Outlier[] {
  const descriptors = all.filter((d) => d.basis !== 'method' && !NOT_FOR_OUTLIERS.has(d.id));
  const out: Outlier[] = [];
  const platforms = [...new Set(datasets.map((d) => d.platform))];
  for (const desc of descriptors) {
    const skewed = desc.skewed || SKEWED_OVERRIDE.has(desc.id);
    const t = (v: number) => (skewed ? Math.log10(v) : v);
    const inv = (v: number) => (skewed ? 10 ** v : v);
    for (const p of platforms) {
      const items = datasets.filter((d) => {
        const v = d.values[desc.id];
        return d.platform === p && v != null && Number.isFinite(v) && (!skewed || v > 0);
      });
      if (items.length < 20) continue;
      const vals = items.map((d) => t(d.values[desc.id]!)).sort((a, b) => a - b);
      const med = vals[vals.length >> 1];
      const dev = vals.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
      const mad = 1.4826 * dev[dev.length >> 1];
      if (!mad) continue;
      for (const d of items) {
        const z = (t(d.values[desc.id]!) - med) / mad;
        if (Math.abs(z) > OUTLIER_Z) {
          out.push({
            dataset: d,
            descriptor: desc.id,
            value: d.values[desc.id]!,
            z,
            typicalLow: inv(med - 2 * mad),
            typicalHigh: inv(med + 2 * mad),
          });
        }
      }
    }
  }
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}
