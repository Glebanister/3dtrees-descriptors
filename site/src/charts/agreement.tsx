import { useMemo } from 'react';
import type { Dim } from '@/lib/dims';
import { fmtValue } from '@/lib/format';
import type { Dataset } from '@/lib/types';
import { Scatter } from './scatter';
import type { ChartProps } from './common';

interface Side {
  id: string;
  label: string;
  unit: string;
}

interface Props extends ChartProps {
  a: Side;
  b: Side;
  /** A ÷ B on a log axis (counts, densities); otherwise A − B in their unit. */
  ratio: boolean;
  color: Dim | null;
  height: number;
}

// Below these, a median or a 95% range says more about the few Datasets than about agreement.
export const MIN_MEDIAN = 5;
export const MIN_RANGE = 20;

const X = 'agreement:size';
const Y = 'agreement:gap';

/** Value at quantile q (0–1) of sorted values, interpolated. */
function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
}

/** The typical gap and the range 95% of Datasets fall in, when there are enough of them. */
export function spread(gaps: number[]): { median: number | null; lo: number | null; hi: number | null } {
  const s = [...gaps].sort((p, q) => p - q);
  return {
    median: s.length >= MIN_MEDIAN ? quantile(s, 0.5) : null,
    lo: s.length >= MIN_RANGE ? quantile(s, 0.025) : null,
    hi: s.length >= MIN_RANGE ? quantile(s, 0.975) : null,
  };
}

/** The gap between A and B for one Dataset, or null when it has no value (or a ratio of a value ≤ 0). */
export function gapOf(d: Dataset, a: string, b: string, ratio: boolean): number | null {
  const va = d.values[a];
  const vb = d.values[b];
  if (va == null || vb == null || !Number.isFinite(va) || !Number.isFinite(vb)) return null;
  if (ratio) return va > 0 && vb > 0 ? va / vb : null;
  return va - vb;
}

/**
 * Do two measures of the same thing agree? One point per Dataset: how big the value is (the
 * mean of A and B) against how far apart they are (A ÷ B, or A − B). The lines come from the
 * data: the median gap and the range 95% of Datasets fall in, for every selection too.
 */
export function Agreement({ datasets, sets, a, b, ratio, color, height, ...rest }: Props) {
  const fmtGap = (v: number) => (ratio ? `${fmtValue(v)}×` : `${v > 0 ? '+' : ''}${fmtValue(v, a.unit)}`);
  const word = ratio ? 'ratio' : 'gap';
  const pts = useMemo(
    () =>
      datasets.flatMap((d) => {
        const gap = gapOf(d, a.id, b.id, ratio);
        if (gap === null) return [];
        const size = (d.values[a.id]! + d.values[b.id]!) / 2;
        return ratio && size <= 0 ? [] : [{ ...d, values: { ...d.values, [X]: size, [Y]: gap } }];
      }),
    [datasets, a.id, b.id, ratio],
  );

  const groups = useMemo(
    () => [
      { name: 'All Datasets', color: undefined as string | undefined, gaps: pts.map((d) => d.values[Y]!) },
      ...sets.map((s) => ({ name: `Selection ${s.selection.id}`, color: s.color, gaps: pts.filter((d) => s.members.has(d.id)).map((d) => d.values[Y]!) })),
    ],
    [pts, sets],
  );

  const summary = groups.map((g) => ({ ...g, ...spread(g.gaps) }));
  const say = (g: (typeof summary)[number]) =>
    g.median === null
      ? `${g.name}: too few Datasets (${g.gaps.length}) for a typical ${word}`
      : `${g.name}: typical ${word} ${fmtGap(g.median)}` + (g.lo !== null ? `; 95% within ${fmtGap(g.lo)} to ${fmtGap(g.hi!)}` : '') + ` (${g.gaps.length})`;

  // Dashed where A and B agree (as the Scatter's y = x line); solid the median, dotted the 95% range.
  // With selections, theirs take over and the Catalog keeps only its median.
  const DOT = '1.5 3';
  const withSets = summary.slice(1).some((g) => g.median !== null);
  type Rule = { y: number; color?: string; dash?: string; muted?: boolean; tip: string };
  const rules: Rule[] = [
    { y: ratio ? 1 : 0, dash: '4 3', muted: true, tip: ratio ? '1×: A and B agree' : '0: A and B agree' },
    ...summary.flatMap((g, i): Rule[] => {
      if (g.median === null) return [];
      const tip = say(g);
      if (i === 0 && withSets) return [{ y: g.median, muted: true, tip }];
      return [
        { y: g.median, color: g.color, tip },
        ...(g.lo !== null ? [{ y: g.lo, color: g.color, dash: DOT, tip }, { y: g.hi!, color: g.color, dash: DOT, tip }] : []),
      ];
    }),
  ];

  return (
    <Scatter
      {...rest}
      datasets={pts}
      sets={sets}
      color={color}
      height={height}
      x={{ id: X, label: `Mean of the two`, unit: a.unit }}
      y={{ id: Y, label: ratio ? `${a.label} ÷ ${b.label}` : `${a.label} − ${b.label}`, unit: ratio ? '×' : a.unit }}
      logX={ratio}
      logY={ratio}
      diagonal={false}
      rules={rules}
      tipExtra={(d) => (
        <>
          <div>
            {a.label}: {fmtValue(d.values[a.id], a.unit)}
          </div>
          <div>
            {b.label}: {fmtValue(d.values[b.id], b.unit)}
          </div>
        </>
      )}
      footer={
        <div className="mt-1 space-y-0.5">
          {summary.map((g) => (
            <div key={g.name} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4" style={{ background: g.color ?? 'currentColor' }} />
              {say(g)}
            </div>
          ))}
          <div>Dashed: A and B agree ({ratio ? '1×' : '0'}). Solid: the typical {word} (median). Dotted: the range 95% of Datasets fall in.</div>
        </div>
      }
    />
  );
}
