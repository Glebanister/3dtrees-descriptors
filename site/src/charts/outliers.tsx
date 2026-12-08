import { getDim, type DimKey } from '@/lib/dims';
import { fmtValue, plural } from '@/lib/format';
import type { Outlier } from '@/lib/quality';
import type { DescriptorDef } from '@/lib/types';
import { useExplore } from '@/state/explore';
import { choice, PICK_HINT, type ChartProps } from './common';

interface Props extends Omit<ChartProps, 'datasets'> {
  /** The rows to list: already narrowed to the selections when there are any. */
  outliers: Outlier[];
  descriptors: DescriptorDef[];
  baseline: DimKey | null;
  limit: number;
  /** Shown above the table: which Datasets the rows come from. */
  header?: React.ReactNode;
}

/**
 * Outlier values as a table. A row works like a bar: a click picks its Dataset for the
 * active selection (a ring shows it), a second click takes it out; the name opens the card.
 */
export function OutlierTable({ outliers, descriptors, baseline, limit, sets, onChoose, marks = [], header }: Props) {
  const { openCard } = useExplore();
  const ids = [...new Set(outliers.map((o) => o.dataset.id))];
  const ringOf = (id: number) => marks.find((mk) => mk.rule.type === 'ids' && mk.rule.ids.includes(id))?.color;
  const allPicked = ids.length > 0 && ids.every((id) => ringOf(id));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {header}
        {ids.length > 0 && (
          <button
            onClick={(e) => onChoose({ ...choice({ type: 'ids', ids }, ids, `${plural(ids.length, 'Dataset')} with outliers`, e), widen: true })}
            className="rounded-md border px-2 py-1 text-xs hover:bg-muted"
          >
            {allPicked ? `Unpick all ${plural(ids.length, 'Dataset')}` : `Pick all ${plural(ids.length, 'Dataset')}`}
          </button>
        )}
      </div>
      {!outliers.length ? (
        <p className="text-sm text-muted-foreground">No outliers here at this threshold.</p>
      ) : (
        <table className="w-full table-fixed text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-8" />
              <th className="py-1 font-medium">Dataset</th>
              <th className="w-28 font-medium">{baseline ? getDim(baseline).label : 'Platform'}</th>
              <th className="w-32 font-medium">Descriptor</th>
              <th className="w-32 text-right font-medium">Value</th>
              <th className="w-52 pl-2 text-right font-medium">Typical {baseline ? `for the ${getDim(baseline).label.toLowerCase()}` : 'overall'}</th>
            </tr>
          </thead>
          <tbody>
            {outliers.slice(0, limit).map((o) => {
              const desc = descriptors.find((x) => x.id === o.descriptor);
              const group = baseline ? (getDim(baseline).of(o.dataset)[0] ?? '–') : o.dataset.platform;
              const ring = ringOf(o.dataset.id);
              return (
                <tr
                  key={`${o.dataset.id}-${o.descriptor}`}
                  // A row adds to the hand-pick rather than replacing it: a table is picked row by row.
                  onClick={(e) => onChoose({ ...choice({ type: 'ids', ids: [o.dataset.id] }, [o.dataset.id], `#${o.dataset.id}`, e), widen: true })}
                  title={PICK_HINT.replace('; shift-click adds to the pick', '')}
                  className="cursor-pointer border-t hover:bg-muted/50"
                  style={ring ? { outline: `2px solid ${ring}`, outlineOffset: -2, background: `color-mix(in oklab, ${ring} 6%, transparent)` } : undefined}
                >
                  <td>
                    <span className="flex gap-0.5">
                      {sets
                        .filter((s) => s.members.has(o.dataset.id))
                        .map((s) => (
                          <span key={s.selection.id} title={`In selection ${s.selection.id}`} className="inline-block size-2 rounded-full" style={{ background: s.color }} />
                        ))}
                    </span>
                  </td>
                  <td className="max-w-0 py-1.5 pr-2">
                    <button
                      className="block w-full truncate text-left hover:underline"
                      title="Open the card"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCard(o.dataset.id, { x: e.clientX, y: e.clientY });
                      }}
                    >
                      <span className="text-muted-foreground">#{o.dataset.id}</span> {o.dataset.collection ?? o.dataset.title}
                    </button>
                  </td>
                  <td className="truncate pr-2">{group}</td>
                  <td>{desc?.label ?? o.descriptor}</td>
                  <td className="text-right tabular-nums">
                    {fmtValue(o.value, desc?.unit)} <span className="text-xs text-muted-foreground">{o.z > 0 ? 'high' : 'low'}</span>
                  </td>
                  <td className="text-right text-muted-foreground tabular-nums">
                    {fmtValue(o.typicalLow)} – {fmtValue(o.typicalHigh, desc?.unit)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
