import { useMemo, useState } from 'react';
import { scaleLinear, scaleLog } from 'd3-scale';
import type { Dataset } from '@/lib/types';
import { fmtCount, fmtValue } from '@/lib/format';
import { SELECTED_COLOR } from '@/lib/meaning';
import { useExplore } from '@/state/explore';
import { localPoint, selectMode, Tip, useWidth, type TipState } from './common';

interface Props {
  datasets: Dataset[];
  value: (d: Dataset) => number | null | undefined;
  unit?: string;
  log?: boolean;
  /** Stack bars by this category; one colour per key. */
  group?: (d: Dataset) => string;
  colors?: Record<string, string>;
  groupLabels?: Record<string, string>;
  /** Shared x domain, for small multiples. */
  domain?: [number, number];
  bins?: number;
  height?: number;
  /** Fixed y maximum, for small multiples on one scale. */
  yMax?: number;
}

/** Usable values for a histogram (finite, and positive on a log axis). */
export function histValues(datasets: Dataset[], value: Props['value'], log: boolean) {
  const ok: Dataset[] = [];
  for (const d of datasets) {
    const v = value(d);
    if (v !== null && v !== undefined && Number.isFinite(v) && (!log || v > 0)) ok.push(d);
  }
  return ok;
}

export function valueDomain(datasets: Dataset[], value: Props['value'], log: boolean): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const d of histValues(datasets, value, log)) {
    const v = value(d)!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) return log ? [1, 10] : [0, 1];
  if (lo === hi) return log ? [lo / 2, hi * 2] : [lo - 0.5, hi + 0.5];
  return [lo, hi];
}

