import { useMemo, useRef, useState } from 'react';
import { categories, colorOf, labelOf, type Dim } from '@/lib/dims';
import { matches } from '@/lib/selection';
import { fmtCompact, fmtValue, plural } from '@/lib/format';
import type { Dataset } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useExplore } from '@/state/explore';
import { choice, ColorLegend, isSelect, litCategories, litOpacity, localPoint, MOD, Pulse, SelectionKey, SetCounts, spotlit, Steady, Tip, useWidth, type ChartProps, type TipState } from './common';

interface Props extends ChartProps {
  x: { id: string; label: string; unit: string };
  y: { id: string; label: string; unit: string };
  color: Dim | null;
  logX: boolean;
  logY: boolean;
  /** Draw y = x. */
  diagonal: boolean;
  height: number;
  /** Point clouds drawn as density behind the Datasets, in the same x/y space (e.g. world forest in AlphaEarth space). */
  density?: DensityLayer[];
  /** Text labels in data space with a hover tip (e.g. AlphaEarth types at their centres). */
  labels?: { xy: [number, number]; text: string; tip: React.ReactNode }[];
  /** Under the chart, after the legend; replaces the default line. */
  footer?: React.ReactNode;
  /** Horizontal lines across the chart with a hover tip (e.g. a median and its 95% range). */
  rules?: { y: number; color?: string; dash?: string; muted?: boolean; tip: React.ReactNode }[];
  /** More lines for a point's tip, after the x and y values. */
  tipExtra?: (d: Dataset) => React.ReactNode;
}

const BASE = 'var(--base-mark)';
const M = { l: 52, r: 12, t: 8, b: 36 };

function ticks(lo: number, hi: number, log: boolean): number[] {
  if (log) {
    const out: number[] = [];
    // Under about two decades (e.g. a ratio from 0.2× to 5×), add 2 and 5 between the powers of ten.
    const steps = Math.log10(hi / lo) < 2.5 ? [1, 2, 5] : [1];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of steps) out.push(Number((m * 10 ** e).toPrecision(6)));
    return out.filter((t) => t >= lo && t <= hi);
  }
  const step = 10 ** Math.floor(Math.log10((hi - lo) / 4 || 1));
  const s = [1, 2, 5, 10].map((m) => m * step).find((v) => (hi - lo) / v <= 6) ?? step * 10;
  const out: number[] = [];
  for (let t = Math.ceil(lo / s) * s; t <= hi; t += s) out.push(Number(t.toPrecision(6)));
  return out;
}

