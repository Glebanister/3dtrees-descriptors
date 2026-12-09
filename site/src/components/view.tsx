import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Copy, Maximize2, NotebookPen, Pin, RotateCcw, Share2, SlidersHorizontal, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ColorLegend, SelectionKey, spotlit, Steady, type Choice, type Mark } from '@/charts/common';
import { Histogram, histValues, valueDomain } from '@/charts/histogram';
import { Matrix } from '@/charts/matrix';
import { OutlierTable } from '@/charts/outliers';
import { StackedBars } from '@/charts/stacked-bars';
import { WorldMap } from '@/charts/world-map';
import { WorldCompare } from '@/charts/world-compare';
import { GapsTable, type GapRow } from '@/charts/gaps';
import { Scatter } from '@/charts/scatter';
import { Agreement } from '@/charts/agreement';
import { gapOf } from '@/lib/agreement';
import { CoverageChart } from '@/charts/coverage';
import { REACH_HELP, REACH_LABEL, REACHES, useNeighbours, type Reach } from '@/lib/coverage';
import { jsd, ourShares, refVar, viewSources, worldShares, type Shares } from '@/lib/world';
import type { SourceRecord } from '@/lib/types';
import { categories, colorOf, dimGroups, getDim, labelOf, REF, type DimKey } from '@/lib/dims';
import { download, REPO, slug, toMarimo } from '@/lib/export';
import { saveView } from '@/lib/data';
import { fmtCount, fmtValue, lowerFirst, plural } from '@/lib/format';
import { findOutliers, isSkewed, MIN_GROUP } from '@/lib/quality';
import { evaluate, type Evaluated, type Rule } from '@/lib/selection';
import { autoHowToRead, autoTitle, KIND_EXAMPLE, KIND_LABEL, pairIndex, preset as findPreset, sameSpec, scatterPairs, type ChartSpec, type ScatterPair } from '@/lib/spec';
import type { Dataset, DescriptorDef } from '@/lib/types';
import { cn, copyText } from '@/lib/utils';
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
const dimLabel = (k: DimKey) => getDim(k).label;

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
    edited: viewKey.startsWith('p:') && !!state?.specs[viewKey] && !!example && !sameSpec(state.specs[viewKey], example.spec),
    title: pristine ? example!.title : autoTitle(spec, descriptors, dimLabel),
    howToRead: pristine ? example!.howToRead : autoHowToRead(spec, descriptors, dimLabel),
    help: pristine ? example!.example : KIND_EXAMPLE[spec.kind],
  };
}

/** One View: a chart spec drawn over the whole Catalog with the selections on top. */
export function View({ viewKey, full, startOpen }: ViewProps) {
  const { all, descriptors, shown, setSpec, resetSpec, pin, unpin, pick, inspect, setInspect, world } = useExplore();
  const info = useViewInfo(viewKey);
  const { spec, title, mine, example } = info;
  const [open, setOpen] = useState(!!full || !!startOpen);
  const [pinned, setPinned] = useState(false);
  const [marimo, setMarimo] = useState(false);

  // ⌘-click picks (or unpicks); a plain click shows the Datasets behind it in the right panel.
  const sectionRef = useRef<HTMLElement>(null);
  const onChoose = (c: Choice) => {
    if (c.select) return pick(viewKey, title, c.rule, true);
    setInspect({ title: c.label, ids: c.ids, pick: { rule: c.rule, view: viewKey, viewTitle: title } });
  };
  // A hovered legend entry lights its category up, as an open dropdown does.
  const [hover, setHover] = useState<Rule | null>(null);
  // Where this chart's picks are: each shown selection's step made here.
  const marks: Mark[] = shown.flatMap((e) =>
    e.selection.steps.filter((st) => st.view === viewKey && !st.paused).map((st) => ({ rule: st.rule, color: e.color, selection: e.selection.id })),
  );
  // A chart must not filter itself by its own picks: a table would drop rows under the cursor, and a
  // world comparison would show a selection that is 100% the picked bin.
  const scopeSets = useMemo(
    () =>
      spec.kind === 'outliers' || spec.kind === 'world' || spec.kind === 'gaps' || spec.kind === 'coverage'
        ? shown
            .map((e) => evaluate({ ...e.selection, steps: e.selection.steps.filter((st) => st.view !== viewKey) }, all))
            .filter((e) => e.members.size > 0)
        : shown,
    [spec.kind, shown, viewKey, all],
  );
  const body = useViewBody(spec, all, descriptors, shown, onChoose, !!full, marks, (s) => setSpec(viewKey, s), hover ?? (inspect?.pick?.view === viewKey ? inspect.pick.rule : undefined), scopeSets, setHover);

  return (
    <section ref={sectionRef} className="rounded-xl border bg-card p-5">
      {/* Steady: the example's longer text gives way to the generated one as soon as a setting
          changes; the header keeps its height so the chart stays where it was. */}
      <Steady resetKey={`${viewKey}|${spec.kind}`} className="mb-3">
        <div className="flex items-start justify-between gap-4">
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
                label={pinned ? 'Added to the dashboard' : 'Add to the dashboard'}
                active={pinned}
                onClick={() => {
                  pin(spec, example?.id);
                  setPinned(true);
                }}
              >
                {pinned ? <Check className="size-4" /> : <Pin className="size-4" />}
              </IconButton>
            )}
            <ShareButton viewKey={viewKey} />
            <IconButton label="Continue in marimo with a coding agent" onClick={() => setMarimo(true)}>
              <NotebookPen className="size-4" />
            </IconButton>
            {mine && (
              <IconButton label="Remove from the dashboard" onClick={() => unpin(mine.key)}>
                <X className="size-4" />
              </IconButton>
            )}
          </div>
        </div>
      </Steady>
      {pinned && (
        <p className="-mt-1 mb-3 text-xs text-muted-foreground">
          Added. <Link to="/dashboard" className="link">Open the dashboard</Link> to change it there without touching the example.
        </p>
      )}
      {open && (
        <Steady resetKey={spec.kind} className="mb-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg bg-muted/40 p-3">
            <Controls spec={spec} descriptors={descriptors} onChange={(s) => setSpec(viewKey, s)} />
            {/* Always in place on an example, hidden until a setting changes: appearing would wrap the row and move the chart. */}
            {viewKey.startsWith('p:') && example && (
              <button
                onClick={() => resetSpec(viewKey)}
                disabled={!info.edited}
                aria-hidden={!info.edited}
                tabIndex={info.edited ? 0 : -1}
                className={cn('ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground', !info.edited && 'invisible')}
              >
                <RotateCcw className="size-3.5" /> Back to the example
              </button>
            )}
          </div>
        </Steady>
      )}
      {body.chart}
      <CoverageLine coverage={body.coverage} perSet={body.perSet} />
      <Sources sources={viewSources(spec, world, descriptors)} />
      <MarimoDialog open={marimo} onOpenChange={setMarimo} title={title} spec={spec} viewKey={viewKey} />
    </section>
  );
}

