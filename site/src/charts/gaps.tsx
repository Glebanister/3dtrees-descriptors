import { labelOf, type Dim } from '@/lib/dims';
import { fmtCount, pct } from '@/lib/format';
import type { Rule } from '@/lib/selection';
import { fmtRatio } from '@/lib/world';
import { choice, isSelect, MOD, type ChartProps } from './common';

export interface GapRow {
  /** One bin per variable. */
  parts: string[];
  world: number;
  /** Share in what the ranking is against (the Catalog or one selection). */
  ours: number;
  catalog: number;
  setShares: Record<string, number>;
  /** Our Datasets in the bin (Catalog-wide). */
  ids: number[];
}

interface Props extends Omit<ChartProps, 'datasets'> {
  dims: Dim[];
  rows: GapRow[];
  limit: number;
  against: string;
  /** Shown above the table: what the ranking is against. */
  header?: React.ReactNode;
}

/**
 * Bins (or bin pairs) ranked by how much more of the world forest they hold than of our
 * Datasets. A click lists the Datasets in the bin; ⌘-click picks the bin.
 */
export function GapsTable({ dims, rows, limit, against, sets, onChoose, marks = [], header }: Props) {
  const ruleOf = (r: GapRow): Rule =>
    dims.length === 1 ? { type: 'cats', dim: dims[0].key, values: [r.parts[0]] } : { type: 'cells', rows: dims[0].key, cols: dims[1].key, cells: [[r.parts[0], r.parts[1]]] };
  const ringOf = (r: GapRow) =>
    marks.find((mk) =>
      dims.length === 1
        ? mk.rule.type === 'cats' && mk.rule.dim === dims[0].key && mk.rule.values.includes(r.parts[0])
        : mk.rule.type === 'cells' && mk.rule.rows === dims[0].key && mk.rule.cols === dims[1].key && mk.rule.cells.some(([a, b]) => a === r.parts[0] && b === r.parts[1]),
    )?.color;
  const maxGap = Math.max(0.001, ...rows.slice(0, limit).map((r) => r.world - r.ours));
  return (
    <div className="space-y-2">
      <div className="flex min-h-[30px] flex-wrap items-center gap-2">{header}</div>
      {!rows.length ? (
        <p className="text-sm text-muted-foreground">Nothing is under-represented here: every bin holds at least its world share.</p>
      ) : (
        <table className="w-full table-fixed text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {dims.map((d) => (
                <th key={d.key} className="truncate py-1 pr-2 font-medium" title={d.label}>
                  {d.label}
                </th>
              ))}
              <th className="w-16 text-right font-medium">World</th>
              <th className="w-20 text-right font-medium">{against === 'catalog' ? 'Catalog' : `Selection ${against}`}</th>
              <th className="w-16 text-right font-medium">Ratio</th>
              <th className="w-28 pl-3 font-medium">Missing share</th>
              {against !== 'catalog' && <th className="w-20 text-right font-medium">Catalog</th>}
              {sets
                .filter((s) => s.selection.id !== against)
                .map((s) => (
                  <th key={s.selection.id} className="w-14 text-right font-medium" style={{ color: s.color }}>
                    {s.selection.id}
                  </th>
                ))}
              <th className="w-16 text-right font-medium">Datasets</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r) => {
              const ring = ringOf(r);
              const label = r.parts.map((p, i) => labelOf(dims[i], p)).join(' · ');
              return (
                <tr
                  key={r.parts.join('|')}
                  title={`Click to see the Datasets in this bin; ${MOD}-click to pick it.`}
                  onClick={(e) => onChoose({ ...choice(ruleOf(r), r.ids, label, e), select: isSelect(e) })}
                  className="cursor-pointer border-t hover:bg-muted/60"
                  style={ring ? { outline: `2px solid ${ring}`, outlineOffset: -2 } : undefined}
                >
                  {r.parts.map((p, i) => (
                    <td key={i} className="truncate py-1 pr-2" title={labelOf(dims[i], p)}>
                      {labelOf(dims[i], p)}
                    </td>
                  ))}
                  <td className="text-right tabular-nums">{pct(r.world, 1)}</td>
                  <td className={`text-right tabular-nums ${r.ours === 0 ? 'font-medium text-[#D55E00]' : ''}`}>{pct(r.ours, 1)}</td>
                  <td className="text-right tabular-nums">{fmtRatio(r.ours, r.world)}</td>
                  <td className="pl-3">
                    <div className="h-2 rounded-sm bg-[#94a3b8]" style={{ width: `${(100 * (r.world - r.ours)) / maxGap}%` }} />
                  </td>
                  {against !== 'catalog' && <td className="text-right tabular-nums">{pct(r.catalog, 1)}</td>}
                  {sets
                    .filter((s) => s.selection.id !== against)
                    .map((s) => (
                      <td key={s.selection.id} className="text-right tabular-nums" style={{ color: s.color }}>
                        {pct(r.setShares[s.selection.id] ?? 0, 1)}
                      </td>
                    ))}
                  <td className="text-right text-muted-foreground tabular-nums">{fmtCount(r.ids.length)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
