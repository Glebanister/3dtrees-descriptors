import { useState } from 'react';
import type { Dataset } from '@/lib/types';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import { SELECTED_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';
import { localPoint, selectMode, SELECT_HINT, Tip, useWidth, type TipState } from './common';

export interface BarSegment {
  key: string;
  label: string;
  color: string;
  datasets: Dataset[];
}

export interface BarRow {
  key: string;
  label: string;
  /** Full label, when `label` is shortened. */
  title?: string;
  segments: BarSegment[];
}

interface Props {
  rows: BarRow[];
  /** How much one Dataset weighs: 1 for counts, its area for area shares. */
  measure?: (d: Dataset) => number;
  unit?: string;
  /** Bars as shares of each row (100% wide), not absolute. */
  normalize?: boolean;
  labelWidth?: number;
}

/** Horizontal stacked bars. Every segment is clickable and selects its Datasets. */
export function StackedBars({ rows, measure = () => 1, unit = 'Datasets', normalize = false, labelWidth = 150 }: Props) {
  const { selected, setSelection } = useExplore();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);

  const sum = (ds: Dataset[]) => ds.reduce((a, d) => a + measure(d), 0);
  const totals = rows.map((r) => r.segments.reduce((a, s) => a + sum(s.datasets), 0));
  const max = Math.max(1, ...totals);
  const barArea = Math.max(0, width - labelWidth - 70);
  const rowH = 26;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={width} height={rows.length * rowH} role="img" aria-label="Stacked bar chart">
          {rows.map((row, i) => {
            const total = totals[i];
            const scale = normalize ? (total ? barArea / total : 0) : barArea / max;
            let x = labelWidth;
            const selectedMeasure = selected.size
              ? sum(row.segments.flatMap((s) => s.datasets.filter((d) => selected.has(d.id))))
              : 0;
            return (
              <g key={row.key} transform={`translate(0, ${i * rowH})`}>
                <text x={labelWidth - 8} y={rowH / 2} dy="0.35em" textAnchor="end" className="fill-foreground text-xs">
                  {row.label}
                  {row.title && <title>{row.title}</title>}
                </text>
                {row.segments.map((seg) => {
                  const v = sum(seg.datasets);
                  const w = v * scale;
                  const sx = x;
                  x += w;
                  if (w <= 0) return null;
                  return (
                    <rect
                      key={seg.key}
                      x={sx}
                      y={4}
                      width={Math.max(w - 1, 0.5)}
                      height={rowH - 8}
                      fill={seg.color}
                      opacity={selected.size ? 0.45 : 0.9}
                      className="cursor-pointer hover:opacity-100"
                      onClick={(e) => setSelection(seg.datasets.map((d) => d.id), selectMode(e))}
                      onMouseMove={(e) =>
                        setTip({
                          ...localPoint(e, ref.current),
                          content: (
                            <>
                              <div className="font-medium">
                                {row.label} · {seg.label}
                              </div>
                              <div>
                                {unit === 'Datasets' ? fmtCount(v) : fmtCompact(v)} {unit} ({pct(v, total)} of the row)
                              </div>
                              <div className="text-muted-foreground">{SELECT_HINT}</div>
                            </>
                          ),
                        })
                      }
                    />
                  );
                })}
                {selectedMeasure > 0 && (
                  <rect
                    x={labelWidth}
                    y={rowH - 5}
                    width={selectedMeasure * scale}
                    height={3}
                    fill={SELECTED_COLOR}
                    pointerEvents="none"
                  >
                    <title>Selected</title>
                  </rect>
                )}
                <text x={x + 6} y={rowH / 2} dy="0.35em" className="fill-muted-foreground text-xs tabular-nums">
                  {normalize ? fmtCount(row.segments.reduce((a, s) => a + s.datasets.length, 0)) : unit === 'Datasets' ? fmtCount(total) : fmtCompact(total)}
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
