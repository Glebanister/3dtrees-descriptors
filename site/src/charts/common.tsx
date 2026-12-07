import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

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

/** Mouse position relative to the chart container. */
export function localPoint(e: React.MouseEvent, el: HTMLElement | null): { x: number; y: number } {
  const r = el?.getBoundingClientRect();
  return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
}

/** Clicking selects; shift or cmd adds to the selection. */
export function selectMode(e: React.MouseEvent): 'replace' | 'add' {
  return e.shiftKey || e.metaKey || e.ctrlKey ? 'add' : 'replace';
}

export const SELECT_HINT = 'Click to select and list these Datasets, shift-click to add.';
