import type { Dataset } from '@/lib/types';
import { fmtCompact, fmtCount, pct } from '@/lib/format';
import { SELECTED_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';
import { cn } from '@/lib/utils';
import { selectMode } from './common';

interface Axis {
  key: string;
  label: string;
  help?: string;
}

interface Props {
  datasets: Dataset[];
  rows: Axis[];
  cols: Axis[];
  row: (d: Dataset) => string;
  col: (d: Dataset) => string;
  measure?: (d: Dataset) => number;
  unit?: string;
}

/** A cross-table with shaded cells. A cell click selects its Datasets. */
export function Matrix({ datasets, rows, cols, row, col, measure = () => 1, unit = 'Datasets' }: Props) {
  const { selected, setSelection } = useExplore();
  const cells = new Map<string, Dataset[]>();
  for (const d of datasets) {
    const k = `${row(d)}|${col(d)}`;
    const list = cells.get(k);
    if (list) list.push(d);
    else cells.set(k, [d]);
  }
  const sum = (ds: Dataset[] = []) => ds.reduce((a, d) => a + measure(d), 0);
  const total = sum(datasets);
  const max = Math.max(1, ...[...cells.values()].map(sum));
  const fmt = unit === 'Datasets' ? fmtCount : fmtCompact;

  return (
    <table className="w-full table-fixed border-separate border-spacing-1 text-sm">
      <thead>
        <tr>
          <th className="w-40" />
          {cols.map((c) => (
            <th key={c.key} title={c.help} className="pb-1 text-center text-xs font-medium text-muted-foreground">
              {c.label}
            </th>
          ))}
          <th className="w-20 pb-1 text-right text-xs font-medium text-muted-foreground">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const rowItems = datasets.filter((d) => row(d) === r.key);
          return (
            <tr key={r.key}>
              <th title={r.help} className="pr-2 text-left text-xs font-medium">
                {r.label}
              </th>
              {cols.map((c) => {
                const items = cells.get(`${r.key}|${c.key}`) ?? [];
                const v = sum(items);
                const nSel = selected.size ? items.filter((d) => selected.has(d.id)).length : 0;
                const shade = v / max;
                return (
                  <td key={c.key} className="p-0">
                    <button
                      disabled={!items.length}
                      onClick={(e) => setSelection(items.map((d) => d.id), selectMode(e))}
                      title={`${r.label} · ${c.label}: ${fmt(v)} ${unit} (${pct(v, total)} of all). Click to select.`}
                      className={cn(
                        'relative flex h-11 w-full flex-col items-center justify-center rounded-md tabular-nums transition',
                        items.length ? 'cursor-pointer hover:ring-2 hover:ring-ring' : 'text-muted-foreground/50',
                      )}
                      style={{
                        background: `color-mix(in oklab, var(--chart-3) ${Math.round(8 + shade * 72)}%, transparent)`,
                        color: shade > 0.55 ? 'white' : undefined,
                        outline: nSel ? `2px solid ${SELECTED_COLOR}` : undefined,
                      }}
                    >
                      <span className="text-sm font-medium">{v ? fmt(v) : '0'}</span>
                      {nSel > 0 && <span className="text-[10px] opacity-90">{fmtCount(nSel)} sel.</span>}
                    </button>
                  </td>
                );
              })}
              <td className="pr-1 text-right text-xs tabular-nums text-muted-foreground">{fmt(sum(rowItems))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
