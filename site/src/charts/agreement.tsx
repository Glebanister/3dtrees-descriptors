import { useMemo } from 'react';
import type { Dim } from '@/lib/dims';
import { fmtValue } from '@/lib/format';
import { gapOf, partOf, type GapPart } from '@/lib/agreement';
import { gapText, type Rule as Pick } from '@/lib/selection';
import { cn } from '@/lib/utils';
import { Scatter } from './scatter';
import { choice, MOD, type ChartProps } from './common';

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

/**
 * Do two measures of the same thing agree? One point per Dataset: how big the value is (the
 * mean of A and B) against how far apart they are (A ÷ B, or A − B). The lines come from the
 * data: the median gap and the range 95% of Datasets fall in, for every selection too.
 */
export function Agreement({ datasets, sets, a, b, ratio, color, height, marks = [], focus, onChoose, onHover }: Props) {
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
  // With selections, theirs are drawn in their colours and the Catalog's turn grey: its range
  // stays, since that is what the parts below pick against.
  const DOT = '1.5 3';
  const withSets = summary.slice(1).some((g) => g.median !== null);
  const all = summary[0];
  type Rule = { y: number; color?: string; dash?: string; muted?: boolean; tip: string };
  const rules: Rule[] = [
    { y: ratio ? 1 : 0, dash: '4 3', muted: true, tip: ratio ? '1×: A and B agree' : '0: A and B agree' },
    ...summary.flatMap((g, i): Rule[] => {
      if (g.median === null) return [];
      const tip = say(g);
      const muted = i === 0 && withSets;
      return [
        { y: g.median, color: g.color, muted, tip },
        ...(g.lo !== null ? [{ y: g.lo, color: g.color, dash: DOT, muted, tip }, { y: g.hi!, color: g.color, dash: DOT, muted, tip }] : []),
      ];
    }),
  ];

  // The parts of the Catalog's 95% range, to see or pick like a legend entry.
  const parts: { key: string; label: string; parts: GapPart[] }[] =
    all.lo === null
      ? []
      : [
          { key: 'below', label: `Below ${fmtGap(all.lo)}`, parts: ['below'] },
          { key: 'within', label: 'Within', parts: ['within'] },
          { key: 'above', label: `Above ${fmtGap(all.hi!)}`, parts: ['above'] },
          { key: 'outside', label: 'Outside', parts: ['below', 'above'] },
        ];
  const ruleOf = (p: GapPart[]): Pick => ({ type: 'gap', a: a.id, b: b.id, ratio, lo: all.lo!, hi: all.hi!, parts: p });
  const ringOf = (p: GapPart[]) =>
    marks.find((m) => m.rule.type === 'gap' && m.rule.a === a.id && m.rule.b === b.id && m.rule.ratio === ratio && p.every((x) => (m.rule as { parts: GapPart[] }).parts.includes(x)))?.color;
  const lit = focus?.type === 'gap' && focus.a === a.id && focus.b === b.id ? focus.parts : null;

  return (
    <Scatter
      marks={marks}
      focus={focus}
      onChoose={onChoose}
      onHover={onHover}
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
          {parts.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
              <span>Against the range of all Datasets:</span>
              {parts.map((p) => {
                const rule = ruleOf(p.parts);
                const ids = pts.filter((d) => p.parts.includes(partOf(d.values[Y]!, all.lo!, all.hi!))).map((d) => d.id);
                const ring = ringOf(p.parts);
                return (
                  <button
                    key={p.key}
                    type="button"
                    className={cn('inline-flex items-center gap-1.5 rounded px-1 hover:bg-muted hover:text-foreground', lit && p.parts.every((x) => lit.includes(x)) && lit.length === p.parts.length && 'bg-muted text-foreground')}
                    style={ring ? { boxShadow: `0 0 0 2px ${ring}` } : undefined}
                    title={`Click to see these ${ids.length}; ${MOD}-click to pick them`}
                    onMouseEnter={() => onHover?.(rule)}
                    onMouseLeave={() => onHover?.(null)}
                    onClick={(e) => onChoose(choice(rule, ids, `${ratio ? `${a.label} ÷ ${b.label}` : `${a.label} − ${b.label}`}: ${gapText(p.parts, all.lo!, all.hi!, ratio, a.unit)}`, e))}
                  >
                    {p.label}
                    <span className="tabular-nums opacity-70">{ids.length}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div>
            Dashed: A and B agree ({ratio ? '1×' : '0'}). Solid: the typical {word} (median). Dotted: the range 95% of Datasets fall in. Click a part to see its
            Datasets, {MOD}-click to pick it; {MOD}-drag to lasso points.
          </div>
        </div>
      }
    />
  );
}
