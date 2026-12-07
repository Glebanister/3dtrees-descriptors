import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, CircleHelp, Copy, ExternalLink, List, Maximize2, NotebookPen, Pin, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { Choice } from '@/charts/common';
import { Histogram, histValues, valueDomain } from '@/charts/histogram';
import { Matrix } from '@/charts/matrix';
import { OutlierTable } from '@/charts/outliers';
import { StackedBars } from '@/charts/stacked-bars';
import { WorldMap } from '@/charts/world-map';
import { categories, colorOf, DIM_KEYS, DIMS, labelOf, type DimKey } from '@/lib/dims';
import { download, slug, toMarimo } from '@/lib/export';
import { fmtCount, fmtValue, plural } from '@/lib/format';
import { catalogUrl, datasetUrl } from '@/lib/links';
import { findOutliers, isSkewed, MIN_GROUP } from '@/lib/quality';
import { SELECTION_IDS, type Evaluated } from '@/lib/selection';
import { autoHowToRead, autoTitle, KIND_EXAMPLE, KIND_LABEL, preset as findPreset, sameSpec, type ChartSpec } from '@/lib/spec';
import type { Dataset, DescriptorDef } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';

export interface ViewProps {
  /** `p:<example>` or `m:<own key>`. */
  viewKey: string;
  /** Full view: settings open and the chart large. */
  full?: boolean;
  /** Settings open from the start, e.g. for a View just added. */
  startOpen?: boolean;
}

interface Coverage {
  shown: number;
  total: number;
  missing: [string, number][];
  note?: string;
}

const area = (d: Dataset) => d.values.bbox_area_ha ?? 0;
const one = () => 1;
const dimLabel = (k: DimKey) => DIMS[k].label;

/** Title, hints and spec of a View, whether an example or your own. */
export function useViewInfo(viewKey: string) {
  const { state, descriptors, specOf } = useExplore();
  const mine = viewKey.startsWith('m:') ? state?.mine.find((m) => `m:${m.key}` === viewKey) : undefined;
  const example = viewKey.startsWith('p:') ? findPreset(viewKey.slice(2)) : mine?.from ? findPreset(mine.from) : undefined;
  const fallback = example?.spec ?? { kind: 'map' as const, color: 'platform' as const };
  const spec = mine ? mine.spec : specOf(viewKey, fallback);
  // The example's own words only fit while its settings are unchanged.
  const pristine = !!example && sameSpec(spec, example.spec);
  return {
    exists: !!mine || (viewKey.startsWith('p:') && !!example),
    mine,
    example,
    spec,
    pristine,
    edited: viewKey.startsWith('p:') && !!state?.specs[viewKey],
    title: pristine ? example!.title : autoTitle(spec, descriptors, dimLabel),
    howToRead: pristine ? example!.howToRead : autoHowToRead(spec, descriptors, dimLabel),
    help: pristine ? example!.example : KIND_EXAMPLE[spec.kind],
  };
}

