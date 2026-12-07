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

/** Shift (or cmd) widens the step made in this View; a plain click replaces it. */
export function pickMode(e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): 'replace' | 'widen' {
  return e.shiftKey || e.metaKey || e.ctrlKey ? 'widen' : 'replace';
}

export const PICK_HINT = 'Click to select, shift-click to add to this pick.';

/** What every chart gets besides its own settings. */
export interface ChartProps {
  datasets: Dataset[];
  /** Selections that are not paused, drawn on top of the Datasets. */
  sets: Evaluated[];
  onPick: (rule: Rule, mode: 'replace' | 'widen') => void;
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
