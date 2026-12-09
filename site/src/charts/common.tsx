import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { colorOf, labelOf, type Dim, type DimKey } from '@/lib/dims';
import { matches, type Evaluated, type Rule, type SelectionId } from '@/lib/selection';
import type { Dataset } from '@/lib/types';
import { cn } from '@/lib/utils';
import { fmtCount } from '@/lib/format';
import { useExplore } from '@/state/explore';

/** Width of a container, kept current on resize. */
export function useWidth<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/**
 * A block that never shrinks while `resetKey` stays the same: it keeps the tallest height its
 * content has had. Put it around anything above a chart whose height follows the settings
 * (titles, hints, legends, pickers), so changing a setting never moves the chart up or down
 * and the two states can be compared in place.
 */
export function Steady({ resetKey, className, children }: { resetKey?: string; className?: string; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [min, setMin] = useState(0);
  useEffect(() => setMin(0), [resetKey]);
  useEffect(() => {
    if (!inner.current) return;
    const ro = new ResizeObserver(([e]) => setMin((m) => Math.max(m, Math.ceil(e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height))));
    ro.observe(inner.current);
    return () => ro.disconnect();
  }, [resetKey]);
  return (
    <div className={className} style={{ minHeight: min || undefined }}>
      <div ref={inner}>{children}</div>
    </div>
  );
}

export interface TipState {
  x: number;
  y: number;
  /** Width of the chart container, to keep the tip inside it. */
  w?: number;
  content: ReactNode;
}

/** A tooltip positioned inside a relatively positioned chart container; it opens leftwards near the right edge. */
export function Tip({ tip }: { tip: TipState | null }) {
  if (!tip) return null;
  const box = tip.w ?? Infinity;
  const left = tip.x + 12 + 288 > box;
  return (
    <div
      className="pointer-events-none absolute z-20 w-max max-w-72 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
      style={left ? { right: Math.max(0, box - tip.x + 12), top: tip.y + 12 } : { left: tip.x + 12, top: tip.y + 12 }}
    >
      {tip.content}
    </div>
  );
}

export function localPoint(e: { clientX: number; clientY: number }, el: Element | null): { x: number; y: number; w?: number } {
  const r = el?.getBoundingClientRect();
  return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0), w: r?.width };
}

/** ⌘ on a Mac, Ctrl elsewhere: the key that turns a click from looking into picking. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** A click with ⌘ (or Ctrl) picks; a plain click only looks. */
export function isSelect(e: { metaKey: boolean; ctrlKey: boolean }): boolean {
  return e.metaKey || e.ctrlKey;
}

export const PICK_HINT = `Click to see these Datasets; ${MOD}-click to pick them for the selection, ${MOD}-click again to take them out.`;

/** Something clicked in a chart: what it means as a rule, and which Datasets it holds now. */
export interface Choice {
  rule: Rule;
  ids: number[];
  label: string;
  x: number;
  y: number;
  /** ⌘-click: pick (or unpick) rather than look. */
  select: boolean;
}

export function choice(rule: Rule, ids: number[], label: string, e: { clientX: number; clientY: number; metaKey: boolean; ctrlKey: boolean }): Choice {
  return { rule, ids, label, x: e.clientX, y: e.clientY, select: isSelect(e) };
}

/** A pick drawn on its chart, as a ring in its selection's colour. */
export interface Mark {
  rule: Rule;
  color: string;
  /** Whose pick it is: rings of different selections nest by this order. */
  selection: SelectionId;
}

/** What every chart gets besides its own settings. */
export interface ChartProps {
  /** Picks made in this chart, to show where they are. */
  marks?: Mark[];
  /** What the open dropdown is showing: it keeps its hover highlight meanwhile. */
  focus?: Rule;
  datasets: Dataset[];
  /** Selections that are not paused, drawn on top of the Datasets. */
  sets: Evaluated[];
  onChoose: (c: Choice) => void;
  /** Hovering something outside the marks (a legend entry): the View lights it up as `focus`. */
  onHover?: (rule: Rule | null) => void;
}

/** The colour categories `focus` is about (a legend entry hovered, or its dropdown open); null when it is about something else. */
export function litCategories(focus: Rule | undefined, dim: DimKey | undefined): Set<string> | null {
  return focus?.type === 'cats' && dim && focus.dim === dim ? new Set(focus.values) : null;
}

/** Opacity of a mark of category `k` while `lit` categories are in focus; `rest` otherwise. */
export function litOpacity(lit: Set<string> | null, k: string | undefined, rest: number): number {
  return lit ? (k !== undefined && lit.has(k) ? 1 : 0.12) : rest;
}

/**
 * The legend of a chart's colour, the same on every chart: hover lights a category up on the
 * chart, a click opens its Datasets, a ⌘-click picks them all. A pick shows as a ring.
 */