/** One View: a chart spec drawn over the whole Catalog with the selections on top. */
export function View({ viewKey, full, startOpen }: ViewProps) {
  const { all, descriptors, shown, state, setSpec, resetSpec, pin, unpin, pick } = useExplore();
  const info = useViewInfo(viewKey);
  const { spec, title, mine, example } = info;
  const [open, setOpen] = useState(!!full || !!startOpen);
  const [pinned, setPinned] = useState(false);
  const [menu, setMenu] = useState<Choice | null>(null);
  const [marimo, setMarimo] = useState(false);

  const onChoose = (c: Choice) => {
    if (c.widen) pick(viewKey, title, c.rule, 'widen');
    else setMenu(c);
  };
  const body = useViewBody(spec, all, descriptors, shown, onChoose, !!full);

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="mb-3 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn('leading-tight font-semibold', full ? 'text-lg' : 'text-base')}>{title}</h3>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{KIND_LABEL[spec.kind]}</span>
            {example && !info.pristine && <span className="text-[11px] text-muted-foreground">from the example “{example.short}”</span>}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            {info.howToRead}
            <Popover>
              <PopoverTrigger aria-label="How to read this chart, with an example" className="inline-flex shrink-0 rounded-full hover:text-foreground">
                <CircleHelp className="size-4" />
              </PopoverTrigger>
              <PopoverContent className="w-96 text-sm leading-relaxed">{info.help}</PopoverContent>
            </Popover>
          </p>
          {info.pristine && example?.try && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {example.try.map((t) => (
                <li key={t} className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">
                  Try: {t}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <IconButton label={open ? 'Hide settings' : 'Change settings'} active={open} onClick={() => setOpen(!open)}>
            <SlidersHorizontal className="size-4" />
          </IconButton>
          {!full && (
            <Link to={`/view/${encodeURIComponent(viewKey)}`} title="Open full view" aria-label="Open full view" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Maximize2 className="size-4" />
            </Link>
          )}
          {!mine && (
            <IconButton
              label={pinned ? 'Added to My dashboard' : 'Add to My dashboard'}
              active={pinned}
              onClick={() => {
                pin(spec, example?.id);
                setPinned(true);
              }}
            >
              {pinned ? <Check className="size-4" /> : <Pin className="size-4" />}
            </IconButton>
          )}
          <IconButton label="Continue in a marimo notebook" onClick={() => setMarimo(true)}>
            <NotebookPen className="size-4" />
          </IconButton>
          {mine && (
            <IconButton label="Remove from My dashboard" onClick={() => unpin(mine.key)}>
              <X className="size-4" />
            </IconButton>
          )}
        </div>
      </div>
      {pinned && (
        <p className="-mt-1 mb-3 text-xs text-muted-foreground">
          Added. <Link to="/mine" className="link">Open My dashboard</Link> to change it there without touching the example.
        </p>
      )}
      {open && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg bg-muted/40 p-3">
          <Controls spec={spec} descriptors={descriptors} onChange={(s) => setSpec(viewKey, s)} />
          {info.edited && (
            <button onClick={() => resetSpec(viewKey)} className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <RotateCcw className="size-3.5" /> Back to the example
            </button>
          )}
        </div>
      )}
      {body.chart}
      <CoverageLine coverage={body.coverage} perSet={body.perSet} />
      {menu && <PickMenu choice={menu} viewKey={viewKey} viewTitle={title} onClose={() => setMenu(null)} />}
      <MarimoDialog
        open={marimo}
        onOpenChange={setMarimo}
        title={title}
        spec={spec}
        snapshot={state?.snapshot ?? ''}
        selections={state?.selections ?? []}
        descriptors={descriptors}
      />
    </section>
  );
}

/** What to do with Datasets clicked in a chart. */
function PickMenu({ choice, viewKey, viewTitle, onClose }: { choice: Choice; viewKey: string; viewTitle: string; onClose: () => void }) {
  const { state, evaluated, pick, openPeek, byId } = useExplore();
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const active = evaluated.find((e) => e.selection.id === state?.active);
  const others = evaluated.filter((e) => e !== active);
  const free = SELECTION_IDS.find((id) => !evaluated.some((e) => e.selection.id === id));
  const hasStep = (e: Evaluated) => e.selection.steps.some((s) => s.view === viewKey);
  const datasets = choice.ids.map((id) => byId.get(id)).filter((d) => d !== undefined);
  const catalog = datasets.length === 1 ? { url: datasetUrl(datasets[0].id), filters: ['this Dataset'] } : catalogUrl(datasets);
  const go = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const x = Math.min(choice.x, window.innerWidth - 300);
  const y = Math.min(choice.y, window.innerHeight - 280);
  const Item = ({ onClick, children, color }: { onClick: () => void; children: ReactNode; color?: string }) => (
    <button onClick={onClick} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted">
      {color ? <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} /> : null}
      {children}
    </button>
  );
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div role="menu" className="fixed z-50 w-72 rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-lg" style={{ left: x, top: y }}>
        <div className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{choice.label}</span> · {plural(choice.ids.length, 'Dataset')}
        </div>
        {active && (
          <Item color={active.color} onClick={go(() => pick(viewKey, viewTitle, choice.rule, 'replace', active.selection.id))}>
            {hasStep(active) ? `Replace ${active.selection.id}’s pick in this chart` : `Narrow selection ${active.selection.id} to these`}
          </Item>
        )}
        {active && hasStep(active) && (
          <Item color={active.color} onClick={go(() => pick(viewKey, viewTitle, choice.rule, 'widen', active.selection.id))}>
            Add to {active.selection.id}’s pick here <span className="ml-auto text-[10px] text-muted-foreground">shift-click</span>
          </Item>
        )}
        {others.map((e) => (
          <Item key={e.selection.id} color={e.color} onClick={go(() => pick(viewKey, viewTitle, choice.rule, 'replace', e.selection.id))}>
            Narrow selection {e.selection.id} to these
          </Item>
        ))}
        {free && (
          <Item onClick={go(() => pick(viewKey, viewTitle, choice.rule, 'replace', 'new'))}>
            <Plus className="size-3.5" /> Start selection {free} with these
          </Item>
        )}
        <div className="my-1 border-t" />
        <Item onClick={go(() => openPeek({ title: `${choice.label} — ${viewTitle}`, ids: choice.ids }))}>
          <List className="size-3.5" /> List the {plural(choice.ids.length, 'Dataset')}
        </Item>
        {catalog && (
          <a
            href={catalog.url}
            target="_blank"
            rel="noreferrer"
            onClick={onClose}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
            title={datasets.length > 1 ? '3dtrees.earth cannot filter by a list of Datasets, so its catalog can show more' : undefined}
          >
            <ExternalLink className="size-3.5" /> Open on 3dtrees.earth
            <span className="ml-auto truncate text-[10px] text-muted-foreground">{catalog.filters.join(', ')}</span>
          </a>
        )}
      </div>
    </>
  );
}

