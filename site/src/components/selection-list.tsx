import { useMemo, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtCount, plural } from '@/lib/format';
import { catalogUrl, datasetUrl } from '@/lib/links';
import { PLATFORM_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';

const PAGE_SIZE = 100;

/** The Datasets of one selection, each with a link to its page and viewer on 3dtrees.earth. */
export function SelectionList() {
  const { state, evaluated, byId, openList, openCard } = useExplore();
  const [shown, setShown] = useState(PAGE_SIZE);
  const ev = evaluated.find((e) => e.selection.id === state?.list);
  const datasets = useMemo(
    () =>
      [...(ev?.members ?? [])]
        .map((id) => byId.get(id))
        .filter((d) => d !== undefined)
        .sort((a, b) => (a.collection ?? '').localeCompare(b.collection ?? '') || a.id - b.id),
    [ev, byId],
  );
  const catalog = useMemo(() => catalogUrl(datasets), [datasets]);

  if (!state?.list || state.card != null || !ev) return null;

  return (
    <aside aria-label="Datasets of the selection" className="fixed top-12 right-0 bottom-0 z-40 flex w-[360px] flex-col border-l bg-background shadow-xl">
      <div className="space-y-2 border-b p-4">
        <div className="flex items-start justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <span className="flex size-5 items-center justify-center rounded text-xs text-white" style={{ background: ev.color }}>
              {ev.selection.id}
            </span>
            {plural(datasets.length, 'Dataset')}
          </h2>
          <button aria-label="Close the list" onClick={() => openList(null)} className="rounded p-1 hover:bg-muted">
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
