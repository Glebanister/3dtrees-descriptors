import type { ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { fmtCount } from '@/lib/format';

interface ChartFrameProps {
  id?: string;
  /** The question the chart answers. */
  title: string;
  /** One line: how to read it. */
  howToRead: string;
  /** A worked example, behind the (?). */
  example?: ReactNode;
  /** How many Datasets in scope the chart shows, and why the rest are missing. Every chart says it. */
  coverage: Coverage;
  controls?: ReactNode;
  className?: string;
  children: ReactNode;
}

export interface Coverage {
  shown: number;
  total: number;
  /** Why Datasets are missing: [reason, count]; zero counts are left out. */
  missing?: [string, number][];
  /** Anything else left out on purpose, e.g. smaller collections. */
  note?: string;
}

export function ChartFrame({ id, title, howToRead, example, coverage, controls, className, children }: ChartFrameProps) {
  return (
    <section id={id} className={cn('scroll-mt-28 rounded-xl border bg-card p-5', className)}>
      <div className="mb-3 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-base font-semibold leading-tight">{title}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            {howToRead}
            {example && (
              <Popover>
                <PopoverTrigger
                  aria-label="How to read this chart, with an example"
                  className="inline-flex shrink-0 rounded-full text-muted-foreground hover:text-foreground"
                >
                  <CircleHelp className="size-4" />
                </PopoverTrigger>
                <PopoverContent className="w-96 text-sm leading-relaxed">{example}</PopoverContent>
              </Popover>
            )}
          </p>
        </div>
        {controls && <div className="flex shrink-0 items-center gap-2">{controls}</div>}
      </div>
      {children}
      <CoverageLine coverage={coverage} />
    </section>
  );
}

function CoverageLine({ coverage: { shown, total, missing = [], note } }: { coverage: Coverage }) {
  const reasons = missing.filter(([, n]) => n > 0);
  const complete = shown >= total;
  return (
    <p className="mt-3 flex flex-wrap gap-x-1 text-xs text-muted-foreground">
      <span className={complete ? undefined : 'font-medium text-amber-700 dark:text-amber-500'}>
        {complete ? `All ${fmtCount(total)} Datasets in scope shown.` : `${fmtCount(shown)} of ${fmtCount(total)} Datasets in scope shown.`}
      </span>
      {reasons.length > 0 && (
        <span>Not computed or missing: {reasons.map(([r, n]) => `${fmtCount(n)} ${r}`).join('; ')}.</span>
      )}
      {note && <span>{note}</span>}
    </p>
  );
}

export function Legend({ items }: { items: { label: string; color: string; hollow?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block size-2.5 rounded-sm"
            style={it.hollow ? { border: `1.5px solid ${it.color}` } : { background: it.color }}
          />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** A small segmented control for chart options. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border bg-muted/40 p-0.5 text-xs">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded px-2 py-1 transition-colors',
            value === o.value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
