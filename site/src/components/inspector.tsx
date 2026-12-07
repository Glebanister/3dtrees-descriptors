import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ExternalLink, Plus, X } from 'lucide-react';
import { fmtCount, plural } from '@/lib/format';
import { catalogUrl, datasetUrl } from '@/lib/links';
import { PLATFORM_COLOR } from '@/lib/meaning';
import { SELECTION_IDS, type Evaluated } from '@/lib/selection';
import { useExplore } from '@/state/explore';
import { CardBody } from './dataset-card';

const PAGE = 60;

/**
 * The one dropdown for Datasets: what a chart pick holds, a selection's members, or a
 * single Dataset's card. A chart pick can be turned into a selection step from here.
 */
export function Inspector() {
  const { inspect, setInspect, evaluated, state, pick, byId } = useExplore();
  const [shown, setShown] = useState(PAGE);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    setShown(PAGE);
    setFilter('');
  }, [inspect?.ids, inspect?.title]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setInspect(null);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setInspect]);

  const datasets = useMemo(
    () =>
      (inspect?.ids ?? [])
        .map((id) => byId.get(id))
        .filter((d) => d !== undefined)
        .sort((a, b) => (a.collection ?? '').localeCompare(b.collection ?? '') || a.id - b.id),
    [inspect?.ids, byId],
  );
  if (!inspect) return null;

  const close = () => setInspect(null);
  const listed = filter
    ? datasets.filter((d) => `${d.id} ${d.collection ?? ''} ${d.title ?? ''}`.toLowerCase().includes(filter.toLowerCase()))
    : datasets;
  const catalog = datasets.length === 1 ? { url: datasetUrl(datasets[0].id), filters: ['this Dataset'] } : catalogUrl(datasets);
  const sel = inspect.selection ? evaluated.find((e) => e.selection.id === inspect.selection) : undefined;

  // Keep it on screen.
  const W = 400;
  const x = Math.max(8, Math.min(inspect.x, window.innerWidth - W - 8));
  const y = Math.max(56, Math.min(inspect.y, window.innerHeight - 320));

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={close} />
      <div
        role="dialog"
        aria-label={inspect.title}
        className="fixed z-50 flex flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl"
        style={{ left: x, top: y, width: W, maxHeight: `calc(100vh - ${y + 12}px)` }}
      >
        <div className="flex items-start gap-2 border-b px-3 py-2">
          {inspect.card != null && datasets.length > 1 && (
            <button aria-label="Back to the list" onClick={() => setInspect({ ...inspect, card: null })} className="mt-0.5 rounded p-0.5 hover:bg-muted">
              <ArrowLeft className="size-4" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm font-medium">
              {sel && (
                <span className="flex size-5 items-center justify-center rounded text-xs text-white" style={{ background: sel.color }}>
                  {sel.selection.id}
                </span>
              )}
              <span className="truncate">{inspect.card != null ? `Dataset #${inspect.card}` : inspect.title}</span>
            </div>
            {inspect.card == null && <div className="text-xs text-muted-foreground">{plural(datasets.length, 'Dataset')}</div>}
          </div>
          <button aria-label="Close" onClick={close} className="rounded p-0.5 hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {inspect.card != null ? (
            <div className="p-3">
              <CardBody id={inspect.card} onOpen={(id) => setInspect({ ...inspect, card: id })} />
            </div>
          ) : (
            <>
              {inspect.pick && <PickActions evaluated={evaluated} active={state?.active ?? null} onDone={close} pick={(target, mode) => pick(inspect.pick!.view, inspect.pick!.viewTitle, inspect.pick!.rule, mode, target)} view={inspect.pick.view} />}
              <div className="space-y-2 border-b px-3 py-2">
                {catalog && (
                  <a
                    href={catalog.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 text-sm hover:underline"
                    title={datasets.length > 1 ? '3dtrees.earth filters by platform, collection and date only, so its catalog can show more' : undefined}
                  >
                    <ExternalLink className="size-3.5" /> Open on 3dtrees.earth
                    <span className="ml-auto truncate text-[11px] text-muted-foreground">{catalog.filters.join(', ')}</span>
                  </a>
                )}
                {datasets.length > 12 && (
                  <input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={`Filter ${fmtCount(datasets.length)} Datasets by name or id`}
                    className="h-7 w-full rounded-md border bg-background px-2 text-xs"
                  />
                )}
              </div>
              <ul className="divide-y">
                {listed.slice(0, shown).map((d) => (
                  <li key={d.id} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted/50">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_COLOR[d.platform] }} title={d.platform} />
                    <button className="min-w-0 flex-1 truncate text-left" onClick={() => setInspect({ ...inspect, card: d.id })} title={d.title ?? undefined}>
                      <span className="text-muted-foreground">#{d.id}</span> {d.collection ?? d.title}
                    </button>
                    <span className="text-xs text-muted-foreground tabular-nums">{d.acquisition_date?.slice(0, 4)}</span>
                    <a
                      href={datasetUrl(d.id)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open Dataset ${d.id} on 3dtrees.earth`}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                  </li>
                ))}
              </ul>
              {listed.length > shown && (
                <button onClick={() => setShown((n) => n + PAGE)} className="w-full border-t py-2 text-xs text-muted-foreground hover:bg-muted">
                  Show {fmtCount(Math.min(PAGE, listed.length - shown))} more of {fmtCount(listed.length - shown)}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function PickActions({
  evaluated,
  active,
  view,
  pick,
  onDone,
}: {
  evaluated: Evaluated[];
  active: string | null;
  view: string;
  pick: (target: 'A' | 'B' | 'C' | 'new', mode: 'replace' | 'widen') => void;
  onDone: () => void;
}) {
  const act = evaluated.find((e) => e.selection.id === active);
  const others = evaluated.filter((e) => e !== act);
  const free = SELECTION_IDS.find((id) => !evaluated.some((e) => e.selection.id === id));
  const hasStep = (e: Evaluated) => e.selection.steps.some((s) => s.view === view);
  const go = (fn: () => void) => () => {
    fn();
    onDone();
  };
  const Item = ({ onClick, children, color }: { onClick: () => void; children: ReactNode; color?: string }) => (
    <button onClick={onClick} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted">
      {color ? <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} /> : <Plus className="size-3.5" />}
      {children}
    </button>
  );
  return (
    <div className="border-b p-1.5">
      {act && (
        <Item color={act.color} onClick={go(() => pick(act.selection.id, 'replace'))}>
          {hasStep(act) ? `Replace ${act.selection.id}’s pick in this chart` : `Narrow selection ${act.selection.id} to these`}
        </Item>
      )}
      {act && hasStep(act) && (
        <Item color={act.color} onClick={go(() => pick(act.selection.id, 'widen'))}>
          Add to {act.selection.id}’s pick here <span className="ml-auto text-[10px] text-muted-foreground">shift-click</span>
        </Item>
      )}
      {others.map((e) => (
        <Item key={e.selection.id} color={e.color} onClick={go(() => pick(e.selection.id, 'replace'))}>
          Narrow selection {e.selection.id} to these
        </Item>
      ))}
      {free && <Item onClick={go(() => pick('new', 'replace'))}>Start selection {free} with these</Item>}
    </div>
  );
}
