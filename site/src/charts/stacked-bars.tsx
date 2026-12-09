import { useState } from 'react';
import { categories, colorOf, labelOf, type Dim } from '@/lib/dims';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import { SELECTION_IDS } from '@/lib/selection';
import type { Dataset } from '@/lib/types';
import { choice, litCategories, litOpacity, localPoint, PICK_HINT, SetCounts, Tip, useWidth, type ChartProps, type TipState } from './common';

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
export function StackedBars({ datasets, sets, onChoose, marks = [], focus, rows, color, measure, unit, normalize, top }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const rowKeys = categories(rows, datasets, top);
  const colorKeys = color ? categories(color, datasets) : [''];
  const lit = litCategories(focus, color?.key);
  const sum = (ds: Dataset[]) => ds.reduce((a, d) => a + measure(d), 0);
  const inRow = (r: string) => datasets.filter((d) => rows.of(d).includes(r));
  const totals = rowKeys.map((r) => sum(inRow(r)));
  const max = Math.max(1, ...totals);
  const labelWidth = Math.min(340, Math.max(120, ...rowKeys.map((r) => labelOf(rows, r).length * 6.2)));
  const barArea = Math.max(0, width - labelWidth - 70);
  const setH = 4;
  // Room for every possible selection, so rows do not move when one appears.
  const rowH = 24 + SELECTION_IDS.length * (setH + 1);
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
            // Segments first, so a picked one can get its ring.
            let at = labelWidth;
            const segs = colorKeys.map((ck, ci) => {
              const seg = color ? items.filter((d) => color.of(d).includes(ck)) : items;
              const w = sum(seg) * scale;
              const sx = at;
              at += w;
              return { ck, ci, seg, sx, w };
            });
            const rings = marks.flatMap((mk) => {
              // A legend pick: every segment of that colour.
              if (mk.rule.type === 'cats' && color && mk.rule.dim === color.key)
                return segs.filter((g) => g.w > 0 && (mk.rule as { values: string[] }).values.includes(g.ck)).map((g) => ({ color: mk.color, k: SELECTION_IDS.indexOf(mk.selection), x: g.sx, w: g.w }));
              if (mk.rule.type === 'cats' && mk.rule.dim === rows.key && mk.rule.values.includes(r)) return [{ color: mk.color, k: SELECTION_IDS.indexOf(mk.selection), x: labelWidth, w: total * scale }];
              if (mk.rule.type === 'cells' && mk.rule.rows === rows.key && color && mk.rule.cols === color.key)
                return segs.filter((g) => g.w > 0 && (mk.rule as { cells: [string, string][] }).cells.some(([a, c]) => a === r && c === g.ck)).map((g) => ({ color: mk.color, k: SELECTION_IDS.indexOf(mk.selection), x: g.sx, w: g.w }));
              return [];
            });
            return (
              <g key={r} transform={`translate(0, ${i * rowH})`}>
                <text
                  x={labelWidth - 8}
                  y={12}
                  dy="0.35em"
                  textAnchor="end"
                  className="cursor-pointer fill-foreground text-xs hover:underline"
                  onClick={rowPick}
                >
                  {label.length > 52 ? `${label.slice(0, 51)}…` : label}
                  <title>{label}</title>
                </text>
                {segs.map(({ ck, ci, seg, sx, w }) => {
                  if (w <= 0) return null;
                  return (
                    <rect
                      key={ck}
                      x={sx}
                      y={3}
                      width={Math.max(w - 1, 0.5)}
                      height={18}
                      fill={color ? colorOf(color, ck, ci) : BASE}
                      opacity={
                        lit
                          ? litOpacity(lit, ck, 1)
                          : (focus?.type === 'cats' && focus.dim === rows.key && focus.values.includes(r)) ||
                        (focus?.type === 'cells' && focus.rows === rows.key && focus.cells.some(([a, c]) => a === r && (!color || c === ck)))
                          ? 1
                          : sets.length
                            ? 0.5
                            : 0.9
                      }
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
                      onMouseLeave={() => setTip(null)}
                    />
                  );
                })}
                {rings.map((g, gi) => (
                  <rect key={`ring${gi}`} x={g.x - 2 + g.k * 3} y={1 + g.k * 3} width={Math.max(2, g.w + 3 - g.k * 6)} height={Math.max(2, 22 - g.k * 6)} rx={3} fill="none" stroke={g.color} strokeWidth={2} pointerEvents="none" />
                ))}
                {sets.map((s) => {
                  const n = sum(items.filter((d) => s.members.has(d.id)));
                  return n ? (
                    <rect
                      key={s.selection.id}
                      x={labelWidth}
                      y={23 + SELECTION_IDS.indexOf(s.selection.id) * (setH + 1)}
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
