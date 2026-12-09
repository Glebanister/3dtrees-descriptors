// How far two measures of the same thing are apart, per Dataset: shared by the Agreement
// chart and by its picks (the `gap` rule), so both always mean the same.

import type { Dataset } from './types';

/** Where a gap sits against a 95% range: under it, inside it (ends included), over it. */
export type GapPart = 'below' | 'within' | 'above';
export const GAP_PARTS: GapPart[] = ['below', 'within', 'above'];

/** A ÷ B (`ratio`) or A − B for one Dataset; null without both values, or for a ratio of a value ≤ 0. */
export function gapOf(d: Dataset, a: string, b: string, ratio: boolean): number | null {
  const va = d.values[a];
  const vb = d.values[b];
  if (va == null || vb == null || !Number.isFinite(va) || !Number.isFinite(vb)) return null;
  if (ratio) return va > 0 && vb > 0 ? va / vb : null;
  return va - vb;
}

export function partOf(gap: number, lo: number, hi: number): GapPart {
  return gap < lo ? 'below' : gap > hi ? 'above' : 'within';
}