/** Is (x, y) inside the polygon? Even-odd ray casting. */
function inside(x: number, y: number, poly: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * One point per Dataset with both values. A click opens the Dataset; ⌘-click picks it;
 * ⌘-drag draws a lasso and picks every point inside it. A legend entry picks its whole group.
 */
export interface DensityLayer {
  xy: ([number, number] | null)[];
  label: string;
  /** CSS colour; the foreground colour when absent. */
  color?: string;
}

export function Scatter({ datasets, sets, onChoose, onHover, marks = [], focus, x, y, color, logX, logY, diagonal, height, density = [], labels = [], footer, rules = [], tipExtra }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [lasso, setLassoState] = useState<[number, number][] | null>(null);
  // The path is kept in a ref too, so fast pointer moves between renders all land.
  const lassoRef = useRef<[number, number][] | null>(null);
  const setLasso = (l: [number, number][] | null) => {
    lassoRef.current = l;
    setLassoState(l);
  };
  const svgRef = useRef<SVGSVGElement>(null);
  // A lasso ends with a click on whatever is under the cursor: swallow it.
  const justLassoed = useRef(false);
  const ok = (v: number | null | undefined, log: boolean): v is number => v != null && Number.isFinite(v) && (!log || v > 0);
  const pts = useMemo(() => datasets.filter((d) => ok(d.values[x.id], logX) && ok(d.values[y.id], logY)), [datasets, x.id, y.id, logX, logY]);
  const ext = (vals: number[], log: boolean): [number, number] => {
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (!vals.length) return [0, 1];
    if (log) return [lo / 1.2, hi * 1.2];
    const pad = (hi - lo) * 0.04 || 1;
    lo = lo >= 0 && lo - pad < 0 ? 0 : lo - pad;
    hi += pad;
    return [lo, hi];
  };
  // The first layer sets the extent (the others are its subsets, e.g. gaps within all world forest).
  const dens = useMemo(() => (density[0] ? density[0].xy.filter((p): p is [number, number] => p !== null) : []), [density]);
  let [x0, x1] = ext([...pts.map((d) => d.values[x.id]!), ...(dens.length ? [Math.min(...dens.map((p) => p[0])), Math.max(...dens.map((p) => p[0]))] : [])], logX);
  let [y0, y1] = ext([...pts.map((d) => d.values[y.id]!), ...(dens.length ? [Math.min(...dens.map((p) => p[1])), Math.max(...dens.map((p) => p[1]))] : [])], logY);
  if (diagonal) {
    // One shared range, so y = x is the true diagonal.
    x0 = y0 = Math.min(x0, y0);
    x1 = y1 = Math.max(x1, y1);
  }
  const W = Math.max(0, width - M.l - M.r);
  const H = height - M.t - M.b;
  const sx = (v: number) => M.l + (logX ? (Math.log10(v) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0)) : (v - x0) / (x1 - x0)) * W;
  const sy = (v: number) => M.t + H - (logY ? (Math.log10(v) - Math.log10(y0)) / (Math.log10(y1) - Math.log10(y0)) : (v - y0) / (y1 - y0)) * H;
  // Density layers: counts on a grid of about 6 px cells, shaded by the square root of the count.
  // Every layer shares the first layer's scale, so a subset looks as dense as it is.
  const cells = useMemo(() => {
    if (!density.length || W <= 0 || H <= 0) return [];
    const nx = Math.max(1, Math.round(W / 6));
    const ny = Math.max(1, Math.round(H / 6));
    const grids = density.map((layer) => {
      const grid = new Map<number, number>();
      for (const p of layer.xy) {
        if (!p) continue;
        const i = Math.min(nx - 1, Math.floor(((p[0] - x0) / (x1 - x0)) * nx));
        const j = Math.min(ny - 1, Math.floor(((y1 - p[1]) / (y1 - y0)) * ny));
        if (i < 0 || j < 0) continue;
        grid.set(j * nx + i, (grid.get(j * nx + i) ?? 0) + 1);
      }
      return grid;
    });
    const max = Math.max(1, ...(grids[0]?.values() ?? []));
    return grids.flatMap((grid, li) =>
      [...grid].map(([k, n]) => ({ layer: li, x: M.l + ((k % nx) * W) / nx, y: M.t + (Math.floor(k / nx) * H) / ny, w: W / nx, h: H / ny, o: Math.sqrt(n / max) })),
    );
  }, [density, W, H, x0, x1, y0, y1]);
  const colorKeys = color ? categories(color, pts) : [];
  const fill = (d: Dataset) => {
    if (!color) return BASE;
    const k = color.of(d)[0];
    return k === undefined ? '#cbd5e1' : colorOf(color, k, colorKeys.indexOf(k));
  };
  const picked = new Map<number, string>();
  for (const mk of marks) for (const d of pts) if (!picked.has(d.id) && matches(mk.rule, d)) picked.set(d.id, mk.color);
  const lit = litCategories(focus, color?.key);
  // A part of an Agreement range in focus (its entry hovered, or its list open): light its points.
  const gapLit = focus?.type === 'gap' ? focus : null;
  const inSet = (d: Dataset) => sets.filter((s) => s.members.has(d.id));
  const anySelection = useExplore().evaluated.some((e) => e.members.size > 0);
  // A small selection: bigger solid dots on top, each with a pulsing ring.
  const spot = spotlit(sets, pts);
  const smallOf = (d: Dataset) => sets.find((s) => spot.has(s.selection.id) && s.members.has(d.id));
  const rank = (d: Dataset) => (smallOf(d) ? 2 : inSet(d).length ? 1 : 0);
  const drawOrder = sets.length ? [...pts].sort((a, b) => rank(a) - rank(b)) : pts;

  const toLocal = (e: React.MouseEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const finishLasso = (e: React.PointerEvent) => {
    const lasso = lassoRef.current;
    if (!lasso) return;
    setLasso(null);
    const xs = lasso.map((p) => p[0]);
    const ys = lasso.map((p) => p[1]);
    if (Math.max(...xs) - Math.min(...xs) < 4 && Math.max(...ys) - Math.min(...ys) < 4) return;
    justLassoed.current = true;
    setTimeout(() => (justLassoed.current = false), 0);
    const ids = pts.filter((d) => inside(sx(d.values[x.id]!), sy(d.values[y.id]!), lasso)).map((d) => d.id);
    if (ids.length) onChoose({ ...choice({ type: 'ids', ids }, ids, plural(ids.length, 'Dataset'), e), select: true });
  };

  return (
    <div ref={ref} className="relative select-none" onMouseLeave={() => setTip(null)}>
      {(color || anySelection) && (
        <Steady className="mb-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {color && <ColorLegend color={color} keys={colorKeys} datasets={pts} marks={marks} focus={focus} onChoose={onChoose} onHover={onHover} />}
            <SelectionKey dots={spot} />
          </div>
        </Steady>
      )}
      {width > 0 && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          role="img"
          aria-label={`${y.label} against ${x.label}`}
          className={lasso ? 'cursor-crosshair' : undefined}
          onPointerDown={(e) => {
            if (!isSelect(e) || e.button !== 0) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // No live pointer to capture: the lasso still works while over the chart.
            }
            const p = toLocal(e);
            setLasso([[p.x, p.y]]);
          }}
          onPointerMove={(e) => {
            const lasso = lassoRef.current;
            if (!lasso) return;
            const p = toLocal(e);
            const [lx, ly] = lasso[lasso.length - 1];
            if (Math.hypot(p.x - lx, p.y - ly) >= 3) setLasso([...lasso, [p.x, p.y]]);
          }}
          onPointerUp={finishLasso}
          onPointerCancel={() => setLasso(null)}
          onClickCapture={(e) => {
            if (justLassoed.current) e.stopPropagation();
          }}
        >
          {ticks(x0, x1, logX).map((t) => (
            <g key={`x${t}`}>
              <line x1={sx(t)} x2={sx(t)} y1={M.t} y2={M.t + H} className="stroke-border" />
              <text x={sx(t)} y={M.t + H + 14} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                {fmtCompact(t)}
              </text>
            </g>
          ))}
          {ticks(y0, y1, logY).map((t) => (
            <g key={`y${t}`}>
              <line x1={M.l} x2={M.l + W} y1={sy(t)} y2={sy(t)} className="stroke-border" />
              <text x={M.l - 6} y={sy(t)} dy="0.35em" textAnchor="end" className="fill-muted-foreground text-[10px]">
                {fmtCompact(t)}
              </text>
            </g>
          ))}
          <text x={M.l + W / 2} y={height - 4} textAnchor="middle" className="fill-muted-foreground text-xs">
            {x.label}
            {x.unit ? ` (${x.unit})` : ''}
          </text>
          <text transform={`translate(12, ${M.t + H / 2}) rotate(-90)`} textAnchor="middle" className="fill-muted-foreground text-xs">
            {y.label}
            {y.unit ? ` (${y.unit})` : ''}
          </text>
          {cells.map((c, i) => (
            <rect
              key={`d${i}`}
              x={c.x}
              y={c.y}
              width={c.w + 0.5}
              height={c.h + 0.5}
              className={density[c.layer].color ? undefined : 'fill-foreground'}
              fill={density[c.layer].color}
              fillOpacity={density[c.layer].color ? 0.15 + 0.7 * c.o : 0.04 + 0.32 * c.o}
              pointerEvents="none"
            />
          ))}
          {labels.map((l) => (
            <text
              key={l.text}
              x={sx(l.xy[0])}
              y={sy(l.xy[1])}
              dy="0.35em"
              textAnchor="middle"
              className="cursor-help fill-foreground text-[10px] font-medium"
              style={{ paintOrder: 'stroke', stroke: 'var(--background)', strokeWidth: 3 }}
              onMouseMove={(e) => setTip({ ...localPoint(e, ref.current), content: l.tip })}
              onMouseLeave={() => setTip(null)}
            >
              {l.text}
            </text>
          ))}
          {rules.map((r, i) =>
            r.y >= y0 && r.y <= y1 ? (
              <g key={`rule${i}`}>
                <line x1={M.l} x2={M.l + W} y1={sy(r.y)} y2={sy(r.y)} stroke={r.color ?? 'currentColor'} strokeWidth={r.dash ? 1.25 : 1.5} strokeDasharray={r.dash} className={r.color ? undefined : r.muted ? 'text-muted-foreground' : 'text-foreground'} pointerEvents="none" />
                {/* A wide invisible line, so the thin one is easy to hover. */}
                <line x1={M.l} x2={M.l + W} y1={sy(r.y)} y2={sy(r.y)} stroke="transparent" strokeWidth={8} onMouseMove={(e) => setTip({ ...localPoint(e, ref.current), content: r.tip })} onMouseLeave={() => setTip(null)} />
              </g>
            ) : null,
          )}
          {diagonal && <line x1={sx(Math.max(x0, y0))} y1={sy(Math.max(x0, y0))} x2={sx(Math.min(x1, y1))} y2={sy(Math.min(x1, y1))} stroke="currentColor" strokeDasharray="4 3" className="text-muted-foreground" />}
          {drawOrder.map((d) => {
            const own = inSet(d);
            const small = smallOf(d);
            const big = !!small;
            const ring = picked.get(d.id);
            return (
              <g key={d.id}>
                <circle
                  cx={sx(d.values[x.id]!)}
                  cy={sy(d.values[y.id]!)}
                  r={big ? 6 : own.length ? 4 : 3}
                  fill={small ? small.color : own.length ? own[0].color : fill(d)}
                  stroke={big ? 'var(--background)' : undefined}
                  strokeWidth={big ? 1.5 : undefined}
                  opacity={big ? 1 : gapLit ? (matches(gapLit, d) ? 1 : 0.12) : litOpacity(lit, color?.of(d)[0], sets.length && !own.length ? (spot.size ? 0.25 : 0.35) : 0.85)}
                  className="cursor-pointer"
                  onClick={(e) => onChoose(choice({ type: 'ids', ids: [d.id] }, [d.id], d.title ?? `Dataset ${d.id}`, e))}
                  onMouseLeave={() => setTip(null)}
                  onMouseMove={(e) =>
                    setTip({
                      ...localPoint(e, ref.current),
                      content: (
                        <>
                          <div className="font-medium">{d.title ?? `Dataset ${d.id}`}</div>
                          <div>
                            {x.label}: {fmtValue(d.values[x.id], x.unit)}
                          </div>
                          <div>
                            {y.label}: {fmtValue(d.values[y.id], y.unit)}
                          </div>
                          {tipExtra?.(d)}
                          {color && <div>{labelOf(color, color.of(d)[0] ?? '–')}</div>}
                          <SetCounts sets={own} items={[d]} fmt={() => 'yes'} />
                          <div className="text-muted-foreground">Click to see it; {MOD}-click to pick it; {MOD}-drag to lasso many.</div>
                        </>
                      ),
                    })
                  }
                />
                {small && <Pulse cx={sx(d.values[x.id]!)} cy={sy(d.values[y.id]!)} r={6} color={small.color} />}
                {ring && <circle cx={sx(d.values[x.id]!)} cy={sy(d.values[y.id]!)} r={6.5} fill="none" stroke={ring} strokeWidth={2} pointerEvents="none" />}
              </g>
            );
          })}
          {lasso && lasso.length > 1 && (
            <polygon
              points={lasso.map((p) => p.join(',')).join(' ')}
              fill="currentColor"
              fillOpacity={0.06}
              stroke="currentColor"
              strokeDasharray="3 2"
              className="text-foreground"
              pointerEvents="none"
            />
          )}
        </svg>
      )}
      <div className="mt-1 text-xs text-muted-foreground">
        {density.map((l) => (
          <span key={l.label} className="mr-3 inline-flex items-center gap-1.5">
            <span className={cn('inline-block size-2.5 rounded-sm', !l.color && 'bg-foreground/30')} style={l.color ? { background: l.color } : undefined} /> {l.label}
          </span>
        ))}
        {footer ?? null}
        {footer ? null : <>{MOD}-drag to lasso Datasets{color ? `, or ${MOD}-click a legend entry to pick its whole group` : ''}; picks show on every other chart.</>}
      </div>
      <Tip tip={tip} />
    </div>
  );
}
