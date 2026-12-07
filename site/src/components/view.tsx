import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleHelp, Download, Maximize2, NotebookPen, Pin, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Histogram, histValues, valueDomain } from '@/charts/histogram';
import { Matrix } from '@/charts/matrix';
import { OutlierTable } from '@/charts/outliers';
import { StackedBars } from '@/charts/stacked-bars';
import { WorldMap } from '@/charts/world-map';
import { categories, colorOf, DIM_KEYS, DIMS, labelOf, type DimKey } from '@/lib/dims';
import { download, slug, toCsv, toMarimo } from '@/lib/export';
import { fmtCount, fmtValue, plural } from '@/lib/format';
import { findOutliers, isSkewed, MIN_GROUP } from '@/lib/quality';
import type { Rule } from '@/lib/selection';
import { KIND_LABEL, type ChartSpec } from '@/lib/spec';
import type { Dataset, DescriptorDef } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';

export interface ViewProps {
  /** `p:<preset>` or `m:<own key>`. */
  viewKey: string;
  title: string;
  howToRead?: string;
  example?: string;
  /** The preset's own spec, for Reset. */
  preset?: ChartSpec;
  /** Full view: controls open and the chart large. */
  full?: boolean;
  onRemove?: () => void;
  from?: string;
}

interface Coverage {
  shown: number;
  total: number;
  missing: [string, number][];
  note?: string;
}

const area = (d: Dataset) => d.values.bbox_area_ha ?? 0;
const one = () => 1;

