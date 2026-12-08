import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import { categories, colorOf, labelOf, type Dim } from '@/lib/dims';
import { matches } from '@/lib/selection';
import { fmtCount, plural } from '@/lib/format';
import { analogues, type Neighbours } from '@/lib/coverage';
import type { AlphaEarthType, Dataset, WorldTable } from '@/lib/types';
import { useDark } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { choice, isSelect, localPoint, MOD, Tip, useWidth, type ChartProps, type TipState } from './common';

/**
 * Pale (has an analogue) to dark ink (none), the same scale as the map's cells. Lightness only, no hue:
 * dots, their colours and the selection rings keep every hue to themselves. Flipped in dark mode.
 */
const RAMP = { light: [[203, 213, 225], [30, 41, 59]], dark: [[71, 85, 105], [241, 245, 249]] } as const;
const mixRgb = (t: number, dark: boolean) => {
  const [a, b] = RAMP[dark ? 'dark' : 'light'];
  return a.map((c, i) => Math.round(c + (b[i] - c) * t));
};
export const mix = (t: number, dark: boolean) => `rgb(${mixRgb(t, dark).join(',')})`;

/** Screen size of a density bin; zooming in makes each bin hold less of the space, so detail appears. */
const BIN = 6;
const PANEL = 280;
const PAD = 8;

interface View {
  cx: number;
  cy: number;
  /** Data units per pixel. */
  u: number;
}

