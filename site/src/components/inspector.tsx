import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, Minus, Plus, X } from 'lucide-react';
import { MOD } from '@/charts/common';
import { holds, SELECTION_COLOR, SELECTION_IDS } from '@/lib/selection';
import { fmtCount, plural } from '@/lib/format';
import { catalogUrl, datasetUrl } from '@/lib/links';
import { PLATFORM_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';
import { CardBody } from './dataset-card';

const PAGE = 60;

/**
 * The one dropdown for Datasets: what a chart pick holds, a selection's members, or a
 * single Dataset's card.
 */
export function Inspector() {
  const { inspect, setInspect, evaluated, byId, state, pick } = useExplore();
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
  // A press outside closes it but still reaches the page, so a chart drag works while it is open.
  const box = useRef<HTMLDivElement>(null);
  const open = !!inspect;
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setInspect(null);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open, setInspect]);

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
  const clampX = (v: number) => Math.max(8, Math.min(v, window.innerWidth - W - 8));
  // Beside the View it came from, on its roomier side, so the chart stays visible.
  const b = inspect.beside;
  const x = b ? (window.innerWidth - b.right >= b.left ? clampX(b.right + 8) : clampX(b.left - W - 8)) : clampX(inspect.x);
  const y = Math.max(56, Math.min(inspect.y, window.innerHeight - 320));

  return (
    <>
      <div
        ref={box}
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
              {inspect.pick && (() => {
                const p = inspect.pick;
                const act = evaluated.find((e) => e.selection.id === state?.active) ?? null;
                const id = act?.selection.id ?? SELECTION_IDS.find((x) => !evaluated.some((e) => e.selection.id === x));
                if (!id) return null;
                const taken = holds(act?.selection.steps.find((st) => st.view === p.view)?.rule, p.rule);
                return (
                  <button
                    onClick={() => {
                      pick(p.view, p.viewTitle, p.rule, true);
                      setInspect(null);
                    }}
                    className="flex w-full items-center gap-2 border-b px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    <span className="flex size-5 items-center justify-center rounded text-xs font-semibold text-white" style={{ background: SELECTION_COLOR[id] }}>
                      {taken ? <Minus className="size-3" /> : <Plus className="size-3" />}
                    </span>
                    {taken ? `Take out of selection ${id}` : `Pick for selection ${id}`}
                    <span className="ml-auto text-[11px] text-muted-foreground">{MOD}-click</span>
                  </button>
                );
              })()}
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