/** One View: a chart spec drawn over the whole Catalog with the selections on top. */
export function View({ viewKey, title, howToRead, example, preset, full, onRemove, from }: ViewProps) {
  const { all, descriptors, shown, state, specOf, setSpec, resetSpec, pin, pick } = useExplore();
  const spec = specOf(viewKey, preset ?? { kind: 'map', color: 'platform' });
  const [open, setOpen] = useState(!!full);
  const [pinned, setPinned] = useState(false);
  const edited = !!preset && !!state?.specs[viewKey];
  const onPick = (rule: Rule, mode: 'replace' | 'widen') => pick(viewKey, title, rule, mode);

  const body = useViewBody(spec, all, descriptors, shown, onPick, !!full);

  const marimo = () =>
    download(
      `${slug(title)}.py`,
      toMarimo({ title, spec, snapshot: state!.snapshot, origin: window.location.origin, selections: state!.selections, descriptors }),
      'text/x-python',
    );
  const csv = () => download(`${slug(title)}.csv`, toCsv(all, descriptors, shown), 'text/csv');

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="mb-3 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className={cn('leading-tight font-semibold', full ? 'text-lg' : 'text-base')}>{title}</h3>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{KIND_LABEL[spec.kind]}</span>
            {edited && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">edited</span>}
          </div>
          {howToRead && (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              {howToRead}
              {example && (
                <Popover>
                  <PopoverTrigger aria-label="An example of reading this chart" className="inline-flex shrink-0 rounded-full hover:text-foreground">
                    <CircleHelp className="size-4" />
                  </PopoverTrigger>
                  <PopoverContent className="w-96 text-sm leading-relaxed">{example}</PopoverContent>
                </Popover>
              )}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <IconButton label={open ? 'Hide settings' : 'Settings'} active={open} onClick={() => setOpen(!open)}>
            <SlidersHorizontal className="size-4" />
          </IconButton>
          {!full && (
            <Link
              to={`/view/${encodeURIComponent(viewKey)}`}
              title="Open full view"
              aria-label="Open full view"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Maximize2 className="size-4" />
            </Link>
          )}
          {!onRemove && (
            <IconButton
              label={pinned ? 'Pinned to My dashboard' : 'Pin to My dashboard'}
              active={pinned}
              onClick={() => {
                pin(title, spec, from ?? viewKey.replace(/^p:/, ''));
                setPinned(true);
              }}
            >
              <Pin className="size-4" />
            </IconButton>
          )}
          <IconButton label="Download the Datasets as CSV, with a column per selection" onClick={csv}>
            <Download className="size-4" />
          </IconButton>
          <IconButton label="Download as a marimo notebook (reads this server)" onClick={marimo}>
            <NotebookPen className="size-4" />
          </IconButton>
          {onRemove && (
            <IconButton label="Remove from My dashboard" onClick={onRemove}>
              <X className="size-4" />
            </IconButton>
          )}
        </div>
      </div>
      {open && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg bg-muted/40 p-3">
          <Controls spec={spec} descriptors={descriptors} onChange={(s) => setSpec(viewKey, s)} />
          {edited && (
            <button onClick={() => resetSpec(viewKey)} className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <RotateCcw className="size-3.5" /> Reset to preset
            </button>
          )}
        </div>
      )}
      {body.chart}
      <CoverageLine coverage={body.coverage} perSet={body.perSet} />
    </section>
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
  sets: ReturnType<typeof useExplore>['shown'],
  onPick: (rule: Rule, mode: 'replace' | 'widen') => void,
  full: boolean,
): { chart: ReactNode; coverage: Coverage; perSet: ReactNode } {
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
        chart: <Matrix datasets={all} sets={sets} onPick={onPick} rows={rows} cols={cols} measure={spec.measure === 'area' ? area : one} unit={spec.measure === 'area' ? 'ha' : 'Datasets'} />,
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
            {color && !sets.length && <DimLegend dim={spec.color!} datasets={all} />}
            <div className="mt-2">
              <StackedBars datasets={all} sets={sets} onPick={onPick} rows={rows} color={color} measure={spec.measure === 'area' ? area : one} unit={spec.measure === 'area' ? 'ha' : 'Datasets'} normalize={spec.normalize} top={spec.top} />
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
                    onPick={onPick}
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
            {color && !sets.length && <DimLegend dim={spec.color!} datasets={all} />}
            <Histogram datasets={usable} sets={sets} onPick={onPick} descriptor={spec.descriptor} value={value} unit={desc?.unit} log={log} domain={domain} bins={spec.bins} height={full ? 260 : 170} {...groupProps} />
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
        chart: <WorldMap datasets={all} sets={sets} onPick={onPick} color={DIMS[spec.color]} />,
        coverage: { shown: located.length, total, missing: [['without a location (local coordinates)', total - located.length]] },
        perSet: shownIn(new Set(located.map((d) => d.id))),
      };
    }
    case 'outliers': {
      const r = outliers!;
      const desc = spec.descriptor ? descriptors.find((d) => d.id === spec.descriptor) : null;
      return {
        chart: <OutlierTable outliers={r.outliers} descriptors={descriptors} baseline={spec.baseline} limit={spec.limit} sets={sets} onPick={onPick} />,
        coverage: {
          shown: r.checked,
          total,
          missing: [[spec.baseline ? `in a ${DIMS[spec.baseline].label.toLowerCase()} group with under ${MIN_GROUP} values, too few to judge` : `without a value${desc ? ` for ${desc.label}` : ''}`, total - r.checked]],
          note: `${plural(r.outliers.length, 'outlier value')} beyond ${spec.threshold} robust deviations${r.outliers.length > spec.limit ? `; the ${spec.limit} strongest listed` : ''}.`,
        },
        perSet: sets.length ? (
          <p className="flex flex-wrap gap-x-3">
            {sets.map((s) => (
              <span key={s.selection.id} style={{ color: s.color }}>
                Selection {s.selection.id}: {fmtCount(new Set(r.outliers.filter((o) => s.members.has(o.dataset.id)).map((o) => o.dataset.id)).size)} Datasets with outliers
              </span>
            ))}
          </p>
        ) : null,
      };
    }
  }
}

function DimLegend({ dim, datasets }: { dim: DimKey; datasets: Dataset[] }) {
  const d = DIMS[dim];
  const keys = categories(d, datasets, 10);
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {keys.map((k, i) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: colorOf(d, k, i) }} />
          {labelOf(d, k)}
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

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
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
          <Check label="Shares" value={spec.normalize} onChange={(normalize) => onChange({ ...spec, normalize })} />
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
          <Check label="Log axis" value={spec.log} onChange={(log) => onChange({ ...spec, log })} />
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