interface Props extends ChartProps {
  world: WorldTable;
  nb: Neighbours;
  /** Per world point: 1 has an analogue, 0 none, 2 no embedding. */
  cov: Uint8Array;
  catalogMask: Uint8Array;
  maxByte: number;
  whose: string;
  color: Dim | null;
  height: number;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** "03 · Boreal, N Asia · −2 °C · …" → number and name. */
const parts = (label: string) => {
  const [num, name] = label.split(' · ');
  return { num, name: name ?? label };
};

/**
 * World forest in AlphaEarth space (a 2D UMAP of the embeddings), zoomable. Each small bin is shaded
 * like the map's cells: its colour is the share of its forest without an analogue (pale → dark),
 * its strength how much world forest it holds. Datasets are dots on top. Beside it, the AlphaEarth
 * types ranked by how much of them lacks an analogue; hovering one lights it up, clicking zooms to it.
 */
export function CoverageSpace({ world, nb, cov, catalogMask, maxByte, whose, color, height, datasets, sets, onChoose, marks = [] }: Props) {
  const ae = world.alphaearth!;
  const dark = useDark();
  const [ref, width] = useWidth<HTMLDivElement>();
  const side = width >= 760;
  const cw = side ? width - PANEL - 16 : width;
  const W = Math.max(0, cw - 2 * PAD);
  const H = height - 2 * PAD;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [hoverType, setHoverType] = useState<number | null>(null);
  const [lasso, setLassoState] = useState<[number, number][] | null>(null);
  const lassoRef = useRef<[number, number][] | null>(null);
  const setLasso = (l: [number, number][] | null) => {
    lassoRef.current = l;
    setLassoState(l);
  };
  // A drag (pan or lasso) ends with a click: swallow it.
  const dragged = useRef(false);

  // --- Types: per world point, its index into `types`.
  const types = ae.types ?? [];
  const typeOf = useMemo(() => {
    const v = world.variables.find((x) => x.id === 'alphaearth_type');
    const codes = world.codes.alphaearth_type;
    const out = new Int16Array(world.points).fill(-1);
    if (!v || !codes) return out;
    const byLabel = new Map(types.map((t, i) => [t.label, i]));
    const map = v.order.map((l) => byLabel.get(l) ?? -1);
    for (let i = 0; i < world.points; i++) out[i] = codes[i] >= 0 ? map[codes[i]] : -1;
    return out;
  }, [world, types]);
  const countryOf = useMemo(() => {
    const v = world.variables.find((x) => x.id === 'country');
    return { order: v?.order ?? [], codes: world.codes.country ?? [] };
  }, [world]);

  /** Per type: world points, of them without an analogue, and where in the space it mostly lies. */
  const typeStats = useMemo(() => {
    const n = new Array(types.length).fill(0);
    const gap = new Array(types.length).fill(0);
    const xs: number[][] = types.map(() => []);
    const ys: number[][] = types.map(() => []);
    for (let i = 0; i < world.points; i++) {
      const t = typeOf[i];
      const p = ae.xy[i];
      if (t < 0 || !p || cov[i] === 2) continue;
      n[t]++;
      if (cov[i] === 0) gap[t]++;
      xs[t].push(p[0]);
      ys[t].push(p[1]);
    }
    const q = (a: number[], f: number) => a[Math.min(a.length - 1, Math.floor(a.length * f))];
    return types.map((t, i) => {
      const sx = xs[i].sort((a, b) => a - b);
      const sy = ys[i].sort((a, b) => a - b);
      return {
        i,
        t,
        n: n[i],
        gap: n[i] ? gap[i] / n[i] : 0,
        box: sx.length ? ([q(sx, 0.03), q(sy, 0.03), q(sx, 0.97), q(sy, 0.97)] as const) : null,
      };
    });
  }, [types, typeOf, ae.xy, cov, world.points]);
  const ranked = useMemo(() => [...typeStats].filter((s) => s.n > 0).sort((a, b) => b.gap * b.t.world_share - a.gap * a.t.world_share), [typeStats]);

  // --- Extent and view.
  const pts = useMemo(() => datasets.filter((d) => d.values.alphaearth_x != null && d.values.alphaearth_y != null), [datasets]);
  const extent = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x: number, y: number) => {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    for (const p of ae.xy) if (p) add(p[0], p[1]);
    for (const d of pts) add(d.values.alphaearth_x!, d.values.alphaearth_y!);
    return [x0, y0, x1, y1] as const;
  }, [ae.xy, pts]);
  const fit = (box: readonly [number, number, number, number], pad = 1.04): View => ({
    cx: (box[0] + box[2]) / 2,
    cy: (box[1] + box[3]) / 2,
    u: Math.max((box[2] - box[0]) / Math.max(1, W), (box[3] - box[1]) / Math.max(1, H)) * pad,
  });
  const [view, setView] = useState<View | null>(null);
  const home = useMemo(() => fit(extent), [extent, W, H]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = view ?? home;
  const zoom = home.u / v.u;
  const sx = (x: number) => PAD + W / 2 + (x - v.cx) / v.u;
  const sy = (y: number) => PAD + H / 2 - (y - v.cy) / v.u;
  const inv = (px: number, py: number) => ({ x: v.cx + (px - PAD - W / 2) * v.u, y: v.cy - (py - PAD - H / 2) * v.u });
  const zoomAt = (px: number, py: number, f: number) => {
    const p = inv(px, py);
    const u = Math.min(home.u * 1.5, Math.max(home.u / 200, v.u / f));
    setView({ u, cx: p.x - (px - PAD - W / 2) * u, cy: p.y + (py - PAD - H / 2) * u });
  };
  // Live for the native wheel listener.
  const live = useRef({ zoomAt });
  live.current = { zoomAt };

  // --- Bins of the current view.
  const nx = Math.max(1, Math.ceil(W / BIN));
  const ny = Math.max(1, Math.ceil(H / BIN));
  const binOf = (i: number): number => {
    const p = ae.xy[i];
    if (!p || cov[i] === 2) return -1;
    const bx = Math.floor(((p[0] - v.cx) / v.u + W / 2) / BIN);
    const by = Math.floor((H / 2 - (p[1] - v.cy) / v.u) / BIN);
    return bx < 0 || by < 0 || bx >= nx || by >= ny ? -1 : by * nx + bx;
  };
  const bins = useMemo(() => {
    const n = new Uint32Array(nx * ny);
    const gap = new Uint32Array(nx * ny);
    const lit = new Uint32Array(nx * ny);
    for (let i = 0; i < world.points; i++) {
      const b = binOf(i);
      if (b < 0) continue;
      n[b]++;
      if (cov[i] === 0) gap[b]++;
      if (hoverType !== null && typeOf[i] === hoverType) lit[b]++;
    }
    let max = 1;
    for (const c of n) if (c > max) max = c;
    return { n, gap, lit, max };
  }, [v.cx, v.cy, v.u, W, H, cov, hoverType, typeOf, world.points]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || W <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(height * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, height);
    const { n, gap, lit, max } = bins;
    for (let b = 0; b < n.length; b++) {
      if (!n[b]) continue;
      const strength = Math.sqrt(n[b] / max);
      let a = 0.18 + 0.82 * strength;
      if (hoverType !== null) a = lit[b] ? 0.35 + 0.65 * Math.sqrt(lit[b] / n[b]) : 0.06;
      const [r, gg, bb] = mixRgb(gap[b] / n[b], dark);
      g.fillStyle = `rgba(${r},${gg},${bb},${a})`;
      g.fillRect(PAD + (b % nx) * BIN, PAD + Math.floor(b / nx) * BIN, BIN - 0.5, BIN - 0.5);
    }
  }, [bins, cw, height, W, nx, hoverType, dark]);

  // Wheel zoom; React's wheel listener is passive, so bind it natively.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      live.current.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0018));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [width]);

  // --- Datasets.
  const colorKeys = color ? categories(color, pts) : [];
  const fill = (d: Dataset) => {
    if (!color) return 'var(--base-mark)';
    const k = color.of(d)[0];
    return k === undefined ? '#cbd5e1' : colorOf(color, k, colorKeys.indexOf(k));
  };
  const picked = new Map<number, string>();
  for (const mk of marks) for (const d of pts) if (!picked.has(d.id) && matches(mk.rule, d)) picked.set(d.id, mk.color);
  const byId = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);

  // --- Type labels: biggest types first, skipping any that would overlap one already placed.
  const placed = useMemo(() => {
    const out: { s: (typeof typeStats)[number]; x: number; y: number }[] = [];
    for (const s of [...typeStats].sort((a, b) => b.t.world_share - a.t.world_share)) {
      if (!s.t.center) continue;
      const x = sx(s.t.center[0]);
      const y = sy(s.t.center[1]);
      if (x < PAD || x > PAD + W || y < PAD || y > PAD + H) continue;
      if (s.i !== hoverType && out.some((o) => Math.abs(o.x - x) < 20 && Math.abs(o.y - y) < 14)) continue;
      out.push({ s, x, y });
    }
    return out;
  }, [typeStats, v.cx, v.cy, v.u, W, H, hoverType]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- Pointer: drag pans, ⌘-drag lassos, hover reads the bin.
  const drag = useRef<{ x: number; y: number; v: View } | null>(null);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const binPoints = (px: number, py: number): number[] => {
    const bx = Math.floor((px - PAD) / BIN);
    const by = Math.floor((py - PAD) / BIN);
    if (bx < 0 || by < 0 || bx >= nx || by >= ny) return [];
    const want = by * nx + bx;
    const out: number[] = [];
    for (let i = 0; i < world.points; i++) if (binOf(i) === want) out.push(i);
    return out;
  };
  const top = (pts: number[], key: (i: number) => string | null, k = 3) => {
    const m = new Map<string, number>();
    for (const i of pts) {
      const s = key(i);
      if (s) m.set(s, (m.get(s) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([s, c]) => `${s} ${pct(c / pts.length)}`);
  };
  const binTip = (p: number[]) => {
    const gaps = p.filter((i) => cov[i] === 0).length;
    const near = analogues(nb, p, catalogMask, maxByte);
    return (
      <>
        <div className="font-medium">
          {plural(p.length, 'world forest point')}: {pct(gaps / p.length)} without an analogue in {whose}
        </div>
        <div>Types: {top(p, (i) => (typeOf[i] >= 0 ? parts(types[typeOf[i]].label).num : null)).join('; ')}</div>
        <div>Where: {top(p, (i) => (countryOf.codes[i] >= 0 ? countryOf.order[countryOf.codes[i]] : null)).join('; ')}</div>
        <div className="text-muted-foreground">
          {near.length
            ? `Closest in the Catalog: ${near
                .slice(0, 3)
                .map((id) => `#${id}${byId.get(id)?.collection ? ` ${byId.get(id)!.collection}` : ''}`)
                .join('; ')}${near.length > 3 ? ` and ${near.length - 3} more` : ''}. Click to see them; ${MOD}-click picks them.`
            : 'No Dataset of the Catalog within reach.'}
        </div>
      </>
    );
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    dragged.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No live pointer to capture.
    }
    const p = local(e);
    if (isSelect(e)) setLasso([[p.x, p.y]]);
    else drag.current = { ...p, v };
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = local(e);
    const l = lassoRef.current;
    if (l) {
      const [lx, ly] = l[l.length - 1];
      if (Math.hypot(p.x - lx, p.y - ly) >= 3) setLasso([...l, [p.x, p.y]]);
      return;
    }
    const d = drag.current;
    if (d) {
      if (!dragged.current && Math.hypot(p.x - d.x, p.y - d.y) < 3) return;
      dragged.current = true;
      setTip(null);
      setView({ ...d.v, cx: d.v.cx - (p.x - d.x) * d.v.u, cy: d.v.cy + (p.y - d.y) * d.v.u });
      return;
    }
    if ((e.target as Element).tagName !== 'svg') return; // a dot or label has its own tip
    const pts = binPoints(p.x, p.y);
    setTip(pts.length ? { ...localPoint(e, ref.current), content: binTip(pts) } : null);
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = null;
    const l = lassoRef.current;
    if (!l) return;
    setLasso(null);
    const xs = l.map((p) => p[0]);
    const ys = l.map((p) => p[1]);
    if (Math.max(...xs) - Math.min(...xs) < 4 && Math.max(...ys) - Math.min(...ys) < 4) return;
    dragged.current = true;
    const ids = pts.filter((d) => inside(sx(d.values.alphaearth_x!), sy(d.values.alphaearth_y!), l)).map((d) => d.id);
    if (ids.length) onChoose({ ...choice({ type: 'ids', ids }, ids, plural(ids.length, 'Dataset'), e), select: true });
  };
  const onBackgroundClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragged.current || (e.target as Element).tagName !== 'svg') return;
    const p = local(e);
    const bp = binPoints(p.x, p.y);
    if (!bp.length) return;
    const ids = analogues(nb, bp, catalogMask, maxByte);
    onChoose(choice({ type: 'ids', ids }, ids, 'Closest Datasets to this patch of AlphaEarth space', e));
  };

  return (
    <div ref={ref} className="relative select-none" onMouseLeave={() => setTip(null)}>
      {color && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {colorKeys.map((k, i) => {
            const items = pts.filter((d) => color.of(d)[0] === k);
            const mk = marks.find((m) => m.rule.type === 'cats' && m.rule.dim === color.key && m.rule.values.includes(k));
            return (
              <button
                key={k}
                type="button"
                className="inline-flex items-center gap-1.5 rounded px-1 hover:bg-muted hover:text-foreground"
                style={mk ? { boxShadow: `0 0 0 2px ${mk.color}` } : undefined}
                title={`Click to see these ${items.length}; ${MOD}-click to pick them all`}
                onClick={(e) => onChoose(choice({ type: 'cats', dim: color.key, values: [k] }, items.map((d) => d.id), labelOf(color, k), e))}
              >
                <span className="inline-block size-2.5 rounded-full" style={{ background: colorOf(color, k, i) }} /> {labelOf(color, k)}
                <span className="tabular-nums opacity-70">{items.length}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className={cn('flex gap-4', !side && 'flex-col')}>
        <div className="relative shrink-0 overflow-hidden rounded-md border" style={{ width: cw, height }}>
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" style={{ width: cw, height }} />
          {width > 0 && (
            <svg
              ref={svgRef}
              width={cw}
              height={height}
              role="img"
              aria-label="World forest and Datasets in AlphaEarth space"
              className={cn('absolute inset-0 touch-none', lasso ? 'cursor-crosshair' : drag.current && dragged.current ? 'cursor-grabbing' : 'cursor-grab')}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => {
                drag.current = null;
                setLasso(null);
              }}
              onClick={onBackgroundClick}
              onDoubleClick={(e) => {
                const p = local(e);
                zoomAt(p.x, p.y, e.shiftKey ? 0.5 : 2);
              }}
              onClickCapture={(e) => {
                if (dragged.current && (e.target as Element).tagName !== 'svg') e.stopPropagation();
              }}
            >
              {pts.map((d) => {
                const x = sx(d.values.alphaearth_x!);
                const y = sy(d.values.alphaearth_y!);
                if (x < -10 || y < -10 || x > cw + 10 || y > height + 10) return null;
                const own = sets.filter((s) => s.members.has(d.id));
                const ring = picked.get(d.id);
                const r = Math.min(5, (own.length ? 3.6 : 2.8) * Math.max(1, Math.sqrt(zoom) * 0.7));
                return (
                  <g key={d.id}>
                    <circle
                      cx={x}
                      cy={y}
                      r={r}
                      fill={own.length ? own[0].color : fill(d)}
                      opacity={sets.length && !own.length ? 0.3 : 0.95}
                      stroke="var(--background)"
                      strokeWidth={0.8}
                      className="cursor-pointer"
                      onClick={(e) => {
                        if (dragged.current) return;
                        onChoose(choice({ type: 'ids', ids: [d.id] }, [d.id], d.title ?? `Dataset ${d.id}`, e));
                      }}
                      onMouseMove={(e) => {
                        if (drag.current) return;
                        const t = d.values.alphaearth_type;
                        setTip({
                          ...localPoint(e, ref.current),
                          content: (
                            <>
                              <div className="font-medium">
                                #{d.id} {d.collection ?? d.title}
                              </div>
                              {color && <div>{labelOf(color, color.of(d)[0] ?? '–')}</div>}
                              {own.map((s) => (
                                <div key={s.selection.id} style={{ color: s.color }}>
                                  In selection {s.selection.id}
                                </div>
                              ))}
                              {t != null && <div className="text-muted-foreground">Type {String(t)}</div>}
                              <div className="text-muted-foreground">Click to see it; {MOD}-click to pick it; {MOD}-drag to lasso many.</div>
                            </>
                          ),
                        });
                      }}
                      onMouseLeave={() => setTip(null)}
                    />
                    {ring && <circle cx={x} cy={y} r={r + 3} fill="none" stroke={ring} strokeWidth={2} pointerEvents="none" />}
                  </g>
                );
              })}
              {placed.map(({ s, x, y }) => (
                <text
                  key={s.i}
                  x={x}
                  y={y}
                  dy="0.35em"
                  textAnchor="middle"
                  className={cn('cursor-help fill-foreground font-semibold', s.i === hoverType ? 'text-[13px]' : 'text-[10px]')}
                  style={{ paintOrder: 'stroke', stroke: 'var(--background)', strokeWidth: 3 }}
                  onMouseEnter={() => setHoverType(s.i)}
                  onMouseMove={(e) => setTip({ ...localPoint(e, ref.current), content: <TypeTip t={s.t} gap={s.gap} whose={whose} /> })}
                  onMouseLeave={() => {
                    setHoverType(null);
                    setTip(null);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (s.box) setView(fit(s.box, 1.25));
                  }}
                >
                  {parts(s.t.label).num}
                </text>
              ))}
              {lasso && lasso.length > 1 && (
                <polygon points={lasso.map((p) => p.join(',')).join(' ')} fill="currentColor" fillOpacity={0.06} stroke="currentColor" strokeDasharray="3 2" className="text-foreground" pointerEvents="none" />
              )}
            </svg>
          )}
          <div className="absolute top-2 left-2 z-10 flex flex-col gap-1 rounded-md border bg-background/90 p-1 shadow-sm">
            <ZoomButton label="Zoom in" onClick={() => zoomAt(PAD + W / 2, PAD + H / 2, 2)}>
              <Plus className="size-4" />
            </ZoomButton>
            <ZoomButton label="Zoom out" onClick={() => zoomAt(PAD + W / 2, PAD + H / 2, 0.5)}>
              <Minus className="size-4" />
            </ZoomButton>
            <ZoomButton label="Whole space" onClick={() => setView(null)}>
              <Maximize className="size-4" />
            </ZoomButton>
          </div>
          <div className="pointer-events-none absolute right-2 bottom-1.5 text-[10px] text-muted-foreground tabular-nums">Zoom {zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×</div>
        </div>
        <TypePanel ranked={ranked} whose={whose} height={side ? height : 260} hover={hoverType} onHover={setHoverType} onZoom={(box) => setView(fit(box, 1.25))} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span>World forest ({fmtCount(world.points)} points):</span>
          <span>has an analogue</span>
          <span className="inline-block h-2.5 w-28 rounded-sm" style={{ background: `linear-gradient(to right, ${mix(0, dark)}, ${mix(1, dark)})` }} />
          <span>none in {whose}</span>
          <span>· fainter = less forest</span>
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Near points look alike from space; the axes have no units. Scroll or double-click to zoom, drag to move. Hover a patch for its types and countries, click it for the closest Datasets. Numbers are AlphaEarth types. {MOD}-drag to lasso Datasets.
      </p>
      <Tip tip={tip} />
    </div>
  );
}

function TypePanel({
  ranked,
  whose,
  height,
  hover,
  onHover,
  onZoom,
}: {
  ranked: { i: number; t: AlphaEarthType; n: number; gap: number; box: readonly [number, number, number, number] | null }[];
  whose: string;
  height: number;
  hover: number | null;
  onHover: (i: number | null) => void;
  onZoom: (box: readonly [number, number, number, number]) => void;
}) {
  const dark = useDark();
  const maxShare = Math.max(...ranked.map((s) => s.t.world_share), 0.001);
  return (
    <div className="flex min-w-0 flex-1 flex-col" style={{ height }}>
      <div className="mb-1 text-xs font-medium">AlphaEarth types, most uncovered forest first</div>
      <div className="mb-1.5 text-[11px] text-muted-foreground">Bar: share of world forest; its solid part has no analogue in {whose}. Hover to light it up, click to zoom.</div>
      <ul className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pr-1" onMouseLeave={() => onHover(null)}>
        {ranked.map((s) => {
          const { num, name } = parts(s.t.label);
          const w = (s.t.world_share / maxShare) * 100;
          return (
            <li key={s.i}>
              <button
                type="button"
                className={cn('w-full rounded px-1.5 py-1 text-left text-[11px] hover:bg-muted', hover === s.i && 'bg-muted')}
                onMouseEnter={() => onHover(s.i)}
                onClick={() => s.box && onZoom(s.box)}
                title={s.t.label}
              >
                <div className="flex items-baseline gap-1.5">
                  <span className="w-5 shrink-0 font-semibold tabular-nums">{num}</span>
                  <span className="truncate">{name}</span>
                  <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{pct(s.gap)} gap</span>
                </div>
                <div className="mt-0.5 pl-6.5">
                  <div className="h-1.5 rounded-sm" style={{ width: `${w}%`, background: `linear-gradient(to right, ${mix(1, dark)} ${s.gap * 100}%, ${mix(0, dark)} ${s.gap * 100}%)` }} />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What a k-means type is, read off the reference maps at its world forest points. */
export function TypeTip({ t, gap, whose }: { t: AlphaEarthType; gap?: number; whose?: string }) {
  const m = t.medians;
  const list = (xs: [string, number][]) => xs.filter(([, v]) => v >= 0.01).map(([k, v]) => `${k} ${pct(v)}`).join('; ');
  const med = [
    m.temp_mean_c != null && `${m.temp_mean_c.toFixed(1)} °C`,
    m.precip_mm != null && `${Math.round(m.precip_mm)} mm/yr`,
    m.canopy_height != null && `canopy ${Math.round(m.canopy_height)} m`,
    m.tree_cover != null && `tree cover ${Math.round(m.tree_cover)}%`,
    m.elevation_m != null && `${Math.round(m.elevation_m)} m a.s.l.`,
  ].filter(Boolean);
  return (
    <>
      <div className="font-medium">AlphaEarth type {t.label}</div>
      <div>
        {pct(t.world_share)} of world forest{gap != null && whose ? `; ${pct(gap)} of it without an analogue in ${whose}` : ''}
      </div>
      <div>Median: {med.join(', ')}</div>
      {t.biomes.length > 0 && <div>Biomes: {list(t.biomes)}</div>}
      {t.regions.length > 0 && <div>Regions: {list(t.regions)}</div>}
      {t.countries.length > 0 && <div>Countries: {list(t.countries)}</div>}
      <div className="text-muted-foreground">Click to zoom to it.</div>
    </>
  );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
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
