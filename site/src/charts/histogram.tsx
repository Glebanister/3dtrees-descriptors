import { useMemo, useState } from 'react';
import { scaleLinear, scaleLog } from 'd3-scale';
import { SELECTION_IDS } from '@/lib/selection';
import type { Dataset } from '@/lib/types';
import { fmtCount, fmtValue } from '@/lib/format';
import { choice, localPoint, SetCounts, Tip, useWidth, type ChartProps, type TipState, MOD } from './common';

type Value = (d: Dataset) => number | null | undefined;

interface Props extends ChartProps {
  descriptor: string;
  value: Value;
  unit?: string;
  log?: boolean;
  /** Stack bars by this category when there are no selections. */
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
export function histValues(datasets: Dataset[], value: Value, log: boolean) {
  const ok: Dataset[] = [];
  for (const d of datasets) {
    const v = value(d);
    if (v !== null && v !== undefined && Number.isFinite(v) && (!log || v > 0)) ok.push(d);
  }
  return ok;
}

export function valueDomain(datasets: Dataset[], value: Value, log: boolean): [number, number] {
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

/** Bin edges for a domain: integer bins for small integer ranges like years. */
export function binCount(dom: [number, number], bins: number, log: boolean): number {
  if (bins > 0) return bins;
  const span = dom[1] - dom[0];
  return !log && span <= 60 && Number.isInteger(dom[0]) ? Math.max(1, Math.round(span) + 1) : 32;
}

/**
 * A histogram stacked by `group`. Each selection is drawn as an outline in its colour:
 * the histogram of its own Datasets. Drag across bars to pick a value range.
 */
export function Histogram({
  datasets,
  sets,
  onChoose,
  marks = [],
  focus,
  descriptor,
  value,
  unit = '',
  log = false,
  group,
  colors = {},
  groupLabels = {},
  domain,
  bins = 0,
  height = 160,
  yMax,
}: Props) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const m = { l: 40, r: 8, t: 8, b: 22 };

  const usable = useMemo(() => histValues(datasets, value, log), [datasets, value, log]);
  const dom = domain ?? valueDomain(usable, value, log);
  const n = binCount(dom, bins, log);
  const integer = n === Math.round(dom[1] - dom[0]) + 1 && !log && bins <= 0;

  const layout = useMemo(() => {
    const t = (v: number) => (log ? Math.log10(v) : v);
    const t0 = integer ? dom[0] - 0.5 : t(dom[0]);
    const t1 = integer ? dom[1] + 0.5 : t(dom[1]);
    const step = (t1 - t0) / n || 1;
    const cells = Array.from({ length: n }, (_, i) => ({
      lo: log ? 10 ** (t0 + i * step) : t0 + i * step,
      hi: log ? 10 ** (t0 + (i + 1) * step) : t0 + (i + 1) * step,
      items: [] as Dataset[],
    }));
    for (const d of usable) {
      const i = Math.min(n - 1, Math.max(0, Math.floor((t(value(d)!) - t0) / step)));
      cells[i].items.push(d);
    }
    return cells;
  }, [usable, value, log, dom, n, integer]);

  const groups = useMemo(() => [...new Set(usable.map((d) => (group ? group(d) : '')))], [usable, group]);
  const xDom: [number, number] = [layout[0].lo, layout[layout.length - 1].hi];
  const x = (log ? scaleLog() : scaleLinear()).domain(xDom).range([m.l, Math.max(m.l + 10, width - m.r)]);
  const top = yMax ?? Math.max(1, ...layout.map((c) => c.items.length));
  const y = scaleLinear().domain([0, top]).range([height - m.b, m.t]).nice();
  const ticks = log ? logTicks(xDom) : integer ? yearTicks(dom) : x.ticks(5);
  const fmtEdge = (v: number) => (integer ? String(Math.round(v)) : fmtValue(v, unit));
  const rangeOf = (a: number, b: number): [number, number] =>
    integer ? [Math.round(layout[a].lo + 0.5), Math.round(layout[b].hi - 0.5)] : [layout[a].lo, layout[b].hi];

  const binTip = (e: React.MouseEvent, a: number, b: number, dragging: boolean): TipState => {
    const items = layout.slice(a, b + 1).flatMap((c) => c.items);
    const [lo, hi] = rangeOf(a, b);
    return {
      ...localPoint(e, ref.current),
      content: (
        <>
          <div className="font-medium">{lo === hi && integer ? lo : `${fmtEdge(lo)} – ${fmtEdge(hi)}`}</div>
          <div>{fmtCount(items.length)} Datasets</div>
          {group &&
            groups.map((g) => {
              const k = items.filter((d) => group(d) === g).length;
              return k ? (
                <div key={g} className="text-muted-foreground">
                  {groupLabels[g] ?? g}: {fmtCount(k)}
                </div>
              ) : null;
            })}
          <SetCounts sets={sets} items={items} fmt={fmtCount} />
          <div className="text-muted-foreground">
            {dragging ? `Release to see this range; hold ${MOD} to pick it.` : `Click or drag across bars to see their Datasets; ${MOD}-click or ${MOD}-drag picks, ${MOD}-click a picked range takes it out.`}
          </div>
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
            setDrag(null);
            setTip(null);
            const [lo, hi] = rangeOf(a, b);
            onChoose(
              choice(
                { type: 'range', descriptor, ranges: [[lo, hi]] },
                layout.slice(a, b + 1).flatMap((c) => c.items.map((d) => d.id)),
                lo === hi && integer ? String(lo) : `${fmtEdge(lo)} – ${fmtEdge(hi)}`,
                e,
              ),
            );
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
            const inFocus = focus?.type === 'range' && focus.descriptor === descriptor && focus.ranges.some(([lo, hi]) => (integer ? c.lo + 0.5 >= lo && c.hi - 0.5 <= hi : c.lo >= lo - 1e-9 && c.hi <= hi + 1e-9));
            const inDrag = inFocus || (drag && i >= Math.min(drag.from, drag.to) && i <= Math.max(drag.from, drag.to));
            let acc = 0;
            return (
              <g
                key={i}
                className="cursor-pointer"
                onMouseDown={() => setDrag({ from: i, to: i })}
                onMouseEnter={() => drag && setDrag({ ...drag, to: i })}
                onMouseMove={(e) =>
                  setTip(drag ? binTip(e, Math.min(drag.from, i), Math.max(drag.from, i), true) : binTip(e, i, i, false))
                }
              >
                <rect
                  x={x0}
                  y={m.t}
                  width={w + 1}
                  height={height - m.b - m.t}
                  fill={inDrag ? 'var(--foreground)' : 'transparent'}
                  fillOpacity={0.08}
                />
                {groups.map((g) => {
                  const k = group ? c.items.filter((d) => group(d) === g).length : c.items.length;
                  if (!k) return null;
                  const yTop = y(acc + k);
                  const h = y(acc) - yTop;
                  acc += k;
                  return (
                    <rect key={g} x={x0} y={yTop} width={w} height={h} fill={colors[g] ?? 'var(--base-mark)'} opacity={sets.length ? 0.45 : 0.85} />
                  );
                })}
              </g>
            );
          })}
          {marks.flatMap((mk) => {
            if (mk.rule.type !== 'range' || mk.rule.descriptor !== descriptor) return [];
            // Neighbouring picked bins make one ring. Every ring spans the full height, and
            // each selection's ring sits a little further inside, so none hides another.
            const k = SELECTION_IDS.indexOf(mk.selection);
            const spans = mk.rule.ranges
              .map(([lo, hi]) => [Math.max(xDom[0], integer ? lo - 0.5 : lo), Math.min(xDom[1], integer ? hi + 0.5 : hi)] as [number, number])
              .filter(([a, b]) => b > a && !(log && a <= 0))
              .sort((p, q) => p[0] - q[0])
              .reduce<[number, number][]>((acc, r) => {
                const last = acc[acc.length - 1];
                if (last && r[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], r[1]);
                else acc.push([...r]);
                return acc;
              }, []);
            return spans.map(([a, b], ri) => {
              const inset = 1 + k * 3;
              const x0 = x(a) + inset - 1;
              const w = Math.max(2, x(b) - x(a) - 2 * inset + 1);
              const top = m.t - 4 + inset;
              return (
                <rect
                  key={`${mk.selection}-${ri}`}
                  pointerEvents="none"
                  x={x0}
                  y={top}
                  width={w}
                  height={Math.max(2, height - m.b - top - inset + 2)}
                  rx={3}
                  fill={mk.color}
                  fillOpacity={0.06}
                  stroke={mk.color}
                  strokeWidth={2}
                />
              );
            });
          })}
          {sets.map((s) => {
            // The selection's own histogram, as a stepped outline.
            let d = '';
            layout.forEach((c, i) => {
              const k = c.items.filter((it) => s.members.has(it.id)).length;
              const x0 = x(c.lo);
              const x1 = x(c.hi);
              d += `${i ? 'L' : 'M'}${x0},${y(k)}L${x1},${y(k)}`;
            });
            return (
              <g key={s.selection.id} pointerEvents="none">
                <path d={d} fill="none" stroke="var(--background)" strokeWidth={4.5} strokeLinejoin="round" />
                <path d={d} fill="none" stroke={s.color} strokeWidth={2.25} strokeLinejoin="round" />
              </g>
            );
          })}
          <line x1={m.l} x2={width - m.r} y1={height - m.b} y2={height - m.b} className="stroke-muted-foreground/50" />
          {ticks.map((t) => (
            <text key={t} x={x(t)} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[10px] tabular-nums">
              {integer ? t : fmtValue(t)}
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

function yearTicks([lo, hi]: [number, number]): number[] {
  const step = Math.max(1, Math.ceil((hi - lo) / 8));
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}
