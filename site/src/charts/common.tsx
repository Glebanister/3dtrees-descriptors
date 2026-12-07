import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Evaluated, Rule } from '@/lib/selection';
import type { Dataset } from '@/lib/types';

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

export interface TipState {
  x: number;
  y: number;
  content: ReactNode;
}

/** A tooltip positioned inside a relatively positioned chart container. */
export function Tip({ tip }: { tip: TipState | null }) {
  if (!tip) return null;
  return (
    <div
      className="pointer-events-none absolute z-20 max-w-72 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
      style={{ left: tip.x + 12, top: tip.y + 12 }}
    >
      {tip.content}
    </div>
  );
}

export function localPoint(e: { clientX: number; clientY: number }, el: Element | null): { x: number; y: number } {
  const r = el?.getBoundingClientRect();
  return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
}

/** Shift (or cmd) adds straight to the step made in this View, without the menu. */
export function isWiden(e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): boolean {
  return e.shiftKey || e.metaKey || e.ctrlKey;
}

export const PICK_HINT = 'Click to select or list these Datasets; shift-click adds them to this pick.';

/** Something clicked in a chart: what it means as a rule, and which Datasets it holds now. */
export interface Choice {
  rule: Rule;
  ids: number[];
  label: string;
  x: number;
  y: number;
  widen: boolean;
}

export function choice(rule: Rule, ids: number[], label: string, e: { clientX: number; clientY: number; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): Choice {
  return { rule, ids, label, x: e.clientX, y: e.clientY, widen: isWiden(e) };
}

/** A pick drawn on its chart: a step of a selection made here, or the pick being decided. */
export interface Mark {
  rule: Rule;
  color: string;
  /** Not a step yet: the dropdown for it is open. */
  pending?: boolean;
}

/** What every chart gets besides its own settings. */
export interface ChartProps {
  /** Picks made in this chart, to show where they are. */
  marks?: Mark[];
  datasets: Dataset[];
  /** Selections that are not paused, drawn on top of the Datasets. */
  sets: Evaluated[];
  onChoose: (c: Choice) => void;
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
