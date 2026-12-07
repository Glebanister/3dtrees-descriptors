import type { ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

interface ChartFrameProps {
  id?: string;
  /** The question the chart answers. */
  title: string;
  /** One line: how to read it. */
  howToRead: string;
  /** A worked example, behind the (?). */
  example?: ReactNode;
  /** What the chart leaves out, e.g. "91 Datasets without location are not shown". */
  missing?: string | null;
  controls?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function ChartFrame({ id, title, howToRead, example, missing, controls, className, children }: ChartFrameProps) {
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
      {missing && <p className="mt-3 text-xs text-muted-foreground">Not shown: {missing}</p>}
    </section>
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
