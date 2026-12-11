import { categories, labelOf, type Dim } from '@/lib/dims';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import type { Dataset } from '@/lib/types';
import { cn } from '@/lib/utils';
import { choice, PICK_HINT, type ChartProps } from './common';

interface Props extends ChartProps {
  rows: Dim;
  cols: Dim;
  measure: (d: Dataset) => number;
  unit: string;
}

/** A cross-table with shaded cells; each selection's count shows in its colour. A click picks the cell, a second click unpicks it. */
export function Matrix({ datasets, sets, onChoose, marks = [], focus, rows, cols, measure, unit }: Props) {
  const rowKeys = categories(rows, datasets);
  const colKeys = categories(cols, datasets);
  const cell = (r: string, c: string) => datasets.filter((d) => rows.of(d).includes(r) && cols.of(d).includes(c));
  const sum = (ds: Dataset[]) => ds.reduce((a, d) => a + measure(d), 0);
  const total = sum(datasets);
  const max = Math.max(1, ...rowKeys.flatMap((r) => colKeys.map((c) => sum(cell(r, c)))));
  const fmt = unit === 'Datasets' ? fmtCount : fmtCompact;

  return (
    <table className="w-full table-fixed border-separate border-spacing-1 text-sm">
      <thead>
        <tr>
          <th className="w-40" />
          {colKeys.map((c) => (
            <th key={c} title={labelOf(cols, c)} className="pb-1 text-center text-xs font-medium text-muted-foreground">
              {cols.short?.[c] ?? labelOf(cols, c)}
            </th>
          ))}
          <th className="w-20 pb-1 text-right text-xs font-medium text-muted-foreground">Total</th>
        </tr>
      </thead>
      <tbody>
        {rowKeys.map((r) => (
          <tr key={r}>
            <th className="pr-2 text-left text-xs font-medium">{labelOf(rows, r)}</th>
            {colKeys.map((c) => {
              const items = cell(r, c);
              const v = sum(items);
              const shade = v / max;
              const rings = marks.filter(
                (mk) =>
                  (mk.rule.type === 'cells' && mk.rule.rows === rows.key && mk.rule.cols === cols.key && mk.rule.cells.some(([a, b]) => a === r && b === c)) ||
                  (mk.rule.type === 'cats' && ((mk.rule.dim === rows.key && mk.rule.values.includes(r)) || (mk.rule.dim === cols.key && mk.rule.values.includes(c)))),
              );
              return (
                <td key={c} className="p-0">
                  <button
                    disabled={!items.length}
                    onClick={(e) =>
                      onChoose(
                        choice(
                          { type: 'cells', rows: rows.key, cols: cols.key, cells: [[r, c]] },
                          items.map((d) => d.id),
                          `${labelOf(rows, r)} · ${labelOf(cols, c)}`,
                          e,
                        ),
                      )
                    }
                    title={`${labelOf(rows, r)} · ${labelOf(cols, c)}: ${fmt(v)} ${unit} (${pct(v, total)} of all). ${PICK_HINT}`}
                    className={cn(
                      'flex h-12 w-full flex-col items-center justify-center rounded-md tabular-nums transition',
                      items.length ? 'cursor-pointer hover:ring-2 hover:ring-ring' : 'text-muted-foreground/50',
                      focus?.type === 'cells' && focus.rows === rows.key && focus.cols === cols.key && focus.cells.some(([a, b]) => a === r && b === c) && 'ring-2 ring-ring',
                    )}
                    style={{
                      background: `color-mix(in oklab, var(--base-mark) ${Math.round(6 + shade * (sets.length ? 40 : 72))}%, transparent)`,
                      color: !sets.length && shade > 0.55 ? 'var(--background)' : undefined,
                      // One inset ring per selection that picked it, nested A, B, C from the edge.
                      boxShadow: rings.length
                        ? [...rings]
                            .sort((p, q) => p.selection.localeCompare(q.selection))
                            .flatMap((rg, i) => [`inset 0 0 0 ${2 + i * 3}px ${rg.color}`, `inset 0 0 0 ${3 + i * 3}px var(--card)`])
                            .slice(0, -1)
                            .join(', ')
                        : undefined,
                    }}
                  >
                    <span className="text-sm font-medium">{v ? fmt(v) : '0'}</span>
                    {sets.length > 0 && (
                      <span className="flex gap-1 text-[10px] font-semibold">
                        {sets.map((s) => {
                          const n = sum(items.filter((d) => s.members.has(d.id)));
                          return n ? (
                            <span key={s.selection.id} className="rounded px-1 text-white" style={{ background: s.color }}>
                              {s.selection.id} {fmt(n)}
                            </span>
                          ) : null;
                        })}
                      </span>
                    )}
                  </button>
                </td>
              );
            })}
            <td className="pr-1 text-right text-xs tabular-nums text-muted-foreground">
              {fmt(sum(datasets.filter((d) => rows.of(d).includes(r))))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
