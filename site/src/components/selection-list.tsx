import { useMemo, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtCount, plural } from '@/lib/format';
import { catalogUrl, datasetUrl } from '@/lib/links';
import { PLATFORM_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';

const PAGE_SIZE = 100;

/**
 * A list of Datasets, each with a link to its page and viewer on 3dtrees.earth: the
 * members of a selection, or Datasets picked out of a chart to look at.
 */
export function SelectionList() {
  const { state, evaluated, byId, openList, openPeek, openCard } = useExplore();
  const [shown, setShown] = useState(PAGE_SIZE);
  const ev = evaluated.find((e) => e.selection.id === state?.list);
  const peek = state?.peek;
  const ids = ev ? ev.members : peek ? peek.ids : null;
  const datasets = useMemo(
    () =>
      [...(ids ?? [])]
        .map((id) => byId.get(id))
        .filter((d) => d !== undefined)
        .sort((a, b) => (a.collection ?? '').localeCompare(b.collection ?? '') || a.id - b.id),
    [ids, byId],
  );
  const catalog = useMemo(() => catalogUrl(datasets), [datasets]);

  if (state?.card != null || !ids) return null;

  return (
    <aside aria-label="Datasets" className="sticky top-12 flex h-[calc(100vh-3rem)] w-[360px] shrink-0 flex-col border-l bg-background">
      <div className="space-y-2 border-b p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              {ev && (
                <span className="flex size-5 items-center justify-center rounded text-xs text-white" style={{ background: ev.color }}>
                  {ev.selection.id}
                </span>
              )}
              {plural(datasets.length, 'Dataset')}
            </h2>
            {peek && !ev && <p className="text-xs text-muted-foreground">{peek.title}</p>}
          </div>
          <button aria-label="Close the list" onClick={() => (ev ? openList(null) : openPeek(null))} className="rounded p-1 hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">Click a name for its card; the arrow opens it on 3dtrees.earth.</p>
        {catalog && (
          <Button asChild size="sm" variant="outline" title="3dtrees.earth cannot filter by a list of Datasets, so this can show more">
            <a href={catalog.url} target="_blank" rel="noreferrer">
              3dtrees.earth catalog: {catalog.filters.join(', ')} <ExternalLink className="size-3.5" />
            </a>
          </Button>
        )}
      </div>
      <ul className="flex-1 divide-y overflow-y-auto">
        {datasets.slice(0, shown).map((d) => (
          <li key={d.id} className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted/50">
            <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_COLOR[d.platform] }} title={d.platform} />
            <button className="min-w-0 flex-1 truncate text-left" onClick={() => openCard(d.id)} title={d.title ?? undefined}>
              <span className="text-muted-foreground">#{d.id}</span> {d.collection ?? d.title}
            </button>
            <span className="text-xs text-muted-foreground tabular-nums">{d.acquisition_date?.slice(0, 4)}</span>
            <a href={datasetUrl(d.id)} target="_blank" rel="noreferrer" aria-label={`Open Dataset ${d.id} on 3dtrees.earth`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
              <ExternalLink className="size-3.5" />
            </a>
          </li>
        ))}
      </ul>
      {datasets.length > shown && (
        <div className="border-t p-3 text-center">
          <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + PAGE_SIZE)}>
            Show {fmtCount(Math.min(PAGE_SIZE, datasets.length - shown))} more of {fmtCount(datasets.length - shown)}
          </Button>
        </div>
      )}
    </aside>
  );
}