function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 font-mono text-xs">
      <span className="min-w-0 flex-1 break-all">{text}</span>
      <button
        aria-label="Copy"
        onClick={() => {
          navigator.clipboard.writeText(text).catch(() => undefined);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
        className="shrink-0 rounded p-1 hover:bg-background"
      >
        {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

function MarimoDialog({
  open,
  onOpenChange,
  title,
  spec,
  snapshot,
  selections,
  descriptors,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  spec: ChartSpec;
  snapshot: string;
  selections: Parameters<typeof toMarimo>[0]['selections'];
  descriptors: DescriptorDef[];
}) {
  const file = `${slug(title)}.py`;
  const live = selections.filter((s) => !s.paused);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Take this View further in marimo</DialogTitle>
          <DialogDescription className="leading-relaxed">
            The site answers the questions we thought of. In a notebook you can ask your own: join other data, fit a model,
            plot anything. You get a ready-made start: this chart, the same data, and your selections.
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1 text-sm">
          <li>
            • Loads snapshot <span className="font-mono text-xs">{snapshot}</span> from this site into a pandas table, one row per
            Dataset.
          </li>
          <li>
            • {live.length ? `Selections ${live.map((s) => s.id).join(', ')} become columns ${live.map((s) => `in_${s.id}`).join(', ')}, built from the same rules.` : 'No selections yet: make some first and they come along as in_A, in_B columns.'}
          </li>
          <li>• Redraws “{title}” in Altair, ready to change.</li>
        </ul>
        <div className="space-y-3 text-sm">
          <div>
            <div className="mb-1 font-medium">1. Install uv, once</div>
            <p className="mb-1 text-xs text-muted-foreground">uv runs the notebook with its packages (marimo, pandas, Altair), without touching your Python.</p>
            <CopyLine text="curl -LsSf https://astral.sh/uv/install.sh | sh" />
          </div>
          <div>
            <div className="mb-1 font-medium">2. Download the notebook</div>
            <Button
              size="sm"
              onClick={() => download(file, toMarimo({ title, spec, snapshot, origin: window.location.origin, selections, descriptors }), 'text/x-python')}
            >
              <NotebookPen className="size-3.5" /> Download {file}
            </Button>
          </div>
          <div>
            <div className="mb-1 font-medium">3. Open it</div>
            <CopyLine text={`uvx marimo edit --sandbox ~/Downloads/${file}`} />
            <p className="mt-1 text-xs text-muted-foreground">
              marimo opens in your browser. Keep this site running: the notebook reads its data from {window.location.origin}.
              Later changes to your selections here do not reach the notebook; download again to refresh them.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function IconButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <button
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn('rounded-md p-1.5 hover:bg-muted hover:text-foreground', active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
    >
      {children}
    </button>
  );
}

function CoverageLine({ coverage: { shown, total, missing, note }, perSet }: { coverage: Coverage; perSet: ReactNode }) {
  const reasons = missing.filter(([, n]) => n > 0);
  const complete = shown >= total;
  return (
    <div className="mt-3 space-y-0.5 text-xs text-muted-foreground">
      <p className="flex flex-wrap gap-x-1">
        <span className={complete ? undefined : 'font-medium text-amber-700 dark:text-amber-500'}>
          {complete ? `All ${fmtCount(total)} Datasets shown.` : `${fmtCount(shown)} of ${fmtCount(total)} Datasets shown.`}
        </span>
        {reasons.length > 0 && <span>Not shown: {reasons.map(([r, n]) => `${fmtCount(n)} ${r}`).join('; ')}.</span>}
        {note && <span>{note}</span>}
      </p>
      {perSet}
    </div>
  );
}

/** Why Datasets lack a usable value for one descriptor, from the snapshot's status notes. */
function missingReasons(ds: Dataset[], descriptor: string, log: boolean): [string, number][] {
  const counts = new Map<string, number>();
  for (const d of ds) {
    const v = d.values[descriptor];
    let reason: string | null = null;
    if (v == null) reason = d.status[descriptor]?.replace(/^not_applicable: /, '') ?? 'not computed';
    else if (log && v <= 0) reason = 'zero, which a log axis cannot show';
    if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** Datasets a chart drops because a category is unknown. */
function dimMissing(ds: Dataset[], keys: (DimKey | null)[]): [string, number][] {
  return keys
    .filter((k): k is DimKey => !!k)
    .map((k) => [DIMS[k].missing, ds.filter((d) => !DIMS[k].of(d).length).length] as [string, number]);
}

function useViewBody(
  spec: ChartSpec,
  all: Dataset[],
  descriptors: DescriptorDef[],
  sets: Evaluated[],
  onChoose: (c: Choice) => void,
  full: boolean,
): { chart: ReactNode; coverage: Coverage; perSet: ReactNode } {
  const [outlierScope, setOutlierScope] = useState<'sets' | 'all'>('sets');
  const shownIn = (ids: Set<number>) =>
    sets.length ? (
      <p className="flex flex-wrap gap-x-3">
        {sets.map((s) => {
          let n = 0;
          for (const id of s.members) if (ids.has(id)) n++;
          return (
            <span key={s.selection.id} style={{ color: s.color }}>
              Selection {s.selection.id}: {fmtCount(n)} of {fmtCount(s.members.size)} shown
            </span>
          );
        })}
      </p>
    ) : null;

  const outliers = useMemo(
    () =>
      spec.kind === 'outliers'
        ? findOutliers(all, descriptors, {
            descriptor: spec.descriptor,
            baseline: spec.baseline ? (d) => DIMS[spec.baseline!].of(d)[0] ?? '' : () => 'all',
            threshold: spec.threshold,
          })
        : null,
    [spec, all, descriptors],
  );

  const total = all.length;
  switch (spec.kind) {
    case 'matrix': {
      const rows = DIMS[spec.rows];
      const cols = DIMS[spec.cols];
      const ok = all.filter((d) => rows.of(d).length && cols.of(d).length);
      const noArea = spec.measure === 'area' ? all.filter((d) => !d.values.bbox_area_ha).length : 0;
      return {
        chart: <Matrix datasets={all} sets={sets} onChoose={onChoose} rows={rows} cols={cols} measure={spec.measure === 'area' ? area : one} unit={spec.measure === 'area' ? 'ha' : 'Datasets'} />,
        coverage: { shown: ok.length - noArea, total, missing: [...dimMissing(all, [spec.rows, spec.cols]), ['without an area (count as 0 ha)', noArea]] },
        perSet: shownIn(new Set(ok.map((d) => d.id))),
      };
    }
    case 'bars': {
      const rows = DIMS[spec.rows];
      const color = spec.color ? DIMS[spec.color] : null;
      const keys = new Set(categories(rows, all, spec.top));
      const ok = all.filter((d) => rows.of(d).some((c) => keys.has(c)));
      const all_keys = categories(rows, all).length;
      const notDrawn = all.filter((d) => rows.of(d).length && !rows.of(d).some((c) => keys.has(c))).length;
      return {
        chart: (
          <>
            <DimLegend dim={spec.color} datasets={all} sets={sets} />
            <div className="mt-2">
              <StackedBars datasets={all} sets={sets} onChoose={onChoose} rows={rows} color={color} measure={spec.measure === 'area' ? area : one} unit={spec.measure === 'area' ? 'ha' : 'Datasets'} normalize={spec.normalize} top={spec.top} />
            </div>
          </>
        ),
        coverage: {
          shown: ok.length,
          total,
          missing: [...dimMissing(all, [spec.rows]), [`only in smaller ${rows.label.toLowerCase()} categories`, notDrawn]],
          note: all_keys > spec.top ? `${plural(all_keys - spec.top, 'smaller category', 'smaller categories')} not drawn.` : undefined,
        },
        perSet: shownIn(new Set(ok.map((d) => d.id))),
      };
    }
    case 'histogram': {
      const desc = descriptors.find((d) => d.id === spec.descriptor);
      const value = (d: Dataset) => d.values[spec.descriptor];
      const log = spec.log;
      const usable = histValues(all, value, log);
      const domain = valueDomain(usable, value, log);
      const color = spec.color ? DIMS[spec.color] : null;
      const colorKeys = color ? categories(color, all) : [];
      const groupProps = color
        ? {
            group: (d: Dataset) => color.of(d)[0] ?? '',
            colors: Object.fromEntries(colorKeys.map((k, i) => [k, colorOf(color, k, i)])),
            groupLabels: Object.fromEntries(colorKeys.map((k) => [k, labelOf(color, k)])),
          }
        : {};
      let chart: ReactNode;
      if (spec.facet) {
        const facet = DIMS[spec.facet];
        const keys = categories(facet, usable, 12);
        chart = (
          <div className={cn('grid gap-x-6 gap-y-4', full ? 'grid-cols-2' : 'grid-cols-2')}>
            {keys.map((k, i) => {
              const ds = usable.filter((d) => facet.of(d).includes(k));
              const vals = ds.map((d) => value(d)!).sort((a, b) => a - b);
              return (
                <div key={k}>
                  <div className="mb-1 flex items-baseline justify-between text-xs">
                    <span className="font-medium" style={{ color: colorOf(facet, k, i) }}>
                      {labelOf(facet, k)}
                    </span>
                    <span className="text-muted-foreground">
                      median {fmtValue(vals[vals.length >> 1], desc?.unit)} · n={fmtCount(vals.length)}
                    </span>
                  </div>
                  <Histogram
                    datasets={ds}
                    sets={sets}
                    onChoose={onChoose}
                    descriptor={spec.descriptor}
                    value={value}
                    unit={desc?.unit}
                    log={log}
                    domain={domain}
                    bins={spec.bins}
                    height={full ? 150 : 110}
                    {...(color ? groupProps : { colors: { '': colorOf(facet, k, i) }, group: () => '' })}
                  />
                </div>
              );
            })}
          </div>
        );
      } else {
        chart = (
          <>
            <DimLegend dim={spec.color} datasets={all} sets={sets} />
            <Histogram datasets={usable} sets={sets} onChoose={onChoose} descriptor={spec.descriptor} value={value} unit={desc?.unit} log={log} domain={domain} bins={spec.bins} height={full ? 260 : 170} {...groupProps} />
          </>
        );
      }
      return {
        chart,
        coverage: { shown: usable.length, total, missing: missingReasons(all, spec.descriptor, log) },
        perSet: shownIn(new Set(usable.map((d) => d.id))),
      };
    }
    case 'map': {
      const located = all.filter((d) => d.lon != null && d.lat != null);
      return {
        chart: <WorldMap datasets={all} sets={sets} onChoose={onChoose} color={DIMS[spec.color]} />,
        coverage: { shown: located.length, total, missing: [['without a location (local coordinates)', total - located.length]] },
        perSet: shownIn(new Set(located.map((d) => d.id))),
      };
    }
    case 'outliers': {
      const r = outliers!;
      const desc = spec.descriptor ? descriptors.find((d) => d.id === spec.descriptor) : null;
      const inSets = sets.length > 0 && outlierScope === 'sets';
      const rows = inSets ? r.outliers.filter((o) => sets.some((s) => s.members.has(o.dataset.id))) : r.outliers;
      const header = sets.length ? (
        <div role="radiogroup" className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
          {(['sets', 'all'] as const).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={outlierScope === k}
              onClick={() => setOutlierScope(k)}
              className={cn('rounded px-2 py-1', outlierScope === k ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}
            >
              {k === 'sets' ? `In selections ${sets.map((s) => s.selection.id).join(', ')}` : 'All Datasets'}
            </button>
          ))}
        </div>
      ) : (
        <span />
      );
      return {
        chart: <OutlierTable outliers={rows} descriptors={descriptors} baseline={spec.baseline} limit={spec.limit} sets={sets} onChoose={onChoose} header={header} />,
        coverage: {
          shown: inSets ? sets.reduce((n, s) => n + [...s.members].filter((id) => r.checkedIds.has(id)).length, 0) : r.checked,
          total: inSets ? sets.reduce((n, s) => n + s.members.size, 0) : total,
          missing: [[spec.baseline ? `in a ${DIMS[spec.baseline].label.toLowerCase()} group with under ${MIN_GROUP} values, too few to judge` : `without a value${desc ? ` for ${desc.label}` : ''}`, (inSets ? sets.reduce((n, s) => n + s.members.size, 0) : total) - (inSets ? sets.reduce((n, s) => n + [...s.members].filter((id) => r.checkedIds.has(id)).length, 0) : r.checked)]],
          note: `${plural(rows.length, 'outlier value')} beyond ${spec.threshold} robust deviations${rows.length > spec.limit ? `; the ${spec.limit} strongest listed` : ''}. “Typical” is judged against the whole Catalog.`,
        },
        perSet: sets.length ? (
          <p className="flex flex-wrap gap-x-3">
            {sets.map((s) => (
              <span key={s.selection.id} style={{ color: s.color }}>
                Selection {s.selection.id}: {fmtCount(new Set(r.outliers.filter((o) => s.members.has(o.dataset.id)).map((o) => o.dataset.id)).size)} of {fmtCount(s.members.size)} Datasets have outliers
              </span>
            ))}
          </p>
        ) : null,
      };
    }
  }
}

function DimLegend({ dim, datasets, sets }: { dim: DimKey | null; datasets: Dataset[]; sets: Evaluated[] }) {
  const d = dim ? DIMS[dim] : null;
  const keys = d ? categories(d, datasets, 10) : [];
  if (!keys.length && !sets.length) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {d &&
        keys.map((k, i) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: colorOf(d, k, i) }} />
            {labelOf(d, k)}
          </span>
        ))}
      {sets.map((s) => (
        <span key={s.selection.id} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-4 rounded" style={{ background: s.color }} />
          Selection {s.selection.id}
        </span>
      ))}
    </div>
  );
}
// ---- controls ----

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

