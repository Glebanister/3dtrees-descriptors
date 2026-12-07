import { useState } from 'react';
import { categories, colorOf, labelOf, type Dim } from '@/lib/dims';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import type { Dataset } from '@/lib/types';
import { choice, localPoint, PICK_HINT, SetCounts, Tip, useWidth, type ChartProps, type TipState } from './common';

interface Props extends ChartProps {
  rows: Dim;
  color: Dim | null;
  measure: (d: Dataset) => number;
  unit: string;
  normalize: boolean;
  top: number;
}

const BASE = 'var(--base-mark)';

/**
 * Horizontal bars, one per category, split by `color`. Each selection adds a thin bar
 * in its colour under the bar it shares.
 */
export function StackedBars({ datasets, sets, onChoose, marks = [], rows, color, measure, unit, normalize, top }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const rowKeys = categories(rows, datasets, top);
  const colorKeys = color ? categories(color, datasets) : [''];
  const sum = (ds: Dataset[]) => ds.reduce((a, d) => a + measure(d), 0);
  const inRow = (r: string) => datasets.filter((d) => rows.of(d).includes(r));
  const totals = rowKeys.map((r) => sum(inRow(r)));
  const max = Math.max(1, ...totals);
  const labelWidth = Math.min(340, Math.max(120, ...rowKeys.map((r) => labelOf(rows, r).length * 6.2)));
  const barArea = Math.max(0, width - labelWidth - 70);
  const setH = 5;
  const rowH = 24 + sets.length * (setH + 1);
  const fmt = unit === 'Datasets' ? fmtCount : fmtCompact;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={width} height={rowKeys.length * rowH} role="img" aria-label="Bar chart">
          {rowKeys.map((r, i) => {
            const items = inRow(r);
            const total = totals[i];
            const scale = normalize ? (total ? barArea / total : 0) : barArea / max;
            const label = labelOf(rows, r);
            let x = labelWidth;
            const rowPick = (e: React.MouseEvent) =>
              onChoose(choice({ type: 'cats', dim: rows.key, values: [r] }, items.map((d) => d.id), label, e));
            const rowTip = (e: React.MouseEvent, title: string, ds: Dataset[]) =>
              setTip({
                ...localPoint(e, ref.current),
                content: (
                  <>
                    <div className="font-medium">{title}</div>
                    <div>
                      {fmt(sum(ds))} {unit} ({pct(sum(ds), total)} of the row)
                    </div>
                    <SetCounts sets={sets} items={ds} />
                    <div className="text-muted-foreground">{PICK_HINT}</div>
                  </>
                ),
              });
            const rowMarks = marks.filter(
              (mk) =>
                (mk.rule.type === 'cats' && mk.rule.dim === rows.key && mk.rule.values.includes(r)) ||
                (mk.rule.type === 'cells' && mk.rule.rows === rows.key && mk.rule.cells.some(([a]) => a === r)),
            );
            return (
              <g key={r} transform={`translate(0, ${i * rowH})`}>
                {rowMarks.map((mk, mi) => (
                  <rect
                    key={mi}
                    x={labelWidth - 4 - mi * 4}
                    y={2}
                    width={3}
                    height={rowH - 4}
                    fill={mk.pending ? 'none' : mk.color}
                    stroke={mk.pending ? 'var(--foreground)' : 'none'}
                    strokeDasharray={mk.pending ? '2 2' : undefined}
                    pointerEvents="none"
                  >
                    <title>{mk.pending ? 'Being picked' : 'Picked here'}</title>
                  </rect>
                ))}
                <text
                  x={labelWidth - 10 - rowMarks.length * 4}
                  y={12}
                  dy="0.35em"
                  textAnchor="end"
                  className="cursor-pointer fill-foreground text-xs hover:underline"
                  onClick={rowPick}
                >
                  {label.length > 52 ? `${label.slice(0, 51)}…` : label}
                  <title>{label}</title>
                </text>
                {colorKeys.map((ck, ci) => {
                  const seg = color ? items.filter((d) => color.of(d).includes(ck)) : items;
                  const w = sum(seg) * scale;
                  const sx = x;
                  x += w;
                  if (w <= 0) return null;
                  return (
                    <rect
                      key={ck}
                      x={sx}
                      y={3}
                      width={Math.max(w - 1, 0.5)}
                      height={18}
                      fill={color ? colorOf(color, ck, ci) : BASE}
                      opacity={sets.length ? 0.5 : 0.9}
                      className="cursor-pointer hover:opacity-100"
                      onClick={(e) =>
                        color
                          ? onChoose(
                              choice(
                                { type: 'cells', rows: rows.key, cols: color.key, cells: [[r, ck]] },
                                seg.map((d) => d.id),
                                `${label} · ${labelOf(color, ck)}`,
                                e,
                              ),
                            )
                          : rowPick(e)
                      }
                      onMouseMove={(e) => rowTip(e, color ? `${label} · ${labelOf(color, ck)}` : label, seg)}
                    />
                  );
                })}
                {sets.map((s, si) => {
                  const n = sum(items.filter((d) => s.members.has(d.id)));
                  return n ? (
                    <rect
                      key={s.selection.id}
                      x={labelWidth}
                      y={23 + si * (setH + 1)}
                      width={Math.max(1, n * scale)}
                      height={setH}
                      fill={s.color}
                      pointerEvents="none"
                    />
                  ) : null;
                })}
                <text x={labelWidth + total * scale + 6} y={12} dy="0.35em" className="fill-muted-foreground text-xs tabular-nums">
                  {fmt(normalize ? items.length : total)}
                  {sets.map((s) => {
                    const n = items.filter((d) => s.members.has(d.id)).length;
                    return n ? (
                      <tspan key={s.selection.id} fill={s.color} dx={6}>
                        {s.selection.id} {fmtCount(n)}
                      </tspan>
                    ) : null;
                  })}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}
