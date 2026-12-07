import { DIMS, type DimKey } from '@/lib/dims';
import { fmtValue } from '@/lib/format';
import type { Outlier } from '@/lib/quality';
import type { DescriptorDef } from '@/lib/types';
import { useExplore } from '@/state/explore';
import { pickMode, type ChartProps } from './common';

interface Props extends Omit<ChartProps, 'datasets'> {
  outliers: Outlier[];
  descriptors: DescriptorDef[];
  baseline: DimKey | null;
  limit: number;
}

/** Outlier values as a table. A row opens the card; cmd-click picks the Dataset. */
export function OutlierTable({ outliers, descriptors, baseline, limit, sets, onPick }: Props) {
  const { openCard } = useExplore();
  if (!outliers.length) return <p className="text-sm text-muted-foreground">No outliers at this threshold.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          <th className="w-8" />
          <th className="py-1 font-medium">Dataset</th>
          <th className="font-medium">{baseline ? DIMS[baseline].label : 'Platform'}</th>
          <th className="font-medium">Descriptor</th>
          <th className="text-right font-medium">Value</th>
          <th className="text-right font-medium">Typical {baseline ? `for the ${DIMS[baseline].label.toLowerCase()}` : 'overall'}</th>
        </tr>
      </thead>
      <tbody>
        {outliers.slice(0, limit).map((o) => {
          const desc = descriptors.find((x) => x.id === o.descriptor);
          const group = baseline ? DIMS[baseline].of(o.dataset)[0] ?? '–' : o.dataset.platform;
          return (
            <tr
              key={`${o.dataset.id}-${o.descriptor}`}
              onClick={(e) => (e.metaKey || e.ctrlKey ? onPick({ type: 'ids', ids: [o.dataset.id] }, pickMode(e)) : openCard(o.dataset.id))}
              title="Click for the card; cmd-click picks this Dataset."
              className="cursor-pointer border-t hover:bg-muted/50"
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
              <td className="max-w-80 truncate py-1.5">
                #{o.dataset.id} {o.dataset.collection ?? o.dataset.title}
              </td>
              <td className="max-w-40 truncate">{group}</td>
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
  );
}