export function ColorLegend({
  color,
  keys,
  datasets,
  marks = [],
  focus,
  onChoose,
  onHover,
  shape = 'dot',
}: {
  color: Dim;
  keys: string[];
  datasets: Dataset[];
  marks?: Mark[];
  focus?: Rule;
  onChoose: (c: Choice) => void;
  onHover?: (rule: Rule | null) => void;
  shape?: 'dot' | 'square';
}) {
  const lit = litCategories(focus, color.key);
  return (
    <>
      {keys.map((k, i) => {
        const rule: Rule = { type: 'cats', dim: color.key, values: [k] };
        const items = datasets.filter((d) => matches(rule, d));
        const mk = marks.find((m) => m.rule.type === 'cats' && m.rule.dim === color.key && m.rule.values.includes(k));
        return (
          <button
            key={k}
            type="button"
            className={cn('inline-flex items-center gap-1.5 rounded px-1 hover:bg-muted hover:text-foreground', lit?.has(k) && 'bg-muted text-foreground')}
            style={mk ? { boxShadow: `0 0 0 2px ${mk.color}` } : undefined}
            title={`Click to see these ${items.length}; ${MOD}-click to pick them all`}
            onMouseEnter={() => onHover?.(rule)}
            onMouseLeave={() => onHover?.(null)}
            onClick={(e) => onChoose(choice(rule, items.map((d) => d.id), labelOf(color, k), e))}
          >
            <span className={cn('inline-block size-2.5', shape === 'dot' ? 'rounded-full' : 'rounded-sm')} style={{ background: colorOf(color, k, i) }} /> {labelOf(color, k)}
            <span className="tabular-nums opacity-70">{items.length}</span>
          </button>
        );
      })}
    </>
  );
}

/** Counts per selection, as coloured chips. */
export function SetCounts({ sets, items, fmt = String }: { sets: Evaluated[]; items: Dataset[]; fmt?: (n: number) => string }) {
  if (!sets.length) return null;
  return (
    <>
      {sets.map((s) => {
        const n = items.filter((d) => s.members.has(d.id)).length;
        return (
          <div key={s.selection.id} style={{ color: s.color }}>
            Selection {s.selection.id}: {fmt(n)}
          </div>
        );
      })}
    </>
  );
}

/**
 * A selection with at most this many Datasets in a chart is "small": its Datasets get bigger
 * marks and a pulsing ring, so a handful of dots among two thousand can be found at a glance.
 */
export const SPOTLIGHT_MAX = 40;

/** The shown selections that are small in this chart, each judged on its own (counting only the Datasets the chart draws). */
export function spotlit(sets: Evaluated[], drawn: { id: number }[]): Set<SelectionId> {
  const out = new Set<SelectionId>();
  if (!sets.length) return out;
  const ids = new Set(drawn.map((d) => d.id));
  for (const s of sets) {
    let n = 0;
    for (const id of s.members) if (ids.has(id) && ++n > SPOTLIGHT_MAX) break;
    if (n > 0 && n <= SPOTLIGHT_MAX) out.add(s.selection.id);
  }
  return out;
}

/** A ring that grows out of a mark and fades, again and again (still for reduced motion). */
export function Pulse({ cx, cy, r, color }: { cx: number; cy: number; r: number; color: string }) {
  return <circle className="spot-pulse" cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />;
}

/**
 * Every selection in a chart's legend, paused ones too (dimmed), so pausing one never moves the
 * chart. Each entry is a switch: click to hide the selection from all charts, or bring it back.
 */
export function SelectionKey({ swatch: base = 'dot', dots }: { swatch?: 'dot' | 'ring' | 'line'; dots?: Set<SelectionId> }) {
  const { evaluated, updateSelection } = useExplore();
  const list = evaluated.filter((e) => e.members.size > 0);
  return (
    <>
      {list.map((e) => {
        const off = !!e.selection.paused;
        const id = e.selection.id;
        // A spotlit selection is drawn as solid dots, whatever the chart's usual mark.
        const swatch = dots?.has(id) ? 'dot' : base;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={!off}
            title={off ? `Show selection ${id} on the charts` : `Hide selection ${id} from the charts`}
            onClick={(ev) => {
              ev.stopPropagation();
              updateSelection(id, (s) => ({ ...s, paused: !s.paused }));
            }}
            className={cn('-mx-1 inline-flex items-center gap-1.5 rounded px-1 transition-opacity hover:bg-muted hover:text-foreground', off && 'opacity-45')}
          >
            {swatch === 'line' ? (
              <span className="inline-block h-[3px] w-4 rounded" style={{ background: off ? 'transparent' : e.color, outline: off ? `1px dashed ${e.color}` : undefined }} />
            ) : swatch === 'ring' ? (
              <span className={cn('inline-block size-3 rounded-full', off ? 'border-[1.5px] border-dashed' : 'border-[2.5px]')} style={{ borderColor: e.color }} />
            ) : (
              <span className={cn('inline-block size-2.5 rounded-full', off && 'border-[1.5px] border-dashed')} style={off ? { borderColor: e.color } : { background: e.color }} />
            )}
            <span className={cn(off && 'line-through decoration-1')}>Selection {id}</span>
            <span className="tabular-nums opacity-70">{fmtCount(e.members.size)}</span>
          </button>
        );
      })}
    </>
  );
}