const selectCls = 'h-8 rounded-md border bg-background px-2 text-sm text-foreground';

function DimSelect({ value, onChange, allowNone, label }: { value: DimKey | null; onChange: (v: DimKey | null) => void; allowNone?: string; label: string }) {
  return (
    <Field label={label}>
      <select className={selectCls} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as DimKey | null)}>
        {allowNone && <option value="">{allowNone}</option>}
        {DIM_KEYS.map((k) => (
          <option key={k} value={k}>
            {DIMS[k].label}
          </option>
        ))}
      </select>
    </Field>
  );
}

function DescriptorSelect({ value, descriptors, onChange, allowAll }: { value: string | null; descriptors: DescriptorDef[]; onChange: (v: string | null) => void; allowAll?: boolean }) {
  const cats = [...new Set(descriptors.map((d) => d.category))];
  return (
    <Field label="Descriptor">
      <select className={cn(selectCls, 'max-w-64')} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        {allowAll && <option value="">All descriptors</option>}
        {cats.map((c) => (
          <optgroup key={c} label={c}>
            {descriptors
              .filter((d) => d.category === c)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                  {d.unit ? ` (${d.unit})` : ''}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

function CheckField({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex h-8 items-center gap-1.5 text-sm">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Num({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  return (
    <Field label={label}>
      <input type="number" className={cn(selectCls, 'w-20')} value={value} min={min} max={max} step={step} onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))} />
    </Field>
  );
}

function MeasureSelect({ value, onChange }: { value: 'count' | 'area'; onChange: (v: 'count' | 'area') => void }) {
  return (
    <Field label="Count">
      <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value as 'count' | 'area')}>
        <option value="count">Datasets</option>
        <option value="area">Area (ha)</option>
      </select>
    </Field>
  );
}

/** Kind-specific settings; the kind itself stays. */
function Controls({ spec, descriptors, onChange }: { spec: ChartSpec; descriptors: DescriptorDef[]; onChange: (s: ChartSpec) => void }) {
  switch (spec.kind) {
    case 'matrix':
      return (
        <>
          <DimSelect label="Rows" value={spec.rows} onChange={(v) => v && onChange({ ...spec, rows: v })} />
          <DimSelect label="Columns" value={spec.cols} onChange={(v) => v && onChange({ ...spec, cols: v })} />
          <MeasureSelect value={spec.measure} onChange={(measure) => onChange({ ...spec, measure })} />
        </>
      );
    case 'bars':
      return (
        <>
          <DimSelect label="Bars" value={spec.rows} onChange={(v) => v && onChange({ ...spec, rows: v })} />
          <DimSelect label="Colour" value={spec.color} allowNone="None" onChange={(color) => onChange({ ...spec, color })} />
          <MeasureSelect value={spec.measure} onChange={(measure) => onChange({ ...spec, measure })} />
          <Num label="Largest" value={spec.top} min={3} max={60} onChange={(top) => onChange({ ...spec, top })} />
          <CheckField label="Shares" value={spec.normalize} onChange={(normalize) => onChange({ ...spec, normalize })} />
        </>
      );
    case 'histogram':
      return (
        <>
          <DescriptorSelect
            value={spec.descriptor}
            descriptors={descriptors}
            onChange={(v) => {
              const d = descriptors.find((x) => x.id === v);
              if (v) onChange({ ...spec, descriptor: v, log: d ? isSkewed(d) : spec.log });
            }}
          />
          <DimSelect label="Colour" value={spec.color} allowNone="None" onChange={(color) => onChange({ ...spec, color })} />
          <DimSelect label="One chart per" value={spec.facet} allowNone="One chart" onChange={(facet) => onChange({ ...spec, facet })} />
          <Num label="Bins (0 = auto)" value={spec.bins} min={0} max={120} onChange={(bins) => onChange({ ...spec, bins })} />
          <CheckField label="Log axis" value={spec.log} onChange={(log) => onChange({ ...spec, log })} />
        </>
      );
    case 'map':
      return <DimSelect label="Colour" value={spec.color} onChange={(v) => v && onChange({ ...spec, color: v })} />;
    case 'outliers':
      return (
        <>
          <DescriptorSelect value={spec.descriptor} descriptors={descriptors} allowAll onChange={(descriptor) => onChange({ ...spec, descriptor })} />
          <DimSelect label="Compare within" value={spec.baseline} allowNone="All Datasets" onChange={(baseline) => onChange({ ...spec, baseline })} />
          <Num label="Threshold" value={spec.threshold} min={2} max={20} step={0.5} onChange={(threshold) => onChange({ ...spec, threshold })} />
          <Num label="Rows" value={spec.limit} min={5} max={500} onChange={(limit) => onChange({ ...spec, limit })} />
        </>
      );
  }
}