/** Copies a link to this View alone, in full view, with the selections. */
function ShareButton({ viewKey }: { viewKey: string }) {
  const { shareUrl } = useExplore();
  const [done, setDone] = useState(false);
  return (
    <IconButton
      label={done ? 'Link copied' : 'Copy a link to this View'}
      active={done}
      onClick={() => {
        const url = shareUrl(`/view/${encodeURIComponent(viewKey)}`);
        copyText(url);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-4" /> : <Share2 className="size-4" />}
    </IconButton>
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
          copyText(text);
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
  viewKey,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  spec: ChartSpec;
  viewKey: string;
}) {
  const { state } = useExplore();
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = `${slug(title)}.py`;
  const live = (state?.selections ?? []).filter((s) => !s.paused);

  // A link that carries this View: the kit turns it into a notebook.
  useEffect(() => {
    if (!open || !state) return;
    setLink(null);
    saveView({ ...state, export: { viewKey, title, spec } })
      .then((id) => setLink(`${window.location.origin}/v/${id}`))
      .catch((e) => setErr((e as Error).message));
  }, [open, state, viewKey, title, spec]);

  const ask = live.length >= 2
    ? `How do selections ${live.length === 2 ? live.map((s) => s.id).join(' and ') : `${live.slice(0, -1).map((s) => s.id).join(', ')} and ${live[live.length - 1].id}`} differ? Compare every descriptor within each platform and tell me what stands out, with the caveats.`
    : live.length === 1
      ? `What makes selection ${live[0].id} different from the rest of its platform? Check whether it is one Collection or many.`
      : `What explains the shape of this chart? Look at the outliers and the Collections behind them.`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Continue this research in marimo, with a coding agent</DialogTitle>
          <DialogDescription className="leading-relaxed">
            The site answers the questions we thought of. Your own questions need code: join other data, test an idea, fit a
            model. You get a notebook that starts where you are now, and an agent that already knows 3Dtrees: the Catalog,
            platforms, Methods, descriptors and their caveats.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-md bg-muted/60 p-2">
            <div className="font-medium text-foreground">Same data</div>
            Snapshot <span className="font-mono">{state?.snapshot}</span>, one row per Dataset.
          </div>
          <div className="rounded-md bg-muted/60 p-2">
            <div className="font-medium text-foreground">Your selections</div>
            {live.length ? `${live.map((s) => s.id).join(', ')} as columns in_${live.map((s) => s.id).join(', in_')}, same rules.` : 'None yet; any you make come along.'}
          </div>
          <div className="rounded-md bg-muted/60 p-2">
            <div className="font-medium text-foreground">This chart</div>“{title}”, ready to change, plus every descriptor per selection.
          </div>
        </div>

        <div className="space-y-2 text-sm">
          <div className="font-medium">Run this in a terminal</div>
          {link ? (
            <CopyLine text={`uvx --from ${REPO} explore-pair ${link}`} />
          ) : (
            <p className="text-xs text-muted-foreground">{err ?? 'Saving a link to this View…'}</p>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            It gets the repository (into ~/3dtrees-descriptors, unless you run it inside a copy), writes the notebook, opens it in
            marimo and starts Claude Code pairing on it, briefed by <span className="font-mono">AGENTS.md</span>. Needs{' '}
            <a className="link" href="https://docs.astral.sh/uv/getting-started/installation/" target="_blank" rel="noreferrer">uv</a>, Claude Code and
            your GitHub SSH key. Then ask it, for example:
          </p>
          <CopyLine text={ask} />
        </div>

        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Only the notebook, without the repository</summary>
          <div className="mt-2 space-y-2">
            <p>It installs the kit from the repository by itself (needs your GitHub SSH key), but there is no agent briefing.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => state && download(file, toMarimo({ title, spec, snapshot: state.snapshot, selections: state.selections, link: link ?? undefined }), 'text/x-python')}
            >
              <NotebookPen className="size-3.5" /> Download {file}
            </Button>
            <CopyLine text={`uvx marimo edit --sandbox ~/Downloads/${file}`} />
          </div>
        </details>
        <p className="text-xs text-muted-foreground">
          Keep this site running: the notebook reads its data from it. Selections you change here later do not reach the notebook;
          make it again.
        </p>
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

/** Where the reference maps behind a View come from: names in one line, full citations on demand. */
function Sources({ sources }: { sources: SourceRecord[] }) {
  if (!sources.length) return null;
  return (
    <details className="group mt-1.5 text-xs text-muted-foreground">
      <summary className="cursor-pointer list-none hover:text-foreground">
        <span className="font-medium">Sources:</span> {sources.map((s) => s.name).join(' · ')}{' '}
        <span className="underline group-open:hidden">cite</span>
      </summary>
      <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 leading-snug">
        {sources.map((s) => (
          <li key={s.name}>
            <span className="text-foreground">{s.citation}</span>{' '}
            {s.doi ? (
              <a href={`https://doi.org/${s.doi}`} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
                doi:{s.doi}
              </a>
            ) : (
              <a href={s.url} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
                {s.url.replace(/^https?:\/\//, '')}
              </a>
            )}
            <div>
              Licence: {s.licence}
              {s.asset && (
                <>
                  {' '}· Earth Engine asset <code className="rounded bg-muted px-1 break-all">{s.asset}</code>
                </>
              )}
              {s.doi && (
                <>
                  {' '}·{' '}
                  <a href={s.url} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
                    data page
                  </a>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </details>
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
    .map((k) => [getDim(k).missing, ds.filter((d) => !getDim(k).of(d).length).length] as [string, number]);
}

function useViewBody(
  spec: ChartSpec,
  all: Dataset[],
  descriptors: DescriptorDef[],
  sets: Evaluated[],
  onChoose: (c: Choice) => void,
  full: boolean,
  marks: Mark[],
  onSpec: (s: ChartSpec) => void,
  focus?: Rule,
  scopeSets: Evaluated[] = sets,
  onHover?: (rule: Rule | null) => void,
): { chart: ReactNode; coverage: Coverage; perSet: ReactNode } {
  const { world, state, evaluated } = useExplore();
  // Paused selections keep their place in a chart's controls, so pausing one never moves the chart.
  const listed = evaluated.filter((e) => e.members.size > 0);
  // Hooks run on every render, so the pairs load only when this view is a Coverage chart.
  const nbQ = useNeighbours(spec.kind === 'coverage' ? state?.snapshot : null, world);
  // Kept in the spec, so the address carries it like any other setting.
  const outlierScope = spec.kind === 'outliers' ? (spec.scope ?? 'sets') : 'sets';
  const setOutlierScope = (scope: 'sets' | 'all') => spec.kind === 'outliers' && onSpec({ ...spec, scope });
  const shownIn = (ids: Set<number>) =>
    listed.length ? (
      <p className="flex flex-wrap gap-x-3">
        {listed.map((s) => {
          if (s.selection.paused)
            return (
              <span key={s.selection.id} className="opacity-45" style={{ color: s.color }}>
                Selection {s.selection.id}: hidden
              </span>
            );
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
            baseline: spec.baseline ? (d) => getDim(spec.baseline!).of(d)[0] ?? null : () => 'all',
            threshold: spec.threshold,
          })
        : null,
    [spec, all, descriptors],
  );

  const total = all.length;
  switch (spec.kind) {
    case 'matrix': {
      const rows = getDim(spec.rows);
      const cols = getDim(spec.cols);
      const ok = all.filter((d) => rows.of(d).length && cols.of(d).length);
      const noArea = spec.measure === 'area' ? all.filter((d) => !d.values.bbox_area_ha).length : 0;
      return {
        chart: <Matrix datasets={all} sets={sets} onChoose={onChoose} marks={marks} focus={focus} rows={rows} cols={cols} measure={spec.measure === 'area' ? area : one} unit={spec.measure === 'area' ? 'ha' : 'Datasets'} />,
        coverage: { shown: ok.length - noArea, total, missing: [...dimMissing(all, [spec.rows, spec.cols]), ['without an area (count as 0 ha)', noArea]] },
        perSet: shownIn(new Set(ok.map((d) => d.id))),
      };
    }
    case 'bars': {
      const rows = getDim(spec.rows);
      const color = spec.color ? getDim(spec.color) : null;
      // Shares of a colour are shares among the Datasets that have one, so each bar sums to 100%.
      const shareOf = spec.normalize && color;
      const drawn = shareOf ? all.filter((d) => color.of(d).length) : all;
      const keys = new Set(categories(rows, drawn, spec.top));
      const ok = drawn.filter((d) => rows.of(d).some((c) => keys.has(c)));
      const all_keys = categories(rows, drawn).length;
      const notDrawn = drawn.filter((d) => rows.of(d).length && !rows.of(d).some((c) => keys.has(c))).length;
      return {
        chart: (
          <>
            <DimLegend bars dim={spec.color} datasets={drawn} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} />
            <div className="mt-2">
              <StackedBars datasets={drawn} sets={sets} onChoose={onChoose} marks={marks} focus={focus} rows={rows} color={color} measure={spec.measure === 'area' ? area : one} unit={spec.measure === 'area' ? 'ha' : 'Datasets'} normalize={spec.normalize} top={spec.top} />
            </div>
          </>
        ),
        coverage: {
          shown: ok.length,
          total,
          missing: [...(shareOf ? dimMissing(all, [spec.color]) : []), ...dimMissing(drawn, [spec.rows]), [`only in smaller ${rows.label.toLowerCase()} categories`, notDrawn]],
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
      const color = spec.color ? getDim(spec.color) : null;
      const colorKeys = color ? categories(color, all) : [];
      const groupProps = color
        ? {
            group: (d: Dataset) => color.of(d)[0] ?? '',
            colors: Object.fromEntries(colorKeys.map((k, i) => [k, colorOf(color, k, i)])),
            groupLabels: Object.fromEntries(colorKeys.map((k) => [k, labelOf(color, k)])),
            dim: color.key,
          }
        : {};
      let chart: ReactNode;
      if (spec.facet) {
        const facet = getDim(spec.facet);
        const keys = categories(facet, usable, 12);
        chart = (
          <>
          <DimLegend dim={spec.color} datasets={usable} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} />
          <div className={cn('mt-2 grid gap-x-6 gap-y-4', full ? 'grid-cols-2' : 'grid-cols-2')}>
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
                    onChoose={onChoose} marks={marks} focus={focus}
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
          </>
        );
      } else {
        chart = (
          <>
            <DimLegend dim={spec.color} datasets={usable} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} />
            <Histogram datasets={usable} sets={sets} onChoose={onChoose} marks={marks} focus={focus} descriptor={spec.descriptor} value={value} unit={desc?.unit} log={log} domain={domain} bins={spec.bins} height={full ? 260 : 170} {...groupProps} />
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
        chart: <WorldMap datasets={all} sets={sets} onChoose={onChoose} onHover={onHover} marks={marks} focus={focus} color={getDim(spec.color)} />,
        coverage: { shown: located.length, total, missing: [['without a location (local coordinates)', total - located.length]] },
        perSet: shownIn(new Set(located.map((d) => d.id))),
      };
    }
    case 'outliers': {
      const r = outliers!;
      const desc = spec.descriptor ? descriptors.find((d) => d.id === spec.descriptor) : null;
      // Narrowed by the selections, leaving out the picks made in this table (see `scopeSets`).
      const inSets = scopeSets.length > 0 && outlierScope === 'sets';
      const rows = inSets ? r.outliers.filter((o) => scopeSets.some((s) => s.members.has(o.dataset.id))) : r.outliers;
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
        chart: <OutlierTable outliers={rows} descriptors={descriptors} baseline={spec.baseline} limit={spec.limit} sets={sets} onChoose={onChoose} marks={marks} focus={focus} header={header} />,
        coverage: {
          shown: inSets ? scopeSets.reduce((n, s) => n + [...s.members].filter((id) => r.checkedIds.has(id)).length, 0) : r.checked,
          total: inSets ? scopeSets.reduce((n, s) => n + s.members.size, 0) : total,
          missing: [[spec.baseline ? `without a value for ${lowerFirst(getDim(spec.baseline).label)}, or in a group with under ${MIN_GROUP} values, too few to judge` : `without a value${desc ? ` for ${desc.label}` : ''}`, (inSets ? scopeSets.reduce((n, s) => n + s.members.size, 0) : total) - (inSets ? scopeSets.reduce((n, s) => n + [...s.members].filter((id) => r.checkedIds.has(id)).length, 0) : r.checked)]],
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
    case 'world': {
      const v = refVar(spec.variable);
      if (!world || !v || !world.codes[v]) return noWorld(total, !world);
      const dim = getDim(spec.variable);
      const weight = spec.measure === 'area' ? area : one;
      const ws = worldShares(world, [v]);
      const cat = ourShares(all, [v], weight);
      const setShares: Record<string, Shares> = {};
      for (const s of scopeSets) setShares[s.selection.id] = ourShares(all.filter((d) => s.members.has(d.id)), [v], weight).shares;
      const order = (dim.order ?? []).filter((k) => ws.has(k) || cat.shares.has(k));
      const numeric = world.variables.find((x) => x.id === v)?.numeric;
      const big = (k: string) => Math.max(ws.get(k) ?? 0, cat.shares.get(k) ?? 0);
      const keep = new Set(numeric ? order : [...order].sort((a, b) => big(b) - big(a)).slice(0, spec.top));
      const keys = order.filter((k) => keep.has(k));
      const fmtJ = (j: number | null) => (j == null ? '–' : j.toFixed(2));
      return {
        chart: (
          <>
            <p className="mb-2 text-xs text-muted-foreground">
              Divergence from the world forest (JSD, 0 = same spread, 1 = no overlap): Catalog <span className="font-medium text-foreground">{fmtJ(jsd(ws, cat.shares))}</span>
              {scopeSets.map((s) => (
                <span key={s.selection.id} style={{ color: s.color }}>
                  {' '}
                  · {s.selection.id} <span className="font-medium">{fmtJ(jsd(ws, setShares[s.selection.id]))}</span>
                </span>
              ))}
              {' '}· {fmtCount(world.points)} world forest points.
            </p>
            <WorldCompare datasets={all} sets={scopeSets} onChoose={onChoose} marks={marks} focus={focus} dim={dim} keys={keys} world={ws} catalog={cat.shares} setShares={setShares} />
          </>
        ),
        coverage: {
          shown: cat.n,
          total,
          missing: [[dim.missing, total - cat.n]],
          note: keys.length < order.length ? `${plural(order.length - keys.length, 'smaller bin')} not drawn.` : undefined,
        },
        perSet: shownIn(new Set(all.filter((d) => dim.of(d).length).map((d) => d.id))),
      };
    }
    case 'gaps': {
      const vars = [refVar(spec.rows), ...(spec.cols ? [refVar(spec.cols)] : [])];
      if (!world || vars.some((x) => !x || !world.codes[x!])) return noWorld(total, !world);
      const vs = vars as string[];
      const dims = [getDim(spec.rows), ...(spec.cols ? [getDim(spec.cols)] : [])];
      const weight = spec.measure === 'area' ? area : one;
      const ws = worldShares(world, vs);
      const cat = ourShares(all, vs, weight);
      const setShares: Record<string, Shares> = {};
      for (const s of scopeSets) setShares[s.selection.id] = ourShares(all.filter((d) => s.members.has(d.id)), vs, weight).shares;
      const against = spec.against && setShares[spec.against] ? spec.against : 'catalog';
      const base = against === 'catalog' ? cat.shares : setShares[against];
      const idsOf = new Map<string, number[]>();
      for (const d of all) {
        const b = d.reference?.bins;
        if (!b || vs.some((x) => b[x] === undefined)) continue;
        const k = vs.map((x) => b[x]).join(' | ');
        idsOf.set(k, [...(idsOf.get(k) ?? []), d.id]);
      }
      const rows: GapRow[] = [...ws.entries()]
        .filter(([k, w]) => w > (base.get(k) ?? 0))
        .map(([k, w]) => ({
          parts: k.split(' | '),
          world: w,
          ours: base.get(k) ?? 0,
          catalog: cat.shares.get(k) ?? 0,
          setShares: Object.fromEntries(Object.entries(setShares).map(([id, sh]) => [id, sh.get(k) ?? 0])),
          ids: idsOf.get(k) ?? [],
        }))
        .sort((a, b) => b.world - b.ours - (a.world - a.ours));
      const header = listed.length ? (
        <div role="radiogroup" className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
          {['catalog', ...listed.map((e) => e.selection.id)].map((k) => {
            const off = k !== 'catalog' && !scopeSets.some((s) => s.selection.id === k);
            return (
              <button
                key={k}
                role="radio"
                aria-checked={against === k}
                disabled={off}
                title={off ? `Selection ${k} is hidden` : undefined}
                onClick={() => onSpec({ ...spec, against: k })}
                className={cn('rounded px-2 py-1', against === k && !off ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground', off && 'opacity-45')}
              >
                {k === 'catalog' ? 'Rank against the Catalog' : `Against selection ${k}`}
              </button>
            );
          })}
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">Ranked against the whole Catalog; make a selection to rank against it instead.</span>
      );
      return {
        chart: <GapsTable dims={dims} rows={rows} limit={spec.limit} against={against} sets={scopeSets} onChoose={onChoose} marks={marks} focus={focus} header={header} />,
        coverage: {
          shown: cat.n,
          total,
          missing: [[dims[0].missing, total - cat.n]],
          note: `${plural(rows.length, 'under-sampled bin')}${rows.length > spec.limit ? `; the ${spec.limit} largest listed` : ''}. Shares among world points and Datasets that have ${vs.length > 1 ? 'both values' : 'a value'}.`,
        },
        perSet: null,
      };
    }
    case 'coverage': {
      if (!world?.alphaearth?.neighbours) {
        return {
          chart: <p className="py-6 text-sm text-muted-foreground">This snapshot has no AlphaEarth neighbours. Pick a snapshot built with references/compare.py --alphaearth.</p>,
          coverage: { shown: 0, total, missing: [] },
          perSet: null,
        };
      }
      const withEmb = all.filter((d) => d.values.alphaearth_x != null);
      const cov: Coverage = { shown: withEmb.length, total, missing: [['without an AlphaEarth embedding (no location)', total - withEmb.length]] };
      if (!nbQ.data)
        return {
          chart: <p className="py-6 text-sm text-muted-foreground">{nbQ.error ? (String(nbQ.error).includes('404') ? 'The API server is older than this snapshot and does not serve alphaearth_neighbours.bin yet: restart explore-api.' : `Could not load the neighbours: ${String(nbQ.error)}`) : 'Loading the AlphaEarth neighbours (10 MB)…'}</p>,
          coverage: cov,
          perSet: null,
        };
      const against = spec.against && scopeSets.some((s) => s.selection.id === spec.against) ? spec.against : 'catalog';
      return {
        chart: (
          <CoverageChart
            datasets={all}
            sets={scopeSets}
            onChoose={onChoose}
            onHover={onHover}
            marks={marks}
            focus={focus}
            world={world}
            nb={nbQ.data}
            space={spec.space}
            reach={spec.reach}
            color={spec.color ? getDim(spec.color) : null}
            against={against}
            onAgainst={(k) => onSpec({ ...spec, against: k })}
            height={full ? 460 : 320}
          />
        ),
        coverage: cov,
        perSet: shownIn(new Set(withEmb.map((d) => d.id))),
      };
    }
    case 'scatter': {
      const dx = descriptors.find((d) => d.id === spec.x);
      const dy = descriptors.find((d) => d.id === spec.y);
      const ok = (v: number | null | undefined, log: boolean) => v != null && Number.isFinite(v) && (!log || v > 0);
      const pts = all.filter((d) => ok(d.values[spec.x], spec.logX) && ok(d.values[spec.y], spec.logY));
      return {
        chart: (
          <>
            <Steady className="mb-2">
              <PairBar
                pairs={scatterPairs(descriptors)}
                x={spec.x}
                y={spec.y}
                onGo={(p) => onSpec({ ...spec, x: p.x, y: p.y, logX: p.logX, logY: p.logY, diagonal: p.diagonal })}
              />
            </Steady>
            <Scatter
              datasets={all}
              sets={sets}
              onChoose={onChoose}
              onHover={onHover}
              marks={marks}
              focus={focus}
              x={{ id: spec.x, label: dx?.label ?? spec.x, unit: dx?.unit ?? '' }}
              y={{ id: spec.y, label: dy?.label ?? spec.y, unit: dy?.unit ?? '' }}
              color={spec.color ? getDim(spec.color) : null}
              logX={spec.logX}
              logY={spec.logY}
              diagonal={spec.diagonal}
              height={full ? 460 : 320}
            />
          </>
        ),
        coverage: { shown: pts.length, total, missing: [[`without both values${spec.logX || spec.logY ? ' (or ≤ 0 on a log axis)' : ''}`, total - pts.length]] },
        perSet: shownIn(new Set(pts.map((d) => d.id))),
      };
    }
    case 'agreement': {
      const side = (id: string) => {
        const d = descriptors.find((x) => x.id === id);
        return { id, label: d?.label ?? id, unit: d?.unit ?? '' };
      };
      const pts = all.filter((d) => gapOf(d, spec.a, spec.b, spec.ratio) !== null);
      const pairs = scatterPairs(descriptors).filter((p) => p.diagonal);
      return {
        chart: (
          <>
            <Steady className="mb-2">
              <PairBar
                pairs={pairs}
                x={spec.b}
                y={spec.a}
                onGo={(p) => onSpec({ ...spec, a: p.y, b: p.x, ratio: p.logX && p.logY })}
              />
            </Steady>
            <Agreement datasets={all} sets={sets} onChoose={onChoose} onHover={onHover} marks={marks} focus={focus} a={side(spec.a)} b={side(spec.b)} ratio={spec.ratio} color={spec.color ? getDim(spec.color) : null} height={full ? 460 : 320} />
          </>
        ),
        coverage: { shown: pts.length, total, missing: [[`without both values${spec.ratio ? ' (or ≤ 0, so no ratio)' : ''}`, total - pts.length]] },
        perSet: shownIn(new Set(pts.map((d) => d.id))),
      };
    }
  }
}

/** A world comparison on a snapshot built without world references, or with a variable it lacks. */
function noWorld(total: number, none: boolean): { chart: ReactNode; coverage: Coverage; perSet: ReactNode } {
  return {
    chart: (
      <p className="py-6 text-sm text-muted-foreground">
        {none ? 'This snapshot has no world reference data. Pick a snapshot built with references/compare.py.' : 'Pick world reference variables (the “World references” group).'}
      </p>
    ),
    coverage: { shown: 0, total, missing: [] },
    perSet: null,
  };
}

/** The colour legend of Bars and Histograms (the shared one), with the selections drawn on top. */
function DimLegend({
  bars,
  dim,
  datasets,
  marks,
  focus,
  onChoose,
  onHover,
}: {
  /** Bars draw selections as bars: no dots in the legend. */
  bars?: boolean;
  dim: DimKey | null;
  datasets: Dataset[];
  marks: Mark[];
  focus?: Rule;
  onChoose: (c: Choice) => void;
  onHover?: (rule: Rule | null) => void;
}) {
  const d = dim ? getDim(dim) : null;
  const keys = d ? categories(d, datasets, 10) : [];
  // Paused selections keep their entry, so pausing one does not move the chart under it.
  const { evaluated, shown } = useExplore();
  const anySelection = evaluated.some((e) => e.members.size > 0);
  // A small selection is drawn as dots on Histograms, a line otherwise.
  const dots = spotlit(shown, datasets);
  if (!keys.length && !anySelection) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {d && <ColorLegend color={d} keys={keys} datasets={datasets} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} shape="square" />}
      <SelectionKey swatch="line" dots={bars ? undefined : dots} />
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

function DimSelect({ value, onChange, allowNone, label, only }: { value: DimKey | null; onChange: (v: DimKey | null) => void; allowNone?: string; label: string; only?: (k: DimKey) => boolean }) {
  const [open, setOpen] = useState(false);
  const { all } = useExplore();
  const count = (k: DimKey) => {
    const dim = getDim(k);
    let n = 0;
    for (const d of all) if (dim.of(d).length) n++;
    return n;
  };
  const choose = (v: DimKey | null) => {
    onChange(v);
    setOpen(false);
  };
  return (
    <Field label={label}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={cn(selectCls, 'flex min-w-36 items-center justify-between gap-2 text-left')}>
          <span className="truncate">{value ? getDim(value).label : allowNone}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-60" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-0">
          <Command>
            <CommandInput placeholder="Search features…" />
            <CommandList className="max-h-96">
              <CommandEmpty>No feature matches.</CommandEmpty>
              {allowNone && (
                <CommandGroup>
                  <CommandItem value={allowNone} onSelect={() => choose(null)}>
                    {allowNone}
                  </CommandItem>
                </CommandGroup>
              )}
              {dimGroups()
                .map((g) => ({ ...g, keys: only ? g.keys.filter(only) : g.keys }))
                .filter((g) => g.keys.length)
                .map((g) => (
                <CommandGroup key={g.group} heading={g.group}>
                  {g.keys.map((k) => {
                    const dim = getDim(k);
                    return (
                      <CommandItem key={k} value={`${dim.label} ${g.group}${dim.keywords ? ` ${dim.keywords}` : ''}`} onSelect={() => choose(k)} title={dim.help}>
                        <span className="flex-1 truncate">{dim.label}</span>
                        <span className="text-[10px] text-muted-foreground tabular-nums">{fmtCount(count(k))}</span>
                        {k === value && <Check className="size-3.5" />}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  );
}

function DescriptorSelect({ value, descriptors, onChange, allowAll, label = 'Descriptor' }: { value: string | null; descriptors: DescriptorDef[]; onChange: (v: string | null) => void; allowAll?: boolean; label?: string }) {
  const cats = [...new Set(descriptors.map((d) => d.category))];
  return (
    <Field label={label}>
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
    case 'world':
      return (
        <>
          <DimSelect label="Reference map" value={spec.variable} only={isRef} onChange={(v) => v && onChange({ ...spec, variable: v })} />
          <MeasureSelect value={spec.measure} onChange={(measure) => onChange({ ...spec, measure })} />
          <Num label="Largest" value={spec.top} min={3} max={60} onChange={(top) => onChange({ ...spec, top })} />
        </>
      );
    case 'gaps':
      return (
        <>
          <DimSelect label="Reference map" value={spec.rows} only={isRef} onChange={(v) => v && onChange({ ...spec, rows: v })} />
          <DimSelect label="Paired with" value={spec.cols} only={isRef} allowNone="Nothing" onChange={(cols) => onChange({ ...spec, cols })} />
          <MeasureSelect value={spec.measure} onChange={(measure) => onChange({ ...spec, measure })} />
          <Num label="Rows" value={spec.limit} min={5} max={200} onChange={(limit) => onChange({ ...spec, limit })} />
        </>
      );
    case 'coverage':
      return (
        <>
          <Field label="Space">
            <select className={selectCls} value={spec.space} onChange={(e) => onChange({ ...spec, space: e.target.value as 'map' | 'alphaearth' })}>
              <option value="map">Map</option>
              <option value="alphaearth">AlphaEarth space</option>
            </select>
          </Field>
          <Field label="Reach">
            <select className={selectCls} value={spec.reach} title={REACH_HELP[spec.reach]} onChange={(e) => onChange({ ...spec, reach: e.target.value as Reach })}>
              {REACHES.map((r) => (
                <option key={r} value={r} title={REACH_HELP[r]}>
                  {REACH_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          <DimSelect label="Colour" value={spec.color} allowNone="None" onChange={(color) => onChange({ ...spec, color })} />
        </>
      );
    case 'scatter':
      return (
        <>
          <DescriptorSelect label="X" value={spec.x} descriptors={descriptors} onChange={(v) => v && onChange({ ...spec, x: v })} />
          <button type="button" title="Swap X and Y" aria-label="Swap X and Y" className={squareBtn} onClick={() => onChange({ ...spec, x: spec.y, y: spec.x, logX: spec.logY, logY: spec.logX })}>
            <ArrowLeftRight className="size-4" />
          </button>
          <DescriptorSelect label="Y" value={spec.y} descriptors={descriptors} onChange={(v) => v && onChange({ ...spec, y: v })} />
          <DimSelect label="Colour" value={spec.color} allowNone="None" onChange={(color) => onChange({ ...spec, color })} />
          <CheckField label="Log X" value={spec.logX} onChange={(logX) => onChange({ ...spec, logX })} />
          <CheckField label="Log Y" value={spec.logY} onChange={(logY) => onChange({ ...spec, logY })} />
          <CheckField label="y = x line" value={spec.diagonal} onChange={(diagonal) => onChange({ ...spec, diagonal })} />
        </>
      );
    case 'agreement': {
      const skewed = (id: string) => {
        const d = descriptors.find((x) => x.id === id);
        return d ? isSkewed(d) : spec.ratio;
      };
      return (
        <>
          <DescriptorSelect label="A" value={spec.a} descriptors={descriptors} onChange={(v) => v && onChange({ ...spec, a: v, ratio: skewed(v) })} />
          <button type="button" title="Swap A and B" aria-label="Swap A and B" className={squareBtn} onClick={() => onChange({ ...spec, a: spec.b, b: spec.a })}>
            <ArrowLeftRight className="size-4" />
          </button>
          <DescriptorSelect label="B" value={spec.b} descriptors={descriptors} onChange={(v) => v && onChange({ ...spec, b: v })} />
          <DimSelect label="Colour" value={spec.color} allowNone="None" onChange={(color) => onChange({ ...spec, color })} />
          <Field label="Compare by">
            <select className={selectCls} value={spec.ratio ? 'ratio' : 'difference'} onChange={(e) => onChange({ ...spec, ratio: e.target.value === 'ratio' })}>
              <option value="ratio">Ratio, A ÷ B (counts, densities)</option>
              <option value="difference">Difference, A − B (heights, shares)</option>
            </select>
          </Field>
        </>
      );
    }
  }
}

const isRef = (k: DimKey) => k.startsWith(REF);

const squareBtn = 'inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground hover:text-foreground';

/**
 * Above every Scatter and Agreement: step through the common pairs (ours vs world maps, Method vs
 * Method, …) or jump to one. Any other pair, set in the settings, shows as a custom pair.
 */
function PairBar({ pairs, x, y, onGo }: { pairs: ScatterPair[]; x: string; y: string; onGo: (p: ScatterPair) => void }) {
  if (!pairs.length) return null;
  const at = pairIndex(pairs, x, y);
  const go = onGo;
  const step = (by: number) => go(pairs[at < 0 ? (by > 0 ? 0 : pairs.length - 1) : (at + by + pairs.length) % pairs.length]);
  const groups = [...new Set(pairs.map((p) => p.group))];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>Pair</span>
      <span className="flex min-w-0 max-w-full items-center gap-1">
        <button type="button" title="Previous pair" aria-label="Previous pair" className={squareBtn} onClick={() => step(-1)}>
          <ChevronLeft className="size-4" />
        </button>
        <select className={cn(selectCls, 'min-w-0 max-w-80 flex-1')} value={at} aria-label="Common pairs" onChange={(e) => Number(e.target.value) >= 0 && go(pairs[Number(e.target.value)])}>
          {at < 0 && <option value={-1}>Custom pair (set in the settings)</option>}
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {pairs.map((p, i) =>
                p.group === g ? (
                  <option key={i} value={i}>
                    {p.label}
                  </option>
                ) : null,
              )}
            </optgroup>
          ))}
        </select>
        <button type="button" title="Next pair" aria-label="Next pair" className={squareBtn} onClick={() => step(1)}>
          <ChevronRight className="size-4" />
        </button>
      </span>
      <span>{at < 0 ? `${pairs.length} common pairs` : `${at + 1} of ${pairs.length}`}</span>
    </div>
  );
}