/** A histogram stacked by category; clicking a bar selects its Datasets. */
export function Histogram({
  datasets,
  value,
  unit = '',
  log = false,
  group,
  colors = {},
  groupLabels = {},
  domain,
  bins = 32,
  height = 160,
  yMax,
}: Props) {
  const { selected, selectBlock } = useExplore();
  // Drag across bars to select a range of bins; a click selects one bin.
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const m = { l: 40, r: 8, t: 6, b: 22 };

  const usable = useMemo(() => histValues(datasets, value, log), [datasets, value, log]);
  const dom = domain ?? valueDomain(usable, value, log);

  const layout = useMemo(() => {
    const t = (v: number) => (log ? Math.log10(v) : v);
    const t0 = t(dom[0]);
    const t1 = t(dom[1]);
    const step = (t1 - t0) / bins || 1;
    const cells = Array.from({ length: bins }, (_, i) => ({
      lo: log ? 10 ** (t0 + i * step) : t0 + i * step,
      hi: log ? 10 ** (t0 + (i + 1) * step) : t0 + (i + 1) * step,
      items: [] as Dataset[],
    }));
    for (const d of usable) {
      const i = Math.min(bins - 1, Math.max(0, Math.floor((t(value(d)!) - t0) / step)));
      cells[i].items.push(d);
    }
    return cells;
  }, [usable, value, log, dom, bins]);

  const groups = useMemo(() => [...new Set(usable.map((d) => (group ? group(d) : '')))], [usable, group]);
  const x = (log ? scaleLog() : scaleLinear()).domain(dom).range([m.l, Math.max(m.l + 10, width - m.r)]);
  const top = yMax ?? Math.max(1, ...layout.map((c) => c.items.length));
  const y = scaleLinear().domain([0, top]).range([height - m.b, m.t]).nice();
  const ticks = log ? logTicks(dom) : x.ticks(5);

  const rangeTip = (e: React.MouseEvent, d: { from: number }, i: number): TipState => {
    const [a, b] = [Math.min(d.from, i), Math.max(d.from, i)];
    const n = layout.slice(a, b + 1).reduce((acc, c) => acc + c.items.length, 0);
    return {
      ...localPoint(e, ref.current),
      content: (
        <>
          <div className="font-medium">
            {fmtValue(layout[a].lo, unit)} – {fmtValue(layout[b].hi, unit)}
          </div>
          <div>{fmtCount(n)} Datasets; release to select</div>
        </>
      ),
    };
  };

  return (
    <div
      ref={ref}
      className="relative select-none"
      onMouseLeave={() => {
        setTip(null);
        setDrag(null);
      }}
    >
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Histogram; drag across bars to select a range"
          onMouseUp={(e) => {
            if (!drag) return;
            const [a, b] = [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)];
            const ids = layout.slice(a, b + 1).flatMap((c) => c.items.map((d) => d.id));
            setDrag(null);
            if (ids.length) selectBlock(ids, selectMode(e));
          }}
        >
          {y.ticks(3).map((t) => (
            <g key={t} transform={`translate(0, ${y(t)})`}>
              <line x1={m.l} x2={width - m.r} className="stroke-border" />
              <text x={m.l - 6} dy="0.35em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                {fmtCount(t)}
              </text>
            </g>
          ))}
          {layout.map((c, i) => {
            const x0 = x(c.lo);
            const w = Math.max(1, x(c.hi) - x0 - 1);
            let acc = 0;
            const nSel = selected.size ? c.items.filter((d) => selected.has(d.id)).length : 0;
            return (
              <g
                key={i}
                className="cursor-pointer"
                onMouseDown={() => setDrag({ from: i, to: i })}
                onMouseEnter={() => drag && setDrag({ ...drag, to: i })}
                onMouseMove={(e) =>
                  setTip(drag ? rangeTip(e, drag, i) : {
                    ...localPoint(e, ref.current),
                    content: (
                      <>
                        <div className="font-medium">
                          {fmtValue(c.lo, unit)} – {fmtValue(c.hi, unit)}
                        </div>
                        <div>{fmtCount(c.items.length)} Datasets</div>
                        {group &&
                          groups.map((g) => {
                            const n = c.items.filter((d) => group(d) === g).length;
                            return n ? (
                              <div key={g} className="text-muted-foreground">
                                {groupLabels[g] ?? g}: {fmtCount(n)}
                              </div>
                            ) : null;
                          })}
                        {nSel > 0 && <div style={{ color: SELECTED_COLOR }}>{fmtCount(nSel)} selected</div>}
                        {c.items.length > 0 && <div className="text-muted-foreground">Click to select, or drag across bars for a range.</div>}
                      </>
                    ),
                  })
                }
              >
                <rect
                  x={x0}
                  y={m.t}
                  width={w + 1}
                  height={height - m.b - m.t}
                  fill={drag && i >= Math.min(drag.from, drag.to) && i <= Math.max(drag.from, drag.to) ? SELECTED_COLOR : 'transparent'}
                  fillOpacity={0.12}
                />
                {groups.map((g) => {
                  const n = group ? c.items.filter((d) => group(d) === g).length : c.items.length;
                  if (!n) return null;
                  const yTop = y(acc + n);
                  const h = y(acc) - yTop;
                  acc += n;
                  return (
                    <rect
                      key={g}
                      x={x0}
                      y={yTop}
                      width={w}
                      height={h}
                      fill={colors[g] ?? 'var(--chart-3)'}
                      opacity={selected.size ? 0.4 : 0.85}
                    />
                  );
                })}
                {nSel > 0 && (
                  <rect
                    x={x0 + 0.5}
                    y={y(nSel)}
                    width={Math.max(0, w - 1)}
                    height={y(0) - y(nSel)}
                    fill="none"
                    stroke={SELECTED_COLOR}
                    strokeWidth={1.5}
                  />
                )}
              </g>
            );
          })}
          <line x1={m.l} x2={width - m.r} y1={height - m.b} y2={height - m.b} className="stroke-muted-foreground/50" />
          {ticks.map((t) => (
            <text
              key={t}
              x={x(t)}
              y={height - 6}
              textAnchor="middle"
              className="fill-muted-foreground text-[10px] tabular-nums"
            >
              {fmtValue(t)}
            </text>
          ))}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  );
}

function logTicks([lo, hi]: [number, number]): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    const v = 10 ** e;
    if (v >= lo && v <= hi) out.push(v);
  }
  return out.length >= 2 ? out : [lo, hi];
}
