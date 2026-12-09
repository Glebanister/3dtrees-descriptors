import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChartColumn, ChartBarBig, ChartScatter, Earth, Scale, Grid3x3, ListOrdered, Map as MapIcon, Radar, Plus, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { View } from '@/components/view';
import { Button } from '@/components/ui/button';
import { KIND_HELP, KIND_LABEL, KINDS, type ChartKind } from '@/lib/spec';
import { cn, usePageTitle } from '@/lib/utils';
import { useExplore } from '@/state/explore';

export const KIND_ICON: Record<ChartKind, LucideIcon> = {
  histogram: ChartColumn,
  bars: ChartBarBig,
  matrix: Grid3x3,
  map: MapIcon,
  outliers: TriangleAlert,
  world: Earth,
  gaps: ListOrdered,
  scatter: ChartScatter,
  coverage: Radar,
  agreement: Scale,
};

/** A dashboard: Views you added or built. It lives in the page's address, so the address shares it. */
export function MinePage() {
  const { state } = useExplore();
  const { hash } = useLocation();
  // A View just added from the home page arrives as #new=<key> and opens for editing.
  const [fresh, setFresh] = useState<string | null>(() => new URLSearchParams(hash.slice(1)).get('new'));
  const mine = state?.mine ?? [];
  usePageTitle('Dashboard');
  // With Views on the page, the chart-type picker folds into one button.
  const [adding, setAdding] = useState(false);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Build your own Views, or add examples and change them. Titles follow the settings. The page's address holds the
          dashboard and the selections: <strong>Share</strong> it and others see exactly this.
        </p>
      </header>
      {mine.length > 0 && !adding ? (
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Add view
        </Button>
      ) : (
        <AddView
          onAdded={(key) => {
            setFresh(key);
            setAdding(false);
          }}
          onCancel={mine.length > 0 ? () => setAdding(false) : undefined}
        />
      )}
      <div className="grid grid-cols-1 gap-6 @6xl:grid-cols-2">
        {[...mine].reverse().map((m) => (
          <View key={m.key} viewKey={`m:${m.key}`} startOpen={m.key === fresh} />
        ))}
      </div>
    </div>
  );
}

/** Pick a chart type and start from a blank View of it. */
export function AddView({ onAdded, onCancel, compact }: { onAdded?: (key: string) => void; onCancel?: () => void; compact?: boolean }) {
  const { addView } = useExplore();
  return (
    <section className={cn('rounded-xl border border-dashed p-4', compact && 'p-3')}>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <Plus className="size-4" /> Add a view: pick a chart type and play
        {onCancel && (
          <button aria-label="Close" onClick={onCancel} className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-3 @5xl:grid-cols-5">
        {KINDS.map((k) => {
          const Icon = KIND_ICON[k];
          return (
            <button
              key={k}
              onClick={() => {
                const key = addView(k, !onAdded);
                onAdded?.(key);
              }}
              className="flex flex-col items-start gap-1 rounded-lg border bg-card p-3 text-left transition hover:border-foreground/30 hover:shadow-sm"
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <Icon className="size-4" /> {KIND_LABEL[k]}
              </span>
              <span className="text-xs text-muted-foreground">{KIND_HELP[k]}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
