import { useMemo, useState } from 'react';
import { scaleLinear, scaleLog } from 'd3-scale';
import { SELECTION_IDS, type Range } from '@/lib/selection';
import type { DimKey } from '@/lib/dims';
import type { Dataset } from '@/lib/types';
import { fmtCount, fmtValue } from '@/lib/format';
import { choice, litCategories, litOpacity, localPoint, Pulse, SetCounts, spotlit, Tip, useWidth, type ChartProps, type TipState, MOD } from './common';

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
  /** The colour dimension behind `group`: with it, a coloured part of a column can be picked on its own. */
  dim?: DimKey;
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
 * the histogram of its own Datasets. Drag across bars to pick a value range; a click or drag
 * that starts on a coloured part keeps only that colour, like a segment of a stacked bar.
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
  dim,
  domain,
  bins = 0,
  height = 160,
  yMax,
}: Props) {
  const [drag, setDrag] = useState<{ from: number; to: number; cat?: string } | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const m = { l: 40, r: 8, t: 8, b: 22 };
  // A hovered legend entry (or its open dropdown): the other colours step back.
  const legendLit = litCategories(focus, dim);

  const usable = useMemo(() => histValues(datasets, value, log), [datasets, value, log]);
  const spot = spotlit(sets, usable);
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

  /** Is a bin inside a picked value range? */
  const binIn = (c: { lo: number; hi: number }, [lo, hi]: Range) =>
    integer ? c.lo + 0.5 >= lo && c.hi - 0.5 <= hi : c.lo >= lo - 1e-9 && c.hi <= hi + 1e-9;
  /** The coloured part under the pointer, when parts can be picked. */
  const catAt = (e: React.MouseEvent) => {
    if (!dim || !group) return undefined;
    const cat = (e.target as Element).getAttribute('data-cat');
    return cat ? cat : undefined;
  };
  const itemsOf = (a: number, b: number, cat?: string) =>
    layout.slice(a, b + 1).flatMap((c) => (cat === undefined ? c.items : c.items.filter((d) => group!(d) === cat)));
  const labelOf = (a: number, b: number, cat?: string) => {
    const [lo, hi] = rangeOf(a, b);
    const r = lo === hi && integer ? String(lo) : `${fmtEdge(lo)} – ${fmtEdge(hi)}`;
    return cat === undefined ? r : `${groupLabels[cat] ?? cat} · ${r}`;
  };

  const binTip = (e: React.MouseEvent, a: number, b: number, dragging: boolean, cat?: string): TipState => {
    const items = itemsOf(a, b, cat);
    return {
      ...localPoint(e, ref.current),
      content: (
        <>
          <div className="font-medium">{labelOf(a, b, cat)}</div>
          <div>{fmtCount(items.length)} Datasets</div>
          {group && cat === undefined &&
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
            {dragging
              ? `Release to see this range; hold ${MOD} to pick it.`
              : `Click or drag across bars to see their Datasets; ${MOD}-click or ${MOD}-drag picks, ${MOD}-click a picked range takes it out.${dim ? ' Start on a colour to keep only that colour.' : ''}`}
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
            const cat = drag.cat;
            onChoose(
              choice(
                cat === undefined ? { type: 'range', descriptor, ranges: [[lo, hi]] } : { type: 'range', descriptor, dim, ranges: [[lo, hi, cat]] },
                itemsOf(a, b, cat).map((d) => d.id),
                labelOf(a, b, cat),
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
            // Lit: the whole column, or only some colours of it.
            const focused = focus?.type === 'range' && focus.descriptor === descriptor ? focus.ranges.filter((r) => binIn(c, r)) : [];
            const dragged = drag && i >= Math.min(drag.from, drag.to) && i <= Math.max(drag.from, drag.to);
            const litCats = new Set<string>([...focused.flatMap((r) => (r[2] !== undefined ? [r[2]] : [])), ...(dragged && drag.cat !== undefined ? [drag.cat] : [])]);
            const inDrag = focused.some((r) => r[2] === undefined) || (dragged && drag.cat === undefined);
            let acc = 0;
            return (
              <g
                key={i}
                className="cursor-pointer"
                onMouseDown={(e) => setDrag({ from: i, to: i, cat: catAt(e) })}
                onMouseEnter={() => drag && setDrag({ ...drag, to: i })}
                onMouseMove={(e) =>
                  setTip(drag ? binTip(e, Math.min(drag.from, i), Math.max(drag.from, i), true, drag.cat) : binTip(e, i, i, false, catAt(e)))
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
                  const lit = litCats.has(g);
                  return (
                    <rect
                      key={g}
                      data-cat={g}
                      x={x0}
                      y={yTop}
                      width={w}
                      height={h}
                      fill={colors[g] ?? 'var(--base-mark)'}
                      fillOpacity={legendLit ? litOpacity(legendLit, g, 1) : lit ? 1 : sets.length ? 0.45 : 0.85}
                      stroke={lit ? 'var(--foreground)' : undefined}
                      strokeWidth={lit ? 1.5 : undefined}
                    />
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
            const rule = mk.rule;
            // A coloured part gets its own ring in every column it spans, as a bar segment does.
            const parts = rule.ranges.flatMap((r) => {
              if (r[2] === undefined || !group || rule.dim !== dim) return [];
              return layout.flatMap((c, ci) => {
                if (!binIn(c, r)) return [];
                let below = 0;
                for (const g of groups) {
                  const k = c.items.filter((d) => group(d) === g).length;
                  if (g === r[2]) return k ? [{ ci, lo: below, hi: below + k }] : [];
                  below += k;
                }
                return [];
              });
            });
            const inset = 1 + k * 1.5;
            const partRings = parts.map((p) => {
              const x0 = x(layout[p.ci].lo) - 1 + inset;
              const w = Math.max(2, x(layout[p.ci].hi) - x(layout[p.ci].lo) + 1 - 2 * inset);
              const yTop = y(p.hi) - 1 + inset;
              return (
                <rect
                  key={`${mk.selection}-p${p.ci}-${p.lo}`}
                  pointerEvents="none"
                  x={x0}
                  y={yTop}
                  width={w}
                  height={Math.max(2, y(p.lo) - y(p.hi) + 2 - 2 * inset)}
                  rx={2}
                  fill="none"
                  stroke={mk.color}
                  strokeWidth={2}
                />
              );
            });
            const spans = rule.ranges
              .filter((r) => r[2] === undefined)
              .map(([lo, hi]) => [Math.max(xDom[0], integer ? lo - 0.5 : lo), Math.min(xDom[1], integer ? hi + 0.5 : hi)] as [number, number])
              .filter(([a, b]) => b > a && !(log && a <= 0))
              .sort((p, q) => p[0] - q[0])
              .reduce<[number, number][]>((acc, r) => {
                const last = acc[acc.length - 1];
                if (last && r[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], r[1]);
                else acc.push([...r]);
                return acc;
              }, []);
            return [...partRings, ...spans.map(([a, b], ri) => {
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
            })];
          })}
          {spot.size > 0 &&
            // A small selection: each of its Datasets is a dot, stacked in its bin from the axis up.
            layout.flatMap((c, i) => {
              const x0 = x(c.lo);
              const x1 = x(c.hi);
              const small = sets.filter((s) => spot.has(s.selection.id));
              const per = small.map((s) => c.items.filter((it) => s.members.has(it.id)));
              const cols = per.filter((p) => p.length).length;
              // Each selection gets a slot of the bin; its dots fill the slot row by row from the
              // axis up, shrinking only when there are too many to fit at full size.
              const slot = Math.max(6, (x1 - x0 - 2) / Math.max(1, cols));
              const room = height - m.b - m.t - 4;
              let col = 0;
              return per.flatMap((ds, si) => {
                if (!ds.length) return [];
                const s = small[si];
                const center = (x0 + x1) / 2 + (col++ - (cols - 1) / 2) * slot;
                let step = 9;
                if (Math.floor(slot / step) * Math.floor(room / step) < ds.length) step = Math.max(3, Math.sqrt((slot * room) / ds.length));
                const across = Math.max(1, Math.min(ds.length, Math.floor(slot / step)));
                const r = Math.max(1.5, step / 2 - 0.5);
                return ds.map((d, j) => {
                  const cx = center + ((j % across) - (across - 1) / 2) * step;
                  const cy = height - m.b - r - 1.5 - Math.floor(j / across) * step;
                  return (
                    <g key={`${i}-${s.selection.id}-${d.id}`} pointerEvents="none">
                      <Pulse cx={cx} cy={cy} r={r} color={s.color} />
                      <circle cx={cx} cy={cy} r={r} fill={s.color} stroke="var(--background)" strokeWidth={r > 3 ? 1.5 : 1} />
                    </g>
                  );
                });
              });
            })}
          {sets.filter((s) => !spot.has(s.selection.id)).map((s) => {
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
